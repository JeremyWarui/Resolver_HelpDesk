"""
Every change to a ticket's status, assignee, priority or rating. A view calls a function here, never writes one.

Each function keeps the SLA clock, the trail and the messages in step. `escalation` moves a ticket's level.
"""

import uuid
from datetime import timedelta

from django.db import transaction
from django.http import Http404
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework.exceptions import PermissionDenied

from apps.accounts.identity import display_name
from apps.notifications import mailing
from apps.notifications.notify import (
    discard_held,
    emit_ticket_assigned,
    emit_ticket_cancelled,
    emit_ticket_rated,
    emit_ticket_resolved,
    emit_ticket_status_changed,
    held,
    lock_held,
)
from apps.tickets.models import (
    ACTIVE_STATUSES,
    CANCELLED,
    PENDING_REASON_CODES,
    PENDING_REASON_LABELS,
    TERMINAL_STATUSES,
    BulkAssignment,
    TicketLog,
)

UNDO_SECONDS = 10

# Where a ticket may go from each status. Mirrored by VALID_NEXT_STATUS in
# frontend/src/constants/tickets.ts; change the two together.
ALLOWED = {
    "open": {"assigned"},
    "assigned": {"in_progress"},
    "in_progress": {"pending", "resolved"},
    "pending": {"in_progress", "resolved"},
    "resolved": {"closed", "open"},
    "closed": {"open"},
}

# What the trail calls a move to each of these; any other is "status_changed".
MOVE_EVENTS = {"resolved": "resolved", "closed": "closed", "open": "reopened"}

# Every field a move may change.
MOVED_FIELDS = [
    "status",
    "assigned_to",
    "current_level",
    "clock_started_at",
    "paused_at",
    "accumulated_pause",
    "pending_reason",
    "resolution_due_at",
    "resolved_at",
    "rating",
    "rating_comment",
    "rated_at",
    "updated_at",
]


class TransitionError(Exception):
    """A status change that is not allowed from where the ticket is now."""


class AlreadyRated(TransitionError):
    """The ticket carries a rating for its current resolution."""


@transaction.atomic
def transition_status(ticket, new_status, actor, reason="", pending_reason="", notify=True):
    """Move a ticket to `new_status`: check the move, carry the clock with it, log it, tell people.

    `reason` is the free-text note, required to reopen. `pending_reason` is one of the six codes, required to go on hold.
    `notify` is off when the caller sends one message for several moves.
    """
    reason, pending_reason = (reason or "").strip(), (pending_reason or "").strip()
    if ticket.status == "pending" and new_status == "pending":
        return _change_hold_reason(ticket, actor, reason, pending_reason)
    _check_move(ticket.status, new_status, reason, pending_reason)

    old_status, previous_assignee_id = ticket.status, ticket.assigned_to_id
    now = timezone.now()
    if old_status == "pending":
        _end_hold(ticket, now)
    if new_status == "pending":
        ticket.paused_at, ticket.pending_reason = now, pending_reason
    elif new_status == "resolved":
        ticket.resolved_at = now
    elif new_status == "open":
        _start_over(ticket, now)
    ticket.status = new_status
    ticket.save(update_fields=MOVED_FIELDS)

    hold_label = PENDING_REASON_LABELS[pending_reason] if new_status == "pending" else ""
    TicketLog.objects.create(
        ticket=ticket,
        actor=actor,
        event_type=MOVE_EVENTS.get(new_status, "status_changed"),
        from_value=old_status,
        to_value=new_status,
        reason=" — ".join(part for part in (hold_label, reason) if part),
        hold_reason=pending_reason if new_status == "pending" else "",
    )
    if notify and new_status == "resolved":
        emit_ticket_resolved(ticket, actor, note=reason)
    elif notify:
        emit_ticket_status_changed(
            ticket, actor, old_status, note=reason, hold_reason=hold_label, previous_assignee_id=previous_assignee_id
        )
    return ticket


def _check_move(old_status, new_status, reason, pending_reason):
    """Raise TransitionError unless the ticket may move, and a hold or a reopen says why."""
    if new_status not in ALLOWED.get(old_status, set()):
        raise TransitionError(f"Cannot transition from '{old_status}' to '{new_status}'.")
    if new_status == "open" and not reason:
        raise TransitionError("Say what is still wrong.")
    if new_status != "pending":
        return
    if not pending_reason:
        raise TransitionError("A reason is required when moving to pending.")
    if pending_reason not in PENDING_REASON_CODES:
        raise TransitionError(f"Unknown pending reason: '{pending_reason}'.")


def _end_hold(ticket, now):
    """Restart the clock, moving the resolution target out by however long the hold lasted."""
    pause = now - ticket.paused_at
    ticket.accumulated_pause += pause
    ticket.resolution_due_at += pause
    ticket.paused_at, ticket.pending_reason = None, ""


def _start_over(ticket, now):
    """Reopen: nobody has it, at the technician level, on a fresh clock and with no rating.

    The response was made the first time, so its target stays where it was.
    """
    ticket.assigned_to = None
    ticket.current_level = "technician"
    ticket.clock_started_at = now
    _, ticket.resolution_due_at = ticket.priority.due_dates(now)
    ticket.accumulated_pause = timedelta(0)
    ticket.resolved_at = None
    ticket.rating, ticket.rating_comment, ticket.rated_at = None, "", None


@transaction.atomic
def _change_hold_reason(ticket, actor, reason, pending_reason):
    """Keep a held ticket held, for a new cause: logged as the two moves it is, sent as one message."""
    if pending_reason == ticket.pending_reason:
        raise TransitionError("The ticket is already held for that reason.")
    transition_status(ticket, "in_progress", actor, reason="Hold reason updated", notify=False)
    transition_status(ticket, "pending", actor, reason=reason, pending_reason=pending_reason, notify=False)
    emit_ticket_status_changed(
        ticket, actor, "pending", new_status="pending",
        note=reason, hold_reason=PENDING_REASON_LABELS[pending_reason],
    )
    return ticket


def claim_ticket(ticket, technician):
    """A technician takes an open ticket nobody has, and starts work on it.

    The caller holds the row lock, so the second of two claims at once finds it taken. The trail gets the
    same rows as an assignment and a start made by hand; people get one message.
    """
    if ticket.status != "open" or ticket.assigned_to_id is not None:
        raise TransitionError("Ticket has already been claimed or assigned.")

    ticket.assigned_to = technician
    ticket.save(update_fields=["assigned_to", "updated_at"])
    TicketLog.objects.create(
        ticket=ticket, actor=technician, event_type="assigned", from_value="", to_value=display_name(technician)
    )
    transition_status(ticket, "assigned", technician, notify=False)
    transition_status(ticket, "in_progress", technician, notify=False)
    emit_ticket_assigned(ticket, technician, claimed=True)
    return ticket


@transaction.atomic
def cancel_ticket(ticket, actor, reason=""):
    """The requester withdraws a job nobody has been assigned. Final.

    The caller holds the row lock, so an assignment made a moment before wins.
    """
    if ticket.status != "open" or ticket.assigned_to_id is not None:
        raise TransitionError("Only a job nobody has been assigned can be cancelled.")
    reason = (reason or "").strip()
    ticket.status = CANCELLED
    ticket.save(update_fields=["status", "updated_at"])
    TicketLog.objects.create(
        ticket=ticket, actor=actor, event_type="cancelled",
        from_value="open", to_value=CANCELLED, reason=reason,
    )
    emit_ticket_cancelled(ticket, actor, note=reason)
    return ticket


@transaction.atomic
def rate_ticket(ticket, actor, rating, comment=""):
    """Record the requester's rating, and close the ticket if it is resolved.

    A ticket closed without a rating may still be rated.
    """
    if ticket.status not in TERMINAL_STATUSES:
        raise TransitionError("Feedback can only be submitted once the ticket is resolved.")
    # `rated_at`, not `rating`: a one-star rating is still a rating.
    if ticket.rated_at is not None:
        raise AlreadyRated("Feedback has already been submitted.")

    ticket.rating = rating
    ticket.rating_comment = comment
    ticket.rated_at = timezone.now()
    ticket.save(update_fields=["rating", "rating_comment", "rated_at", "updated_at"])
    TicketLog.objects.create(
        ticket=ticket, actor=actor, event_type="rated", to_value=str(rating)
    )
    emit_ticket_rated(ticket, actor)

    if ticket.status == "resolved":
        transition_status(ticket, "closed", actor)
    return ticket


def can_take(technician, ticket) -> bool:
    """Whether `technician` can still sign in and works this ticket's (campus, trade) pair."""
    from apps.accounts.models import TechnicianTrade

    return TechnicianTrade.objects.filter(
        campus_id=ticket.requester_campus_id,
        trade_id=ticket.trade_id,
        user=technician,
        user__is_active=True,
    ).exists()


@transaction.atomic
def assign_ticket(ticket, assignee, actor, priority=None, note=""):
    """Hand a live ticket to `assignee`, optionally setting its real priority.

    Reassigning is the same call: `ticket.assigned_to` must still be whoever had it.
    """
    if ticket.status not in ACTIVE_STATUSES:
        reopen = " Reopen it first." if ticket.status in TERMINAL_STATUSES else ""
        raise TransitionError(f"Cannot assign a ticket that is '{ticket.status}'.{reopen}")

    if priority is not None and priority.pk != ticket.priority_id:
        _set_priority(ticket, priority, actor)
    previous_assignee = ticket.assigned_to
    ticket.assigned_to = assignee
    if ticket.status == "open":
        ticket.status = "assigned"
    ticket.save(update_fields=["assigned_to", "status", "updated_at"])

    TicketLog.objects.create(
        ticket=ticket,
        actor=actor,
        event_type="assigned" if previous_assignee is None else "reassigned",
        from_value=display_name(previous_assignee),
        to_value=display_name(assignee),
        reason=note,
    )
    emit_ticket_assigned(ticket, actor, previous_assignee=previous_assignee, note=note)
    return ticket


@transaction.atomic
def set_priority(ticket, priority, actor):
    """Change a live ticket's priority on its own, whoever has it. The same priority again changes nothing."""
    if ticket.status not in ACTIVE_STATUSES:
        raise TransitionError(f"Cannot change the priority of a ticket that is '{ticket.status}'.")
    if priority.pk != ticket.priority_id:
        _set_priority(ticket, priority, actor)


def _set_priority(ticket, priority, actor):
    """Give the ticket its real priority and the targets that go with it, and log it.

    Targets count from the clock's start, so time spent waiting is not handed back, and holds already
    taken still push the resolution target out. Once anyone has had the job its response is made, and
    that target stays.
    """
    old_priority = ticket.priority
    response_due, resolution_due = priority.due_dates(ticket.clock_started_at)
    ticket.priority = priority
    ticket.resolution_due_at = resolution_due + ticket.accumulated_pause
    if ticket.status == "open" and not ticket.logs.filter(event_type="assigned").exists():
        ticket.response_due_at = response_due
    ticket.save(update_fields=["priority", "resolution_due_at", "response_due_at", "updated_at"])
    TicketLog.objects.create(
        ticket=ticket, actor=actor, event_type="priority_changed",
        from_value=old_priority.name, to_value=priority.name,
    )


def snapshot(ticket) -> dict:
    """What undoing an assignment puts back on the ticket."""
    return {
        "ticket": ticket.pk,
        "assigned_to": ticket.assigned_to_id,
        "status": ticket.status,
        "priority": ticket.priority_id,
        "response_due_at": ticket.response_due_at.isoformat(),
        "resolution_due_at": ticket.resolution_due_at.isoformat(),
    }


def _refusal(ticket, seen_holder, assignee, force):
    """Why this job is left alone, or None to assign it."""
    holder = ticket.assigned_to
    if not force and holder is not None and holder.pk not in (seen_holder, assignee.pk):
        return f"{display_name(holder)} has it now."
    if not can_take(assignee, ticket):
        return f"{display_name(assignee)} does not cover {ticket.trade.name} at {ticket.requester_campus.name}."
    return None


def _assign_one(fetch, seen, actor, priority, note, force):
    """Assign one job in its own transaction: its result, and what it was before when it changed."""
    assignee = seen["assigned_to"]
    try:
        with transaction.atomic():
            ticket = fetch(seen["id"])
            refusal = _refusal(ticket, seen["holder"], assignee, force)
            if refusal:
                result = _job_result(seen, ticket.ticket_no, refusal)
                result["holder"] = _person(ticket.assigned_to) if ticket.assigned_to else None
                return result, None
            before = snapshot(ticket)
            assign_ticket(ticket, assignee, actor, priority=priority, note=note)
            before.update(assignee=assignee.pk, left_priority=ticket.priority_id)
    except TransitionError as exc:
        return _job_result(seen, None, str(exc)), None
    except (PermissionDenied, Http404):
        return _job_result(seen, None, "You cannot reach this job."), None
    return {"id": seen["id"], "ticket_no": ticket.ticket_no, "ok": True, "assignee": _person(assignee)}, before


def _job_result(seen, ticket_no, reason) -> dict:
    return {"id": seen["id"], "ticket_no": ticket_no, "ok": False, "reason": reason, "assignee": _person(seen["assigned_to"])}


def _person(user) -> dict:
    return {"id": user.pk, "full_name": display_name(user)}


def bulk_assign(fetch, jobs, actor, priority=None, note="", force=False) -> dict:
    """Assign every job in `jobs` ({id, holder, assigned_to}) to the technician it names, and say what became of each.

    `fetch(pk)` returns the ticket locked and in the caller's scope, or raises. A job someone else took
    since it was shown (`holder`) is left alone unless `force`. With anything changed, the answer carries
    the token that undoes it and how long it may.
    """
    token = uuid.uuid4()
    until = timezone.now() + timedelta(seconds=UNDO_SECONDS)
    with held(token, until), mailing.together():
        outcomes = [_assign_one(fetch, seen, actor, priority, note, force) for seen in jobs]
    answer = {"jobs": [result for result, _ in outcomes]}
    before = [was for _, was in outcomes if was]
    if before:
        BulkAssignment.objects.create(token=token, actor=actor, before=before, undo_until=until)
        # What is left of the window: assigning a long list uses some of it.
        left = (until - timezone.now()).total_seconds()
        answer.update(undo_token=str(token), undo_seconds=max(0, int(left)))
    return answer


def _as_left(ticket, before) -> bool:
    """Whether the job is still as the bulk assign left it."""
    left_as = "assigned" if before["status"] == "open" else before["status"]
    return ticket.assigned_to_id == before["assignee"] and ticket.status == left_as


def _restore(ticket, before, actor):
    """Put one job back as it was before the bulk assign, and log it. A priority set since stays, with its targets."""
    moved_from = ticket.assigned_to
    ticket.assigned_to_id = before["assigned_to"]
    ticket.status = before["status"]
    if ticket.priority_id == before["left_priority"]:
        ticket.priority_id = before["priority"]
        ticket.response_due_at = parse_datetime(before["response_due_at"])
        ticket.resolution_due_at = parse_datetime(before["resolution_due_at"])
    ticket.save(
        update_fields=["assigned_to", "status", "priority", "response_due_at", "resolution_due_at", "updated_at"]
    )
    ticket.refresh_from_db(fields=["assigned_to"])
    TicketLog.objects.create(
        ticket=ticket, actor=actor, event_type="unassigned",
        from_value=display_name(moved_from), to_value=display_name(ticket.assigned_to),
    )


@transaction.atomic
def undo_bulk_assign(record, fetch, actor):
    """Undo a bulk assign while its window is open: every job back, its held messages gone.

    `fetch(pk)` returns the ticket locked and in the caller's scope.
    """
    # Locked before the deadline is read: an email that has not gone by then waits for this answer.
    lock_held(record.token)
    if record.undone_at is not None or timezone.now() > record.undo_until:
        raise TransitionError("It is too late to undo that.")
    jobs = [(fetch(before["ticket"]), before) for before in record.before]
    moved = [ticket.ticket_no for ticket, before in jobs if not _as_left(ticket, before)]
    if moved:
        raise TransitionError(f"{', '.join(moved)} moved on since, so nothing was undone.")
    for ticket, before in jobs:
        _restore(ticket, before, actor)
    discard_held(record.token)
    record.undone_at = timezone.now()
    record.save(update_fields=["undone_at"])
