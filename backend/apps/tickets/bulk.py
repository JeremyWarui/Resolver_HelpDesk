"""
Assigning several jobs to one technician at once, and undoing it while the
window is open.

Each job is assigned in its own transaction under its row lock, so one
refused never stops the rest. The messages the action sends are held back for
`UNDO_SECONDS`; undoing it deletes them unseen and puts every job back as it
was. Undo is all or nothing: if anyone has moved one of the jobs since, it
changes none of them.
"""

import uuid
from datetime import timedelta

from django.db import transaction
from django.http import Http404
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied
from django.utils.dateparse import parse_datetime

from apps.accounts.identity import display_name
from apps.notifications import mailing, notify
from apps.tickets.lifecycle import TransitionError, assign_ticket, can_take
from apps.tickets.models import BulkAssignment, TicketLog

UNDO_SECONDS = 10


def snapshot(ticket) -> dict:
    """What undoing an assignment puts back on the ticket."""
    return {
        "ticket": ticket.pk,
        "assigned_to": ticket.assigned_to_id,
        "status": ticket.status,
        "priority": ticket.priority_id,
        "response_due_at": ticket.response_due_at.isoformat() if ticket.response_due_at else None,
        "resolution_due_at": ticket.resolution_due_at.isoformat() if ticket.resolution_due_at else None,
    }


def _refusal(ticket, seen_holder, assignee, force):
    """Why this job is left alone, or None to assign it."""
    holder = ticket.assigned_to
    if not force and holder is not None and holder.pk not in (seen_holder, assignee.pk):
        return f"{display_name(holder)} has it now."
    if not can_take(assignee, ticket):
        return f"{display_name(assignee)} does not cover {ticket.trade.name} at {ticket.requester_campus.name}."
    return None


def _assign_one(fetch, seen, assignee, actor, priority, note, force):
    """Assign one job as the bulk action asks; its result, and what it was before when it changed."""
    result = {"id": seen["id"], "ticket_no": None, "ok": False}
    with transaction.atomic():
        ticket = fetch(seen["id"])
        result["ticket_no"] = ticket.ticket_no
        reason = _refusal(ticket, seen.get("holder"), assignee, force)
        if reason:
            holder = ticket.assigned_to
            return {**result, "reason": reason,
                    "holder": {"id": holder.pk, "full_name": display_name(holder)} if holder else None}, None
        before = snapshot(ticket)
        assign_ticket(ticket, assignee, actor, priority=priority, note=note)
    return {**result, "ok": True}, before


def bulk_assign(fetch, jobs, assignee, actor, priority=None, note="", force=False) -> dict:
    """Assign every job in `jobs` ({id, holder}) to `assignee`, and say what became of each.

    `fetch(pk)` returns the ticket locked and in the caller's scope, or
    raises. A job someone else took since it was shown (`holder`) is left
    alone unless `force`. With anything changed, the answer carries the
    token that undoes it and how long it may.
    """
    token = uuid.uuid4()
    until = timezone.now() + timedelta(seconds=UNDO_SECONDS)
    results, before = [], []
    with notify.held(token, until), mailing.together():
        for seen in jobs:
            try:
                result, was = _assign_one(fetch, seen, assignee, actor, priority, note, force)
            except TransitionError as exc:
                result, was = {"id": seen["id"], "ticket_no": None, "ok": False, "reason": str(exc)}, None
            except (PermissionDenied, Http404):
                result, was = {"id": seen["id"], "ticket_no": None, "ok": False, "reason": "You cannot reach this job."}, None
            results.append(result)
            if was:
                before.append(was)
    answer = {"assignee": {"id": assignee.pk, "full_name": display_name(assignee)}, "jobs": results}
    if before:
        BulkAssignment.objects.create(token=token, actor=actor, assignee=assignee, before=before, undo_until=until)
        answer.update(undo_token=str(token), undo_seconds=UNDO_SECONDS)
    else:
        notify.discard_held(token)
    return answer


def _as_left(ticket, before, assignee_id) -> bool:
    """Whether the job is still as the bulk assign left it."""
    left_as = "assigned" if before["status"] == "open" else before["status"]
    return ticket.assigned_to_id == assignee_id and ticket.status == left_as


def _restore(ticket, before, actor):
    """Put one job back as it was before the bulk assign, and log it."""
    moved_from = ticket.assigned_to
    ticket.assigned_to_id = before["assigned_to"]
    ticket.status = before["status"]
    ticket.priority_id = before["priority"]
    ticket.response_due_at = parse_datetime(before["response_due_at"]) if before["response_due_at"] else None
    ticket.resolution_due_at = parse_datetime(before["resolution_due_at"]) if before["resolution_due_at"] else None
    ticket.save(update_fields=["assigned_to", "status", "priority", "response_due_at", "resolution_due_at", "updated_at"])
    ticket.refresh_from_db(fields=["assigned_to"])
    TicketLog.objects.create(
        ticket=ticket, actor=actor, event_type="unassigned",
        from_value=display_name(moved_from), to_value=display_name(ticket.assigned_to),
    )


@transaction.atomic
def undo(record, fetch, actor) -> int:
    """Undo a bulk assign while its window is open: every job back, its held messages gone.

    `fetch(pk)` returns the ticket locked and in the caller's scope. Returns
    how many jobs went back.
    """
    # Locked before the deadline is read: an email that has not gone by then waits for this answer.
    notify.lock_held(record.token)
    if record.undone_at is not None or timezone.now() > record.undo_until:
        raise TransitionError("It is too late to undo that.")
    jobs = [(fetch(before["ticket"]), before) for before in record.before]
    moved = [ticket.ticket_no for ticket, before in jobs if not _as_left(ticket, before, record.assignee_id)]
    if moved:
        raise TransitionError(f"{', '.join(moved)} moved on since, so nothing was undone.")
    for ticket, before in jobs:
        _restore(ticket, before, actor)
    notify.discard_held(record.token)
    record.undone_at = timezone.now()
    record.save(update_fields=["undone_at"])
    return len(jobs)
