"""One row per thing a user should be told about."""

from django.conf import settings
from django.db import models


class Notification(models.Model):
    EVENT_TYPES = [
        ("ticket_created", "Ticket Created"),
        ("ticket_assigned", "Ticket Assigned"),
        ("ticket_status_changed", "Ticket Status Changed"),
        ("ticket_escalated", "Ticket Escalated"),
        ("ticket_resolved", "Ticket Resolved"),
        ("comment_added", "Comment Added"),
        ("feedback_replied", "Feedback Replied"),
    ]

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="notifications",
    )
    event_type = models.CharField(max_length=32, choices=EVENT_TYPES)
    title = models.CharField(max_length=128)
    body = models.CharField(max_length=256)
    ticket = models.ForeignKey(
        "tickets.Ticket",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="+",
    )
    # Who did the thing this is about, and what they wrote, when they wrote
    # something: a handover, a progress note, a hold, a resolution, a comment.
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="+",
    )
    note = models.TextField(blank=True)
    # Where a status change moved the job: it picks the message's icon.
    to_status = models.CharField(max_length=16, blank=True)
    # The card the jobs are on, and a line per job the message covers: one
    # message per card per update gathers its jobs here.
    job_card = models.ForeignKey(
        "tickets.JobCard",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="+",
    )
    jobs = models.JSONField(default=list, blank=True)
    # A message from an action that can still be undone stays out of the feed
    # until this passes; undoing the action deletes every row in its batch.
    held_until = models.DateTimeField(null=True, blank=True)
    batch = models.UUIDField(null=True, blank=True, db_index=True)
    # When its email copy was claimed for sending, and whether it is done with:
    # sent, or never to be. A claim left undone past `mailing.CLAIM_FOR` is
    # taken again. A job joining a card's message clears both, so the reader is
    # emailed the card as it stands.
    emailed_at = models.DateTimeField(null=True, blank=True)
    emailed = models.BooleanField(default=False, db_default=False)
    read = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["user", "read"]),
            # The feed: one person's rows, newest first.
            models.Index(fields=["user", "-created_at", "-id"]),
            # What `mailing.send_unsent` looks for.
            models.Index(fields=["emailed", "created_at"]),
        ]

    def __str__(self):
        return f"Notification({self.user_id}, {self.event_type}, read={self.read})"
