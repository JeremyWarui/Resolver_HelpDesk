"""Writes one demo ticket's past: its trail, comments and messages, each stamped when it happened.

Messages go through the real emitters, so the demo's recipients are production's.
"""

from contextlib import contextmanager
from datetime import timedelta

from django.db.models import Q
from django.utils import timezone

from apps.accounts.identity import display_name
from apps.common.demo_data import (
    COMPLETION_NOTES,
    HANDOVER_NOTES,
    HOLD_WEIGHTS,
    PAST_HOLDS,
    PENDING_NOTES,
    PROGRESS_NOTES,
    RATING_COMMENTS,
    SUPERVISOR_NOTES,
)
from apps.notifications.models import Notification
from apps.notifications.notify import (
    emit_comment_added,
    emit_ticket_assigned,
    emit_ticket_created,
    emit_ticket_rated,
    emit_ticket_resolved,
    emit_ticket_status_changed,
)
from apps.tickets.models import PENDING_REASON_LABELS, TERMINAL_STATUSES, Ticket, TicketComment, TicketLog


class DemoHistory:
    """The history a demo ticket's status implies. The order of the draws decides the data, so keep it."""

    def __init__(self, ticket, technician, hos, rng, now):
        self.ticket, self.technician, self.hos = ticket, technician, hos
        self.rng, self.now = rng, now

    def write(self):
        """Follow the ticket from raised to the status it holds."""
        ticket = self.ticket
        self._raised()
        if ticket.status == "open":
            return
        assigned_at = self._assigned_at()
        # A claim goes straight to in progress at Low; a job still at assigned,
        # or with a real priority, was handed over by the HOS.
        claimable = ticket.status != "assigned" and ticket.priority.name == "Low"
        if claimable and self.rng.random() < 0.4:
            self._claimed(assigned_at)
            started_at = assigned_at
        else:
            self._handed_over(assigned_at)
            if ticket.status == "assigned":
                return
            started_at = self._started(assigned_at)

        if ticket.status in TERMINAL_STATUSES:
            self._finished(started_at)
        else:
            self._still_worked(started_at)

    def _raised(self):
        ticket = self.ticket
        self._log(ticket.created_at, "created", ticket.raised_by, to_value=ticket.ticket_no)
        with self._dated(ticket.created_at):
            emit_ticket_created(ticket)

    def _assigned_at(self):
        """Mostly inside the response target, sometimes past it."""
        raised_at, rng = self.ticket.created_at, self.rng
        target = timedelta(minutes=self.ticket.priority.response_minutes)
        share = rng.uniform(0.1, 0.9) if rng.random() < 0.85 else rng.uniform(1.2, 3.0)
        return self._by_now(raised_at, raised_at + target * share)

    def _claimed(self, at):
        """As `claim_ticket` does it: the assignment and both moves in one moment, and one message."""
        self._log(at, "assigned", self.technician, to_value=display_name(self.technician))
        self._log(at, "status_changed", self.technician, from_value="open", to_value="assigned")
        self._log(at, "status_changed", self.technician, from_value="assigned", to_value="in_progress")
        with self._dated(at):
            emit_ticket_assigned(self.ticket, self.technician, claimed=True)

    def _handed_over(self, at):
        """As `assign_ticket` does it: the HOS sets the real priority as they hand the job over."""
        note = self.rng.choice(HANDOVER_NOTES) if self.rng.random() < 0.5 else ""
        priority = self.ticket.priority.name
        if priority != "Low":
            self._log(at - timedelta(seconds=1), "priority_changed", self.hos, from_value="Low", to_value=priority)
        self._log(at, "assigned", self.hos, to_value=display_name(self.technician), reason=note)
        with self._dated(at):
            emit_ticket_assigned(self.ticket, self.hos, note=note)

    def _started(self, assigned_at):
        """The technician starts a while after the handover, sometimes with a progress note. Returns when."""
        at = self._by_now(assigned_at, assigned_at + timedelta(minutes=self.rng.randint(5, 240)))
        self._log(at, "status_changed", self.technician, from_value="assigned", to_value="in_progress")
        note = self.rng.choice(PROGRESS_NOTES) if self.rng.random() < 0.4 else ""
        with self._dated(at):
            emit_ticket_status_changed(self.ticket, self.technician, "assigned", new_status="in_progress", note=note)
        return at

    def _still_worked(self, started_at):
        """A live job: on hold if its status says so, a progress comment, and now and then the HOS chasing it."""
        rng = self.rng
        held_at = self._held_now(started_at) if self.ticket.status == "pending" else None

        def status_at(when):
            return "pending" if held_at is not None and when >= held_at else "in_progress"

        when = self._by_now(started_at, started_at + timedelta(minutes=rng.randint(10, 180)))
        self._comment(self.technician, when, rng.choice(PROGRESS_NOTES), status_at(when))
        # A held job is always chased, after the hold began: the requester reads that one.
        if held_at is not None or rng.random() < 0.35:
            since = held_at or started_at
            when = self._by_now(since, since + timedelta(hours=rng.randint(4, 30)))
            self._comment(self.hos, when, rng.choice(SUPERVISOR_NOTES), status_at(when))

    def _held_now(self, started_at):
        """Put the job on the hold it is still on. Returns when."""
        reason = self.rng.choices(list(PENDING_NOTES), weights=HOLD_WEIGHTS)[0]
        at = self._by_now(started_at, started_at + timedelta(hours=self.rng.randint(1, 12)))
        self._update(paused_at=at, pending_reason=reason)
        self._hold(at, reason)
        return at

    def _finished(self, started_at):
        """A settled job: perhaps held once, a closing comment, resolved, then closed if its status says so."""
        fixed_at = self._fixed_at(started_at)
        pause = self._held_once(started_at, fixed_at)
        resolved_at = fixed_at + pause
        self._update(resolved_at=resolved_at)

        # Before it settles, and never while it was held: any moment drawn is after the hold began.
        when = started_at + (fixed_at - started_at) * self.rng.uniform(0.5, 0.95) + pause
        self._comment(self.technician, when, self.rng.choice(COMPLETION_NOTES))

        # Picked by pk, not drawn, so no later draw shifts.
        note = COMPLETION_NOTES[self.ticket.pk % len(COMPLETION_NOTES)]
        self._log(resolved_at, "resolved", self.technician, from_value="in_progress", to_value="resolved", reason=note)
        with self._dated(resolved_at):
            emit_ticket_resolved(self.ticket, self.technician, note=note)
        if self.ticket.status == "closed":
            self._closed(resolved_at)

    def _fixed_at(self, started_at):
        """Mostly inside the resolution target, some late, and never before the work had time to be done."""
        rng, raised_at = self.rng, self.ticket.created_at
        target = timedelta(minutes=self.ticket.priority.resolution_minutes)
        share = rng.uniform(0.2, 0.95) if rng.random() < 0.78 else rng.uniform(1.1, 2.5)
        soonest = started_at + timedelta(minutes=rng.randint(30, 240))
        return self._by_now(started_at, max(raised_at + target * share, soonest))

    def _held_once(self, started_at, fixed_at):
        """Hold every fourth settled job for a while, moving its resolution target out by as long.

        Picked by pk, not drawn. Returns how long it was held.
        """
        pk = self.ticket.pk
        pause = timedelta(hours=2 + pk % 47)
        if pk % 4 or fixed_at + pause > self.now:
            return timedelta()
        held_at = started_at + (fixed_at - started_at) / 3
        resumed_at = held_at + pause
        self._hold(held_at, PAST_HOLDS[pk // 4 % len(PAST_HOLDS)])
        self._log(resumed_at, "status_changed", self.technician, from_value="pending", to_value="in_progress")
        with self._dated(resumed_at):
            emit_ticket_status_changed(self.ticket, self.technician, "pending", new_status="in_progress")
        self._update(accumulated_pause=pause, resolution_due_at=self.ticket.resolution_due_at + pause)
        return pause

    def _closed(self, resolved_at):
        """The requester closes it, most of them by rating it."""
        ticket, rng = self.ticket, self.rng
        at = self._by_now(resolved_at, resolved_at + timedelta(hours=rng.randint(2, 48)))
        self._log(at, "closed", ticket.raised_by, from_value="resolved", to_value="closed")
        with self._dated(at):
            emit_ticket_status_changed(ticket, ticket.raised_by, "resolved", new_status="closed")
        if rng.random() < 0.7:
            rating = rng.choices([2, 3, 4, 5], weights=[1, 2, 4, 5])[0]
            comment = rng.choice(RATING_COMMENTS[rating]) if rng.random() < 0.55 else ""
            self._update(rating=rating, rating_comment=comment, rated_at=at)
            ticket.rating, ticket.rating_comment = rating, comment
            with self._dated(at):
                emit_ticket_rated(ticket, ticket.raised_by)
            # `rate_ticket` logs the rating just before the close it causes.
            self._log(at - timedelta(seconds=1), "rated", ticket.raised_by, to_value=str(rating))

    def _hold(self, at, reason):
        """Put a working job on hold, as `transition_status` logs and tells it."""
        label, note = PENDING_REASON_LABELS[reason], PENDING_NOTES[reason]
        self._log(at, "status_changed", self.technician, from_value="in_progress", to_value="pending",
                  reason=f"{label} — {note}", hold_reason=reason)
        with self._dated(at):
            emit_ticket_status_changed(
                self.ticket, self.technician, "in_progress", new_status="pending", note=note, hold_reason=label
            )

    def _comment(self, author, when, body, status_then="in_progress"):
        """Write a comment and its message. The ticket's status at the time decides whether its requester was told."""
        comment = TicketComment.objects.create(ticket=self.ticket, author=author, body=body)
        TicketComment.objects.filter(pk=comment.pk).update(created_at=when)
        final_status, self.ticket.status = self.ticket.status, status_then
        with self._dated(when):
            emit_comment_added(self.ticket, comment)
        self.ticket.status = final_status

    def _log(self, when, event_type, actor, **fields):
        """Write a trail row, then stamp it `when`: `created_at` is set to now on its own."""
        log = TicketLog.objects.create(ticket=self.ticket, event_type=event_type, actor=actor, **fields)
        TicketLog.objects.filter(pk=log.pk).update(created_at=when)

    def _update(self, **fields):
        Ticket.objects.filter(pk=self.ticket.pk).update(**fields)

    def _by_now(self, after, when):
        """`when`, or if that is still to come, a moment between `after` and now."""
        if when <= self.now:
            return when
        return after + (self.now - after) * self.rng.uniform(0.3, 0.9)

    @staticmethod
    @contextmanager
    def _dated(when):
        """Stamp the messages written inside the block with the moment they describe."""
        newest = Notification.objects.order_by("-pk").values_list("pk", flat=True).first() or 0
        started = timezone.now()
        yield
        # New rows, and a card's message a job just joined, which the merge dated now.
        Notification.objects.filter(Q(pk__gt=newest) | Q(created_at__gte=started)).update(created_at=when)
