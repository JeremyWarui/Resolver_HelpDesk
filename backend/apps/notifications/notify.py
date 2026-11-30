"""In-app notifications: one message per thing that happened to a ticket.

A message names who acted and what they did, and carries what they typed,
when they typed something, to the people it was written for. One action sends
one message to each recipient, and nobody is told about their own action. A
job on a job card joins the reader's unread message for that card and update,
so a card's jobs arrive as one message, not one each.

Every emitter is wrapped in `@_never_fails`: these rows are the courtesy, the
ticket is the work. The frontend polls `/notifications/`; nothing is pushed.
Each message written is also handed to `mailing`, which emails it.
"""

import contextvars
import functools
import logging
from contextlib import contextmanager

from django.db import transaction
from django.utils import timezone

from apps.accounts.identity import display_name
from apps.accounts.scope import post_holder
from apps.notifications import mailing
from apps.notifications.models import Notification
from apps.tickets.constants import CANCELLED, REQUESTER_COMMENT_STATUSES

logger = logging.getLogger(__name__)


def _never_fails(emit):
    """A notification must never be the reason a ticket update fails.

    The guarantee has to live at the emitter boundary, not only inside the bulk
    insert: these functions also read related objects and format names, and any
    of that can raise on data the caller never anticipated.
    """

    @functools.wraps(emit)
    def guarded(*args, **kwargs):
        try:
            # A savepoint, so a failed write rolls back alone and the caller's
            # transaction, which holds the ticket change, carries on.
            with transaction.atomic():
                return emit(*args, **kwargs)
        except Exception as exc:
            logger.warning("%s failed: %s", emit.__name__, exc, exc_info=True)

    return guarded


def _holder_ids(role, ticket) -> list[int]:
    """The id of whoever holds this post at the ticket's campus, or none when it is vacant."""
    holder = post_holder(role, campus_id=ticket.requester_campus_id)
    return [holder.pk] if holder else []


def _hos_ids(ticket) -> list[int]:
    """The head of section at the ticket's campus."""
    return _holder_ids("hos", ticket)


def _supervisor_ids(ticket) -> list[int]:
    """The HOS and HOD at the ticket's campus."""
    return _holder_ids("hos", ticket) + _holder_ids("hod", ticket)


def _service(ticket) -> str:
    """What the ticket is about, as a reader names it."""
    item = getattr(ticket, "service_item", None)
    return item.name if item else f"ticket #{ticket.ticket_no}"


def _name(user, fallback="Someone") -> str:
    return display_name(user) or fallback


def _clip(text: str, limit: int) -> str:
    """Fit a column, ending on a whole word with an ellipsis when cut."""
    if len(text) <= limit:
        return text
    cut = text[: limit - 1].rsplit(" ", 1)[0].rstrip(" ·,")
    return f"{cut}…"


_HOLD = contextvars.ContextVar("notify_hold", default=None)


@contextmanager
def held(batch, until):
    """Hold every message written inside until `until`, as `batch`, so the action can still be undone."""
    token = _HOLD.set((batch, until))
    try:
        yield
    finally:
        _HOLD.reset(token)


def lock_held(batch) -> None:
    """Lock an action's held messages, so their email waits until an undo in this transaction decides."""
    list(Notification.objects.select_for_update().filter(batch=batch).values_list("pk", flat=True))


def discard_held(batch) -> None:
    """Delete the messages an undone action held back; nobody has seen them."""
    Notification.objects.filter(batch=batch).delete()


def _job_line(ticket, actor, note) -> dict:
    """One job as a card's message lists it: "/1 Leaking tap, Room 12", and what was written."""
    card_no = ticket.job_card.card_no
    return {
        "id": ticket.pk,
        "no": ticket.ticket_no[len(card_no):],
        "item": _service(ticket),
        "where": ticket.location_detail or getattr(ticket.facility, "name", ""),
        "note": (note or "").strip(),
        "by": _name(actor, ""),
    }


def _card_text(event_type, to_status, jobs, card, to_requester) -> tuple[str, str]:
    """The title and body of a message covering several jobs on one card."""
    n, no = len(jobs), card.card_no
    by = ", ".join(dict.fromkeys(j["by"] for j in jobs if j["by"]))
    if event_type == "ticket_created":
        return f"{n} new jobs on {no}", f"{by} reported them"
    if event_type == "ticket_assigned":
        if to_requester:
            every = n >= card.jobs.exclude(status=CANCELLED).count()
            return f"{'All ' if every else ''}{n} jobs have a technician", f"Assigned by {by} · {no}"
        return f"{by} assigned you {n} jobs on {no}", no
    if event_type == "ticket_resolved":
        if to_requester:
            return f"{n} jobs on {no} are resolved", "Ready for you to rate. Rating a job closes it."
        return f"{n} jobs on {no} resolved", f"By {by}"
    if to_status == "pending":
        return f"{n} jobs on hold", f"{by} · {no}"
    return f"Work started on {n} jobs", f"{by} · {no}"


def _merge_into(uid, event_type, to_status, ticket, actor, note):
    """Add this job to the reader's unread message for its card and update, if there is one, and return its id."""
    card = ticket.job_card
    hold = _HOLD.get()
    open_rows = Notification.objects.filter(
        user_id=uid, read=False, job_card=card, event_type=event_type, to_status=to_status
    )
    open_rows = open_rows.filter(batch=hold[0]) if hold else open_rows.filter(batch__isnull=True)
    # Locked, so two jobs on one card moving at once both land in the message.
    with transaction.atomic():
        existing = open_rows.select_for_update().order_by("-created_at", "-pk").first()
        if existing is None:
            return None
        jobs = [j for j in existing.jobs if j["id"] != ticket.pk] + [_job_line(ticket, actor, note)]
        title, body = _card_text(event_type, to_status, jobs, card, uid == card.raised_by_id)
        Notification.objects.filter(pk=existing.pk).update(
            jobs=jobs, title=_clip(title, 128), body=_clip(body, 256), note="",
            actor=actor, created_at=timezone.now(), emailed_at=None, emailed=False,
        )
    return existing.pk


def _notify_users(
    user_ids,
    event_type: str,
    title: str,
    body: str,
    ticket=None,
    actor=None,
    note: str = "",
    to_status: str = "",
    merge: bool = False,
) -> None:
    """Write one message per recipient, never to the actor.

    A job on a card with `merge` joins the reader's unread message for that
    card and update instead of arriving on its own. Inside `held`, every
    message waits out the undo window.
    """
    actor_id = getattr(actor, "pk", None)
    recipients = {uid for uid in user_ids if uid and uid != actor_id}
    card = ticket.job_card if ticket is not None and ticket.job_card_id else None
    hold = _HOLD.get()
    written = []
    for uid in recipients:
        merged = card and merge and _merge_into(uid, event_type, to_status, ticket, actor, note)
        if merged:
            written.append(merged)
            continue
        row = Notification.objects.create(
            user_id=uid,
            event_type=event_type,
            title=_clip(title, 128),
            body=_clip(body, 256),
            ticket=ticket,
            actor=actor,
            note=(note or "").strip(),
            to_status=to_status,
            job_card=card,
            jobs=[_job_line(ticket, actor, note)] if card else [],
            batch=hold[0] if hold else None,
            held_until=hold[1] if hold else None,
        )
        written.append(row.pk)
    mailing.queue(written, until=hold[1] if hold else None, card=card is not None)


@_never_fails
def emit_ticket_created(ticket, actor=None) -> None:
    """The campus's supervisors hear of every new request."""
    raiser = actor or ticket.raised_by
    facility = getattr(ticket.facility, "name", None) if ticket.facility_id else None
    _notify_users(
        _supervisor_ids(ticket),
        "ticket_created",
        f"New request: {_service(ticket)}",
        f"{_name(raiser)} reported it"
        + (f" at {facility}" if facility else "")
        + f" · #{ticket.ticket_no}",
        ticket,
        actor=raiser,
        merge=True,
    )


@_never_fails
def emit_ticket_assigned(ticket, actor, previous_assignee=None, note="", claimed=False) -> None:
    """Who has the job now, as one message to each person concerned.

    The technician hears the HOS's handover note; the previous technician and
    the requester hear only who has it. A person in two of those places hears
    once, as the first. Handing the job to the technician who already has it
    is no news, so only a note, if there is one, goes to them.
    """
    assignee = ticket.assigned_to
    service = _service(ticket)
    assignee_name = _name(assignee, "a technician")
    no = f"#{ticket.ticket_no}"
    same_hands = (
        previous_assignee is not None and assignee is not None
        and previous_assignee.pk == assignee.pk
    )

    # (user_id, title, body, note, merge), first one per person wins. A job
    # handed to someone joins their message for the card; one taken away does not.
    messages = []
    if assignee is not None and not (same_hands and not note):
        if same_hands:
            title = f"{_name(actor)} sent you a note on {service}"
        else:
            verb = "reassigned" if previous_assignee is not None else "assigned"
            title = f"{_name(actor)} {verb} you {service}"
        messages.append((assignee.pk, title, no, note, not same_hands))
    if not same_hands:
        if previous_assignee is not None:
            messages.append(
                (previous_assignee.pk, f"{service} was reassigned",
                 f"{assignee_name} has it now · {no}", "", False)
            )
        if claimed:
            title = f"{assignee_name} has started on your request"
        elif previous_assignee is not None:
            title = f"{assignee_name} is now handling your request"
        else:
            title = f"{assignee_name} will handle your request"
        messages.append((ticket.raised_by_id, title, f"{service} · {no}", "", True))

    told = set()
    for uid, title, body, text, merge in messages:
        if uid in told:
            continue
        told.add(uid)
        _notify_users([uid], "ticket_assigned", title, body, ticket, actor=actor, note=text, merge=merge)


@_never_fails
def emit_ticket_status_changed(
    ticket, actor, old_status, new_status=None, note="", hold_reason="", previous_assignee_id=None
) -> None:
    """A move the people waiting on the ticket need to hear about, with its note.

    Work starting or resuming goes to the requester; a hold and its reason go
    to the requester and the HOS, and so does a resume; a reopen goes to the
    HOS, who must assign it again, and to the technician who had it. A ticket
    closed by its requester's rating tells nobody: they did it.

    `new_status` defaults to the ticket's; the seed passes it, replaying a
    history on a ticket already at its final status.
    """
    service = _service(ticket)
    who = _name(actor)
    no = f"#{ticket.ticket_no}"
    status = new_status or ticket.status

    if status == "in_progress":
        resumed = old_status == "pending"
        recipients = [ticket.raised_by_id] + (_hos_ids(ticket) if resumed else [])
        _notify_users(
            recipients,
            "ticket_status_changed",
            f"{who} {'resumed' if resumed else 'started'} work on {service}",
            no,
            ticket,
            actor=actor,
            note=note,
            to_status="in_progress",
            merge=True,
        )
    elif status == "pending":
        changed = old_status == "pending"
        _notify_users(
            [ticket.raised_by_id] + _hos_ids(ticket),
            "ticket_status_changed",
            f"{who} changed the hold reason on {service}" if changed else f"{who} put {service} on hold",
            f"{hold_reason} · {no}" if hold_reason else no,
            ticket,
            actor=actor,
            note=note,
            to_status="pending",
            merge=not changed,
        )
    elif status == "open":
        _notify_users(
            _hos_ids(ticket) + [previous_assignee_id],
            "ticket_status_changed",
            f"{who} reopened {service}",
            f"It needs assigning again · {no}",
            ticket,
            actor=actor,
            note=note,
            to_status="open",
        )
    elif status == "closed":
        _notify_users(
            [ticket.raised_by_id],
            "ticket_status_changed",
            f"{service} was closed",
            no,
            ticket,
            actor=actor,
            note=note,
            to_status="closed",
        )


@_never_fails
def emit_ticket_cancelled(ticket, actor, note="") -> None:
    """The supervisors told of the request hear it was withdrawn, and why."""
    _notify_users(
        _supervisor_ids(ticket),
        "ticket_status_changed",
        f"{_name(actor)} cancelled {_service(ticket)}",
        f"Nobody needs to go · #{ticket.ticket_no}",
        ticket,
        actor=actor,
        note=note,
        to_status=CANCELLED,
    )


@_never_fails
def emit_ticket_resolved(ticket, actor, note="") -> None:
    """The requester hears it is fixed and is asked to rate it; the HOS hears too."""
    title = f"{_name(actor)} resolved {_service(ticket)}"
    no = f"#{ticket.ticket_no}"
    _notify_users(
        [ticket.raised_by_id], "ticket_resolved", title,
        f"Rate the fix to close it · {no}", ticket, actor=actor, note=note, merge=True,
    )
    _notify_users(
        [uid for uid in _hos_ids(ticket) if uid != ticket.raised_by_id],
        "ticket_resolved", title, no, ticket, actor=actor, note=note, merge=True,
    )


@_never_fails
def emit_comment_added(ticket, comment) -> None:
    """Tell the assignee, and the requester when they may read it, of a new comment.

    The requester hears only while the ticket is pending or resolved, the
    statuses at which the comments endpoint shows them the thread.
    """
    recipients = [ticket.assigned_to_id]
    if ticket.status in REQUESTER_COMMENT_STATUSES:
        recipients.append(ticket.raised_by_id)
    _notify_users(
        recipients,
        "comment_added",
        f"{_name(comment.author)} commented on {_service(ticket)}",
        f"#{ticket.ticket_no}",
        ticket,
        actor=comment.author,
        note=comment.body or "",
    )


@_never_fails
def emit_ticket_escalated(ticket, holder=None, actor=None, note="") -> None:
    """Tell the two people an escalation actually concerns.

    `holder` is the post the ticket escalated TO, resolved structurally by
    `tickets.escalation.resolve_active_holder`, the same user the TicketLog
    records as `level_user`. The assignee is told separately: the ticket is
    leaving their level. `actor` and `note` are set when someone escalated it
    by hand, and nobody is told of their own escalation.
    """
    level = ticket.current_level.upper()
    service = _service(ticket)

    if holder is not None:
        _notify_users(
            [holder.pk],
            "ticket_escalated",
            f"{_name(actor)} escalated {service} to you" if actor else f"{service} escalated to you",
            f"It reached you as {level} · #{ticket.ticket_no}",
            ticket,
            actor=actor,
            note=note,
        )

    # A technician who also holds the post has already had the message above.
    if ticket.assigned_to_id and (holder is None or ticket.assigned_to_id != holder.pk):
        _notify_users(
            [ticket.assigned_to_id],
            "ticket_escalated",
            f"Your job {service} was escalated",
            f"It went to the {level} · #{ticket.ticket_no}",
            ticket,
            actor=actor,
            note=note,
        )


@_never_fails
def emit_feedback_replied(feedback, actor) -> None:
    """The admin's answer to what someone said about Resolver, sent to them with what they said."""
    if feedback.author_id is None:
        return
    _notify_users(
        [feedback.author_id],
        "feedback_replied",
        "Your feedback has a reply",
        f"You said: “{feedback.message}”",
        actor=actor,
        note=feedback.reply,
    )
