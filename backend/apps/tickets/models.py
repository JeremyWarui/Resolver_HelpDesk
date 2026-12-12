"""
What a ticket is, as rows, and the ticket vocabulary: statuses, escalation
levels and hold reasons, each defined once here.

The Ticket row carries intrinsic current state only — what happened to it is a
TicketLog row. No status is ever changed here; that is `tickets.lifecycle`'s.
A ticket's location and its rating are columns on it: each is exactly one per
ticket.
"""

import os
import uuid
from datetime import timedelta

from django.conf import settings
from django.db import models, transaction
from django.utils import timezone

STATUSES = (
    ("open", "Open"),
    ("assigned", "Assigned"),
    ("in_progress", "In progress"),
    ("pending", "Pending"),
    ("resolved", "Resolved"),
    ("closed", "Closed"),
    ("cancelled", "Cancelled"),
)

# Everything not finished. `pending` is in here: it is still open work.
ACTIVE_STATUSES = ("open", "assigned", "in_progress", "pending")

# Active *and* the SLA clock is moving. "Is this late?" uses this, not the above.
RUNNING_STATUSES = ("open", "assigned", "in_progress")

TERMINAL_STATUSES = ("resolved", "closed")

# Withdrawn by its requester before anyone was assigned: never worked, rated,
# reopened or reported on.
CANCELLED = "cancelled"

# When the requester may read the comments on their ticket: while it is held,
# so they can see why, and once it is resolved, so they can see what was done.
REQUESTER_COMMENT_STATUSES = ("pending", "resolved")

ALL_STATUSES = ACTIVE_STATUSES + TERMINAL_STATUSES

# Escalation is structural: technician to HOS to HOD, in that order.
LEVELS = (
    ("technician", "Technician"),
    ("hos", "HOS"),
    ("hod", "HOD"),
)

LEVEL_ORDER = {level: i for i, (level, _) in enumerate(LEVELS)}

ESCALATED_LEVELS = ("hos", "hod")

PENDING_REASONS = (
    ("material_not_in_store", "Material not in store"),
    ("awaiting_material_requested", "Awaiting material — request placed"),
    ("requester_unavailable", "Requestor was not available"),
    ("location_inaccessible", "Location/Room was not accessible"),
    ("additional_labour_required", "Additional labour required"),
    ("technical_assistance_required", "Technical assistance required"),
)

PENDING_REASON_CODES = tuple(code for code, _ in PENDING_REASONS)

PENDING_REASON_LABELS = dict(PENDING_REASONS)


class JobCard(models.Model):
    """One sheet from one requester listing several jobs, each its own Ticket.

    The card carries who raised it, where, and how to reach them. Everything
    that moves (status, assignee, clock, rating) stays on its tickets, so a
    card has no state of its own: its progress is read off its jobs.
    """

    # Null only between the insert and the update that follows it.
    card_no = models.CharField(max_length=24, unique=True, null=True, blank=True)
    raised_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="raised_job_cards",
    )
    requester_campus = models.ForeignKey(
        "org.Campus",
        on_delete=models.PROTECT,
        related_name="+",
    )
    contact_phone = models.CharField(max_length=32, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        app_label = "tickets"
        ordering = ["-created_at", "-id"]

    def save(self, *args, **kwargs):
        """Allocate the card number on the first save."""
        if self.card_no:
            return super().save(*args, **kwargs)
        with transaction.atomic():
            super().save(*args, **kwargs)
            self.card_no = f"JC-{self.requester_campus.code.upper()}-{self.pk:05d}"
            super().save(update_fields=["card_no"])

    def __str__(self):
        return self.card_no or "JobCard (unsaved)"


class Ticket(models.Model):
    """A service request: one job, at one place, for one trade.

    No history and no derived figures on this row. Every change of state goes
    through `tickets.lifecycle`, never a direct write from a view. A ticket is
    numbered `<card_no>/<n>` on its job card before it is saved.
    """

    ticket_no = models.CharField(max_length=24, unique=True)
    # The sheet this job was raised on.
    job_card = models.ForeignKey(
        JobCard,
        on_delete=models.PROTECT,
        related_name="jobs",
    )
    raised_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="raised_tickets",
    )
    requester_campus = models.ForeignKey(
        "org.Campus",
        on_delete=models.PROTECT,
        related_name="+",
    )
    service_item = models.ForeignKey(
        "org.ServiceItem",
        on_delete=models.PROTECT,
        related_name="tickets",
    )
    # Copied from service_item.trade: technician scope matches on the (campus, trade) pair.
    trade = models.ForeignKey(
        "org.Trade",
        on_delete=models.PROTECT,
        related_name="tickets",
    )
    priority = models.ForeignKey(
        "org.Priority",
        on_delete=models.PROTECT,
        related_name="tickets",
    )
    assigned_to = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="assigned_tickets",
    )

    # Where the job is: a registered facility at the requester's campus, and
    # the room, floor or spot inside it in the requester's own words.
    facility = models.ForeignKey(
        "org.Facility",
        on_delete=models.PROTECT,
        related_name="tickets",
    )
    location_detail = models.CharField(max_length=200, blank=True)

    description = models.TextField(blank=True)
    contact_phone = models.CharField(
        max_length=32,
        blank=True,
    )
    status = models.CharField(max_length=16, choices=STATUSES, default="open")
    current_level = models.CharField(
        max_length=12, choices=LEVELS, default="technician"
    )
    # When the SLA clock last started: at raising, and again on reopen.
    # Escalation and a priority change both measure from here.
    clock_started_at = models.DateTimeField(default=timezone.now)
    response_due_at = models.DateTimeField()
    resolution_due_at = models.DateTimeField()
    paused_at = models.DateTimeField(null=True, blank=True)
    accumulated_pause = models.DurationField(default=timedelta)
    pending_reason = models.CharField(
        max_length=32,
        choices=PENDING_REASONS,
        blank=True,
        default="",
        help_text="Set while status is 'pending'; cleared when work resumes.",
    )

    # The requester's verdict on the finished job. `rated_at` marks it rated; a reopen clears all three.
    rating = models.PositiveSmallIntegerField(null=True, blank=True)
    rating_comment = models.TextField(blank=True)
    rated_at = models.DateTimeField(null=True, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    resolved_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        app_label = "tickets"
        ordering = ["-updated_at"]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(rating__isnull=True)
                | models.Q(rating__gte=1, rating__lte=5),
                name="ticket_rating_between_1_and_5",
            ),
            # A job on hold always says why, with one of the six reasons; any other job has none.
            models.CheckConstraint(
                condition=models.Q(status="pending", pending_reason__in=PENDING_REASON_CODES)
                | (~models.Q(status="pending") & models.Q(pending_reason="")),
                name="ticket_held_with_a_reason",
            ),
        ]
        indexes = [
            # The supervisor list, and the campus filter under it.
            models.Index(
                fields=["requester_campus", "status", "-updated_at"],
                name="ticket_campus_status_idx",
            ),
            # A technician's own queue.
            models.Index(
                fields=["assigned_to", "status"],
                name="ticket_assignment_idx",
            ),
            # ?mine=1, and the requester's dashboard.
            models.Index(
                fields=["raised_by", "-updated_at"],
                name="ticket_raised_by_idx",
            ),
            # The technician scope pair, correlated against TechnicianTrade.
            models.Index(
                fields=["requester_campus", "trade"],
                name="ticket_campus_trade_idx",
            ),
            # q_overdue.
            models.Index(
                fields=["status", "resolution_due_at"],
                name="ticket_resolution_due_idx",
            ),
        ]

    def __str__(self):
        return f"{self.ticket_no} ({self.status})"


class TicketLog(models.Model):
    """The ticket's history. Rows are only added; the seed back-dates them. Comments are their own record.

    Who acted, what changed and why; for an escalation, who it climbed to (`level_user`).
    """

    EVENT_TYPES = [
        ("created", "Created"),
        ("assigned", "Assigned"),
        ("reassigned", "Reassigned"),
        ("status_changed", "Status Changed"),
        ("escalated", "Escalated"),
        ("priority_changed", "Priority Changed"),
        ("resolved", "Resolved"),
        ("closed", "Closed"),
        ("reopened", "Reopened"),
        ("rated", "Rated"),
        ("cancelled", "Cancelled"),
        ("unassigned", "Assignment undone"),
    ]

    ticket = models.ForeignKey(
        Ticket,
        on_delete=models.CASCADE,
        related_name="logs",
    )
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="ticket_log_actions",
    )
    event_type = models.CharField(max_length=20, choices=EVENT_TYPES)
    from_value = models.CharField(max_length=100, blank=True)
    to_value = models.CharField(max_length=100, blank=True)
    reason = models.TextField(blank=True)
    # The hold's reason code, on the row that puts a ticket on hold; blank on every other.
    hold_reason = models.CharField(max_length=32, choices=PENDING_REASONS, blank=True, default="")
    level_user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="+",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        app_label = "tickets"
        ordering = ["-created_at"]
        indexes = [
            models.Index(
                fields=["ticket", "-created_at"],
                name="ticketlog_ticket_created_idx",
            )
        ]

    def save(self, *args, **kwargs):
        """Allow the insert, refuse the update."""
        if self.pk:
            raise ValueError("TicketLog records are immutable.")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        """Never. A deleted audit row is indistinguishable from one that never happened."""
        raise ValueError("TicketLog records cannot be deleted.")

    def __str__(self):
        return f"{self.event_type} on {self.ticket_id} at {self.created_at}"


class EscalationRun(models.Model):
    """One pass of the escalation check: when it ran, who started it, what moved.

    `scheduled` marks a run the server's task started, the only kind that says
    the schedule is alive; `started_by` names the admin behind a Run now, and
    neither is set for a run typed at the command line. A run that raised
    keeps its error and no `finished_at`.
    """

    started_at = models.DateTimeField(default=timezone.now)
    scheduled = models.BooleanField(default=False)
    finished_at = models.DateTimeField(null=True, blank=True)
    started_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="+",
    )
    to_hos = models.PositiveIntegerField(default=0)
    to_hod = models.PositiveIntegerField(default=0)
    error = models.TextField(blank=True)

    class Meta:
        app_label = "tickets"
        ordering = ["-started_at", "-id"]


class BulkAssignment(models.Model):
    """One bulk assign, kept while it can be undone: who did it, and each job as it was before.

    `before` is a list of {ticket, assigned_to, status, priority,
    response_due_at, resolution_due_at}, one per job the action changed. The
    token is the undo's key and the batch of the messages it held back.
    """

    token = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="+",
    )
    assignee = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="+",
    )
    before = models.JSONField(default=list)
    undo_until = models.DateTimeField()
    undone_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        app_label = "tickets"


class TicketComment(models.Model):
    """The staff working log on a ticket. Who may read and post is decided in `TicketCommentListCreateView`."""

    ticket = models.ForeignKey(
        Ticket,
        on_delete=models.CASCADE,
        related_name="comments",
    )
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="ticket_comments",
    )
    body = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        app_label = "tickets"
        ordering = ["-created_at"]

    def __str__(self):
        return f"Comment by {self.author_id} on {self.ticket_id}"


def _attachment_upload_to(instance, filename):
    """Return the storage path: a random name under the ticket's own folder."""
    # A user-supplied name is a path-traversal surface; `original_name` keeps it.
    ext = os.path.splitext(filename)[1].lower()
    return f"tickets/{instance.ticket_id}/attachments/{uuid.uuid4().hex}{ext}"


class TicketAttachment(models.Model):
    """A file attached to a ticket, stored after `tickets.attachments` has shrunk it.

    A photo may say whether it was taken before the work or after it.
    """

    STAGES = [("before", "Before"), ("after", "After")]

    ticket = models.ForeignKey(
        Ticket,
        on_delete=models.CASCADE,
        related_name="attachments",
    )
    file = models.FileField(upload_to=_attachment_upload_to)
    original_name = models.CharField(max_length=255)
    mime_type = models.CharField(max_length=128)
    stage = models.CharField(max_length=6, choices=STAGES, null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        app_label = "tickets"
        ordering = ["created_at"]

    def __str__(self):
        return f"Attachment '{self.original_name}' on ticket {self.ticket_id}"
