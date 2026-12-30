"""Moving a ticket up a level when it has been open too long: technician to HOS to HOD.

Each priority sets the two thresholds. A vacant post is skipped. Every pass of the check is kept
as an `EscalationRun`, which is how the admin knows the schedule is alive.
"""

import logging
from datetime import timedelta

from django.conf import settings
from django.db import transaction
from django.db.models import F
from django.utils import timezone

from apps.accounts.scope import post_holder
from apps.notifications import mailing
from apps.notifications.notify import emit_ticket_escalated
from apps.tickets.lifecycle import TransitionError
from apps.tickets.models import ACTIVE_STATUSES, LEVEL_ORDER, LEVELS, EscalationRun, Ticket, TicketLog

logger = logging.getLogger(__name__)

# A schedule that has missed this many of its runs has stopped, and a run that
# has gone this many intervals without finishing has died.
MISSED_RUNS_BEFORE_STALE = 4


def thresholds(priority):
    """The two structural steps for a priority, in order, as (level, minutes)."""
    return (
        ("hos", priority.escalate_to_hos_minutes),
        ("hod", priority.escalate_to_hod_minutes),
    )


def active_elapsed(ticket, now):
    """How long the clock has actually run — time spent on hold does not count."""
    end = ticket.paused_at if ticket.paused_at is not None else now
    return (end - ticket.clock_started_at) - ticket.accumulated_pause


def next_step(ticket, now):
    """Where the ticket climbs to now, as (level, holder), or None. Reads, never writes.

    A vacant post is skipped, so the ticket keeps climbing until it reaches
    someone who can act on it.
    """
    current_order = LEVEL_ORDER[ticket.current_level]
    remaining = [
        (level, minutes)
        for level, minutes in thresholds(ticket.priority)
        if LEVEL_ORDER[level] > current_order
    ]
    if not remaining:
        return None
    if active_elapsed(ticket, now) < timedelta(minutes=remaining[0][1]):
        return None
    return _first_holder(ticket, [level for level, _ in remaining])


def _first_holder(ticket, levels):
    """The first of `levels` with someone in post, as (level, holder), or None."""
    for level in levels:
        holder = post_holder(level, campus=ticket.requester_campus)
        if holder is not None:
            return level, holder
    return None


def _move(ticket, level, holder, actor=None, note=""):
    """Put the ticket at `level`, log it, and tell the people it concerns."""
    old_level = ticket.current_level
    ticket.current_level = level
    ticket.save(update_fields=["current_level", "updated_at"])
    TicketLog.objects.create(
        ticket=ticket,
        actor=actor,
        event_type="escalated",
        from_value=old_level,
        to_value=level,
        reason=note,
        level_user=holder,
    )
    emit_ticket_escalated(ticket, holder, actor=actor, note=note)


@transaction.atomic
def escalate_now(ticket, actor, note):
    """Raise a job being worked to the next level with someone in post, now, with why.

    The caller holds the row lock. Only a job in progress or on hold, and
    never past the HOD.
    """
    note = (note or "").strip()
    if not note:
        raise TransitionError("Say why it needs escalating.")
    if ticket.status not in ("in_progress", "pending"):
        raise TransitionError("Only a job being worked or on hold can be escalated.")
    above = [level for level, _ in LEVELS if LEVEL_ORDER[level] > LEVEL_ORDER[ticket.current_level]]
    step = _first_holder(ticket, above)
    if step is None:
        raise TransitionError("Nobody holds a post above this level.")
    _move(ticket, *step, actor=actor, note=note)
    return ticket


def _climbable():
    """Every live ticket below the HOD, the ones that might climb, in pk order."""
    return Ticket.objects.filter(status__in=ACTIVE_STATUSES).exclude(current_level="hod").order_by("pk")


def _candidates():
    """Every ticket that might climb, as (pk, current_level) read now."""
    return list(_climbable().values_list("pk", "current_level"))


def _escalate_candidates(candidates, now, on_move=None, on_error=None):
    """Escalate each candidate still at the level it was read at; yield (ticket, from, to).

    Each ticket is locked in its own transaction, so two runs at once never move one twice. `on_move`
    runs inside that transaction, so its count commits with the move. With `on_error`, a ticket that
    raises is skipped and the run goes on.
    """
    for pk, level in candidates:
        try:
            with transaction.atomic():
                ticket = (
                    Ticket.objects.select_related("priority", "requester_campus")
                    .select_for_update(of=("self",))
                    .filter(pk=pk, current_level=level, status__in=ACTIVE_STATUSES)
                    .first()
                )
                step = ticket and next_step(ticket, now)
                if not step:
                    continue
                _move(ticket, *step)
                if on_move:
                    on_move(step[0])
        except Exception as exc:
            if on_error is None:
                raise
            logger.exception("Escalating ticket %s failed", pk)
            on_error(f"ticket {pk}: {type(exc).__name__}: {exc}")
            continue
        yield ticket, level, step[0]


def run_escalations():
    """Escalate every eligible ticket. Returns how many moved."""
    return sum(1 for _ in _escalate_candidates(_candidates(), timezone.now()))


def record_run(started_by=None, scheduled=False):
    """Run the check and keep a record of it, counting each move as it lands.

    A ticket that raises is noted and skipped. A run that cannot start keeps its error and re-raises.
    """
    run = EscalationRun.objects.create(started_by=started_by, scheduled=scheduled)
    errors = []

    def note(message):
        errors.append(message)
        run.error = "; ".join(errors)[:2000]
        run.save(update_fields=["error"])

    try:
        with mailing.together():
            for _ in _escalate_candidates(
                _candidates(), timezone.now(), on_move=lambda level: _tally(run.pk, level), on_error=note
            ):
                pass
    except Exception as exc:
        note(f"{type(exc).__name__}: {exc}")
        raise
    run.finished_at = timezone.now()
    run.save(update_fields=["finished_at"])
    run.refresh_from_db(fields=["to_hos", "to_hod"])
    return run


def _tally(run_pk, level):
    """Count one move on its run, in the database, so a rolled-back tally leaves no trace."""
    field = "to_hos" if level == "hos" else "to_hod"
    EscalationRun.objects.filter(pk=run_pk).update(**{field: F(field) + 1})


def preview():
    """What a run would move now, as (ticket, from_level, to_level). Writes nothing."""
    now = timezone.now()
    moves = []
    for ticket in _climbable().select_related("priority", "requester_campus"):
        step = next_step(ticket, now)
        if step:
            moves.append((ticket, ticket.current_level, step[0]))
    return moves


def overdue_after():
    """How long a run may go without finishing before it is taken to have stopped."""
    return timedelta(minutes=settings.ESCALATION_INTERVAL_MINUTES * MISSED_RUNS_BEFORE_STALE)


def schedule_state():
    """The schedule's state, with its last finished run. Only scheduled runs count.

    "never": none has started. "stale": none has started within `overdue_after`. "failing": the latest
    run to end failed or was killed. "running": otherwise.
    """
    now = timezone.now()
    scheduled = EscalationRun.objects.filter(scheduled=True)
    latest = scheduled.first()
    last = scheduled.filter(finished_at__isnull=False).first()
    if latest is None:
        return "never", None
    if now - latest.started_at > overdue_after():
        return "stale", last
    settled = next((o for o in (run_outcome(run, now) for run in scheduled[:2]) if o != "running"), None)
    return ("failing" if settled in ("failed", "did_not_finish") else "running"), last


def run_outcome(run, now):
    """A run's outcome: failed, finished, running, or did_not_finish (stopped with no error)."""
    if run.error:
        return "failed"
    if run.finished_at:
        return "finished"
    return "running" if now - run.started_at <= overdue_after() else "did_not_finish"
