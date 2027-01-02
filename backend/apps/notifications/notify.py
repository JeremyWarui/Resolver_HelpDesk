"""In-app notifications: one message to each person an action concerns, never to who did it.

A job on a job card joins the reader's unread message for that card and
update, so a card's jobs arrive as one message. Every emitter is wrapped in
`@_never_fails`, so a failed message never undoes the work it reports. Each
message is also handed to `mailing`, which emails it.

A title is the job's number and what happened to it, never who did it. It is
the email's subject too.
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
from apps.tickets.models import CANCELLED, REQUESTER_COMMENT_STATUSES

logger = logging.getLogger(__name__)


def _never_fails(emit):
    """A failed notification is logged and rolled back alone; the ticket update carries on."""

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


def _head_ids(ticket) -> list[int]:
    """Who assigns the ticket: its campus's HOS, or the HOD while that post is vacant."""
    return _hos_ids(ticket) or _holder_ids("hod", ticket)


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


def _job_line(ticket, said, note) -> dict:
    """One job as a card's message lists it: "/1 Leaking tap, Room 12", and what was written."""
    return {
        "id": ticket.pk,
        "no": ticket.ticket_no[len(ticket.job_card.card_no):],
        "item": ticket.service_item.label,
        "where": ticket.location_detail or ticket.facility.name,
        "at": ticket.facility.name,
        "said": said,
        "note": ". ".join(filter(None, [said, (note or "").strip()])),
    }


def _about(ticket, said="") -> str:
    """A message's second line: the news in a few words, then the issue and its place."""
    return " · ".join(filter(None, [said, f"{ticket.service_item.label}, {ticket.place}"]))


def _title(event_type, ticket, text) -> str:
    """The job's number and the news; a new job goes by its card's number."""
    no = ticket.job_card.card_no if event_type == "ticket_created" else ticket.ticket_no
    return f"{no} {text}"


def _jobs(happened):
    """The words for several jobs: "3 jobs have been resolved"."""
    return lambda jobs: f"{len(jobs)} jobs {happened}"


def _merge_into(uid, event_type, text, ticket, note, *, said, to_status, many):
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
        jobs = [j for j in existing.jobs if j["id"] != ticket.pk] + [_job_line(ticket, said, note)]
        if len(jobs) > 1:
            title = f"{card.card_no} {many(jobs)}"
            body, note = ", ".join(dict.fromkeys(j["at"] for j in jobs if j.get("at"))), ""
        else:
            title, body = _title(event_type, ticket, text), _about(ticket, said)
        Notification.objects.filter(pk=existing.pk).update(
            jobs=jobs, title=_clip(title, 128), body=_clip(body, 256), note=note,
            created_at=timezone.now(), emailed_at=None, emailed=False,
        )
    return existing.pk


def _notify_users(user_ids, event_type, text, ticket, *, actor=None, said="", note="", to_status="", many=None, in_app=False) -> None:
    """Write one message per recipient, never to the actor, and hand them all to `mailing`.

    `text` follows the job's number, and `said` opens the line under it. With `many`, the words for
    several jobs, a job joins the reader's unread message for its card and update. `in_app` sends no email.
    """
    recipients = {uid for uid in user_ids if uid and uid != getattr(actor, "pk", None)}
    note = (note or "").strip()
    batch, held_until = _HOLD.get() or (None, None)
    written = []
    for uid in recipients:
        merged = many and _merge_into(
            uid, event_type, text, ticket, note, said=said, to_status=to_status, many=many)
        written.append(merged or Notification.objects.create(
            user_id=uid,
            event_type=event_type,
            title=_clip(_title(event_type, ticket, text), 128),
            body=_clip(_about(ticket, said), 256),
            ticket=ticket,
            actor=actor,
            note=note,
            to_status=to_status,
            job_card=ticket.job_card,
            jobs=[_job_line(ticket, said, note)],
            batch=batch,
            held_until=held_until,
            emailed=in_app,
        ).pk)
    mailing.queue(written, until=held_until, card=True)


def _raised(jobs) -> str:
    """The words for new jobs: a card with its first job on it is new, one without has been added to."""
    if any(j["no"] == "/1" for j in jobs):
        return "A new job card has been raised"
    return "A job has been added" if len(jobs) == 1 else f"{len(jobs)} jobs have been added"


@_never_fails
def emit_ticket_created(ticket) -> None:
    """The requester hears it arrived, and whoever assigns it hears it is waiting."""
    raiser = ticket.raised_by
    received = "Your ticket has been received"
    _notify_users([raiser.pk], "ticket_created", received, ticket, many=lambda jobs: received)
    _notify_users(_head_ids(ticket), "ticket_created", _raised([_job_line(ticket, "", "")]), ticket,
                  actor=raiser, many=_raised)


@_never_fails
def emit_ticket_assigned(ticket, actor, previous_assignee=None, note="", claimed=False) -> None:
    """Tell the technician, whoever had the job before, and the requester that it is assigned.

    The requester's carries `to_status`, so it never joins the one to a technician who raised the
    card. Only the technician reads the HOS's handover note. Handing the job to the
    technician who already has it is no news: they hear the note, if there is one.
    """
    assignee, before = ticket.assigned_to, previous_assignee
    if before is not None and before.pk == assignee.pk:
        if note:
            _notify_users([assignee.pk], "ticket_assigned", "has a new note", ticket,
                          actor=actor, note=note, in_app=True)
        return

    # Someone in two of these places hears once, as the first.
    _notify_users([assignee.pk], "ticket_assigned", "has been assigned to you", ticket,
                  actor=actor, note=note, many=_jobs("have been assigned to you"))
    if before is not None:
        _notify_users([before.pk], "ticket_status_changed", "is no longer assigned to you", ticket,
                      actor=actor, to_status="assigned")
    if ticket.raised_by_id not in (assignee.pk, getattr(before, "pk", None)):
        _notify_users([ticket.raised_by_id], "ticket_assigned",
                      f"has been assigned to {'a' if before is None else 'another'} technician", ticket,
                      actor=actor, said="Work has started" if claimed else "", to_status="assigned",
                      many=_jobs("have been assigned"))


@_never_fails
def emit_ticket_status_changed(
    ticket, actor, old_status, new_status=None, note="", hold_reason="", previous_assignee_id=None
) -> None:
    """Tell the people waiting on the ticket that it moved, with the note written.

    `new_status` defaults to the ticket's; the seed passes it, replaying a
    history on a ticket already at its final status.
    """
    status = new_status or ticket.status
    was_held = old_status == "pending"
    recipients, said, many = [ticket.raised_by_id], "", None
    if status == "in_progress":
        text, many = f"Work has {'resumed' if was_held else 'started'}", _jobs("are being worked on")
        if was_held:
            recipients += _hos_ids(ticket)
    elif status == "pending":
        text, said = "has a new hold reason" if was_held else "has been put on hold", hold_reason
        many = None if was_held else _jobs("have been put on hold")
        recipients += _hos_ids(ticket)
    elif status == "open":
        # The HOS must assign it again; whoever had it hears it came back.
        text, said = "has been reopened", "It needs assigning again"
        recipients += [*_hos_ids(ticket), previous_assignee_id]
    elif status == "closed":
        text = "has been closed"
    else:
        return
    _notify_users(recipients, "ticket_status_changed", text, ticket,
                  actor=actor, said=said, note=note, to_status=status, many=many)


@_never_fails
def emit_ticket_cancelled(ticket, actor, note="") -> None:
    """Whoever was to assign the job hears it was withdrawn, and why."""
    _notify_users(_head_ids(ticket), "ticket_status_changed", "has been cancelled", ticket,
                  actor=actor, said="Nobody needs to go", note=note, to_status=CANCELLED)


@_never_fails
def emit_ticket_resolved(ticket, actor, note="") -> None:
    """The requester hears it is fixed, to rate it; the HOS hears too."""
    _notify_users([ticket.raised_by_id, *_hos_ids(ticket)], "ticket_resolved", "has been resolved", ticket,
                  actor=actor, note=note, many=_jobs("have been resolved"))


@_never_fails
def emit_ticket_rated(ticket, actor) -> None:
    """The technician hears how their work was rated, and so does the HOS."""
    rating = {"actor": actor, "said": f"{ticket.rating} out of 5", "note": ticket.rating_comment}
    _notify_users([ticket.assigned_to_id], "ticket_rated", "Your work has been rated", ticket,
                  many=lambda jobs: f"Your work on {len(jobs)} jobs has been rated", **rating)
    _notify_users([uid for uid in _hos_ids(ticket) if uid != ticket.assigned_to_id], "ticket_rated",
                  "has been rated", ticket, many=_jobs("have been rated"), **rating)


@_never_fails
def emit_comment_added(ticket, comment) -> None:
    """Tell the assignee, whoever heads the section, and the requester when they may read it, of a new comment.

    In the app only. The requester hears only while the ticket is pending or resolved, the
    statuses at which the comments endpoint shows them the thread.
    """
    author, staff, requester = comment.author, [ticket.assigned_to_id, *_head_ids(ticket)], ticket.raised_by_id
    text, note = "has a new comment", comment.body or ""
    _notify_users(staff, "comment_added", text, ticket,
                  actor=author, said=f"From {display_name(author)}", note=note, in_app=True)
    if ticket.status in REQUESTER_COMMENT_STATUSES and requester not in staff:
        _notify_users([requester], "comment_added", text, ticket, actor=author, note=note, in_app=True)


@_never_fails
def emit_ticket_escalated(ticket, holder, actor=None, note="") -> None:
    """Tell `holder`, whose level the ticket reached, and the technician whose level it left.

    `actor` and `note` are set when someone escalated it by hand.
    """
    _notify_users([holder.pk], "ticket_escalated", "has been escalated to you", ticket, actor=actor, note=note)
    # A technician who also holds the post has already had the message above.
    if ticket.assigned_to_id != holder.pk:
        _notify_users([ticket.assigned_to_id], "ticket_escalated", "has been escalated", ticket,
                      actor=actor, said=f"Now with the {ticket.current_level.upper()}", note=note)


@_never_fails
def emit_feedback_replied(feedback, actor) -> None:
    """The admin's answer to what someone said about Resolver, sent to them with what they said."""
    if feedback.author_id in (None, actor.pk):
        return
    row = Notification.objects.create(
        user_id=feedback.author_id, event_type="feedback_replied", title="Your feedback has a reply",
        body=_clip(f"You said: “{feedback.message}”", 256), actor=actor, note=feedback.reply,
    )
    mailing.queue([row.pk])
