"""Signed, expiring links to the screenshot sent with system feedback.

The same arrangement as a ticket's attachments (`tickets/attachment_links.py`):
only the admin's list hands out a link, and holding it is the permission.
"""

from django.conf import settings
from django.core import signing
from django.http import Http404
from django.urls import reverse
from django.views.decorators.http import require_GET

from apps.system_feedback.models import SystemFeedback
from apps.tickets.attachment_links import serve_stored

SALT = "system-feedback.screenshot"


def signed_url(feedback, request=None):
    """The link that shows `feedback`'s screenshot to whoever holds it, until it expires."""
    token = signing.dumps(feedback.pk, salt=SALT, compress=True)
    path = reverse("system-feedback-screenshot", args=[token])
    return request.build_absolute_uri(path) if request else path


@require_GET
def screenshot_file(request, token):
    try:
        pk = signing.loads(token, salt=SALT, max_age=settings.ATTACHMENT_LINK_MAX_AGE)
    except signing.BadSignature:
        raise Http404("This link has expired or is not valid.")
    feedback = SystemFeedback.objects.filter(pk=pk).exclude(screenshot="").first()
    if feedback is None:
        raise Http404("This screenshot no longer exists.")
    return serve_stored(feedback.screenshot, feedback.screenshot_type, f"screenshot-{feedback.pk}")
