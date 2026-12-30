"""Signed, expiring links to the screenshot sent with system feedback.

Only the admin's list hands out a link, and holding it is the permission.
"""

from django.http import Http404
from django.views.decorators.http import require_GET

from apps.notifications.models import SystemFeedback
from apps.tickets.attachments import serve_stored, signed_link, signed_pk

SALT = "system-feedback.screenshot"


def signed_url(feedback, request=None):
    """The link that shows `feedback`'s screenshot to whoever holds it, until it expires."""
    return signed_link("system-feedback-screenshot", feedback.pk, SALT, request)


@require_GET
def screenshot_file(request, token):
    feedback = SystemFeedback.objects.filter(pk=signed_pk(token, SALT)).exclude(screenshot="").first()
    if feedback is None:
        raise Http404("This screenshot no longer exists.")
    return serve_stored(feedback.screenshot, feedback.screenshot_type, f"screenshot-{feedback.pk}")
