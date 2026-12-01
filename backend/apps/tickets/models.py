"""
What a ticket is, as rows.

The Ticket row carries intrinsic current state only — what happened to it is a
TicketLog row. No status is ever changed here; that is `tickets.lifecycle`'s.
A ticket's location and its rating are columns on it: each is exactly one per
ticket.
"""

import os
import uuid
from datetime import timedelta

from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models, transaction
from django.utils import timezone

from apps.tickets.constants import LEVELS, PENDING_REASONS, STATUSES


class JobCard(models.Model):
    """One sheet from one requester listing several jobs, each its own Ticket.

    The card carries who raised it, where, and how to reach them. Everything
    that moves (status, assignee, clock, rating) stays on its tickets, so a
    card has no state of its own: its progress is read off its jobs.
    """

    # Null only between the insert and the update that follows it, as on Ticket.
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
    through `tickets.lifecycle`, never a direct write from a view. A ticket
    raised on a job card is numbered `<card_no>/<n>`; one raised alone keeps
    the `TKT-` number.
    """

    # Null only between the insert and the update that follows it: the number
    # is built from the pk, and an empty string would collide on the unique
    # index the moment two tickets were raised at once.
    ticket_no = models.CharField(max_length=24, unique=True, null=True, blank=True)
    # The sheet this job was raised on, if any. Tickets raised alone have none.
    job_card = models.ForeignKey(
        JobCard,
        null=True,
        blank=True,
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
    # Denormalised from service_item.trade: technician scope matches on the
    # (campus, trade) pair, so a null here empties their queryset.
    trade = models.ForeignKey(
        "org.Trade",
        on_delete=models.PROTECT,
        related_name="tickets",
    )
    priority = models.ForeignKey(
        "sla.Priority",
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
        "facilities.Facility",
        on_delete=models.PROTECT,
        related_name="tickets",
    )
    # Raised on a problem the catalogue marks Urgent, as it was then; its section head is told at once.
    urgent = models.BooleanField(default=False)
    location_detail = models.CharField(max_length=200, blank=True)

    description = models.TextField(blank=True)
    contact_phone = models.CharField(
        max_length=32,
        blank=True,
        help_text="Optional — just in case the technician needs to call.",
    )
    status = models.CharField(max_length=16, choices=STATUSES, default="open")
    current_level = models.CharField(
        max_length=12, choices=LEVELS, default="technician"
    )
    # When the SLA clock last started: at raising, and again on reopen.
    # Escalation and a priority change both measure from here.
    clock_started_at = models.DateTimeField(default=timezone.now)
    response_due_at = models.DateTimeField(null=True, blank=True)
    resolution_due_at = models.DateTimeField(null=True, blank=True)
    paused_at = models.DateTimeField(null=True, blank=True)
    accumulated_pause = models.DurationField(default=timedelta)
    pending_reason = models.CharField(
        max_length=32,
        choices=PENDING_REASONS,
        blank=True,
        default="",
        help_text="Set while status is 'pending'; cleared when work resumes.",
    )
    pending_reason_note = models.TextField(
        blank=True,
        help_text="Optional free text alongside the code.",
    )

    # The requester's verdict on the finished job, submitted once the ticket is
    # settled. `rated_at` is the flag: a rating is never removed or revised.
    rating = models.PositiveSmallIntegerField(
        null=True,
        blank=True,
        validators=[MinValueValidator(1), MaxValueValidator(5)],
    )
    rating_comment = models.TextField(blank=True)
    rated_at = models.DateTimeField(null=True, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    resolved_at = models.DateTimeField(null=True, blank=True)
    closed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        app_label = "tickets"
        ordering = ["-updated_at"]
        constraints = [
            # The validators above only run under full_clean(), which nothing
            # calls here. This is the guard that actually holds.
            models.CheckConstraint(
                condition=models.Q(rating__isnull=True)
                | models.Q(rating__gte=1, rating__lte=5),
                name="ticket_rating_between_1_and_5",
            )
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
            # q_overdue, and the SLA sweep behind it.
            models.Index(
                fields=["status", "resolution_due_at"],
                name="ticket_resolution_due_idx",
            ),
        ]

    def save(self, *args, **kwargs):
        """Allocate the ticket number on the first save."""
        if self.ticket_no:
            return super().save(*args, **kwargs)
        # Two writes: the number contains the pk, which only the insert knows.
        with transaction.atomic():
            super().save(*args, **kwargs)
            self.ticket_no = f"TKT-{self.requester_campus.code.upper()}-{self.pk:05d}"
            super().save(update_fields=["ticket_no"])

    def __str__(self):
        return f"{self.ticket_no} ({self.status})"


class TicketLog(models.Model):
    """The ticket's history. Append-only, and never edited or deleted.

    Everything the Ticket row does not keep lives here: who acted, what
    changed, and why. Snapshots the acting user, and for an escalation the
    person the ticket climbed to.
    """

    EVENT_TYPES = [
        ("created", "Created"),
        ("assigned", "Assigned"),
        ("reassigned", "Reassigned"),
        ("status_changed", "Status Changed"),
        ("escalated", "Escalated"),
        ("priority_changed", "Priority Changed"),
        ("comment_added", "Comment Added"),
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
    created_at = models.DateTimeField(auto_now_add=True)
    undo_until = models.DateTimeField()
    undone_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        app_label = "tickets"


class TicketComment(models.Model):
    """A comment on a ticket: the staff working log, not a conversation.

    There is no visibility flag: every row is staff-facing. The requester never
    posts, and reads the thread only while the ticket is pending or resolved.
    Who may read and post is decided in `tickets.views.TicketCommentListCreateView`.
    """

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
    stored_size = models.PositiveIntegerField()
    stage = models.CharField(max_length=6, choices=STAGES, null=True, blank=True)
    uploaded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="ticket_attachments",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        app_label = "tickets"
        ordering = ["created_at"]

    def __str__(self):
        return f"Attachment '{self.original_name}' on ticket {self.ticket_id}"
