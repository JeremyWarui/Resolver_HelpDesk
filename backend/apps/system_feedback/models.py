"""What people say about the system itself, as opposed to a rating of a fix."""

from django.conf import settings
from django.db import models


class SystemFeedback(models.Model):
    CATEGORIES = [
        ("idea", "Idea"),
        ("problem", "Problem"),
        ("praise", "Praise"),
        ("question", "Question"),
    ]
    # New until the admin answers it, or closes it without a reply.
    STATUSES = [
        ("new", "New"),
        ("answered", "Answered"),
        ("closed", "Closed"),
    ]
    DEVICES = [("phone", "Phone"), ("computer", "Computer")]
    MESSAGE_MAX = 2000

    # Kept when the account is deleted: what they said still stands.
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        on_delete=models.SET_NULL,
        related_name="+",
    )
    # The role when it was sent, which a later role change must not rewrite.
    author_role = models.CharField(max_length=16)
    category = models.CharField(max_length=16, choices=CATEGORIES)
    message = models.TextField(max_length=MESSAGE_MAX)
    page = models.CharField(max_length=200, blank=True)
    device = models.CharField(max_length=8, choices=DEVICES, blank=True)
    screenshot = models.FileField(upload_to="system-feedback/%Y/%m/", blank=True)
    screenshot_type = models.CharField(max_length=32, blank=True)
    status = models.CharField(max_length=8, choices=STATUSES, default="new")
    reply = models.TextField(max_length=MESSAGE_MAX, blank=True)
    replied_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="+",
    )
    replied_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["status"])]

    def __str__(self):
        return f"SystemFeedback({self.category}, {self.status})"
