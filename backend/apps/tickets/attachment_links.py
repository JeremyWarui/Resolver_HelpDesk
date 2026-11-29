"""Signed, expiring links to ticket attachments.

A browser loads an attachment through `<img src>` or `<a href>`, which carry no
JWT, so the file itself cannot sit behind the API's authentication. Instead the
attachment serializer, which only runs for someone allowed to see the ticket,
hands out a link signed with SECRET_KEY that names one attachment and stops
working after ATTACHMENT_LINK_MAX_AGE seconds. Holding the link is the
permission; it cannot be widened to another file or kept forever.

This works the same whatever stores the bytes (disk locally, a private Vercel
Blob store in the cloud), so no storage needs public URLs.
"""

from django.conf import settings
from django.core import signing
from django.http import Http404, HttpResponse
from django.urls import reverse
from django.utils.http import content_disposition_header
from django.views.decorators.http import require_GET

from apps.tickets.models import TicketAttachment

SALT = "tickets.attachment-file"


def signed_url(attachment, request=None):
    """The link that serves `attachment` to whoever holds it, until it expires."""
    token = signing.dumps(attachment.pk, salt=SALT, compress=True)
    path = reverse("attachment-file", args=[token])
    return request.build_absolute_uri(path) if request else path


@require_GET
def attachment_file(request, token):
    try:
        pk = signing.loads(token, salt=SALT, max_age=settings.ATTACHMENT_LINK_MAX_AGE)
    except signing.BadSignature:  # includes SignatureExpired
        raise Http404("This link has expired or is not valid.")

    attachment = TicketAttachment.objects.filter(pk=pk).first()
    if attachment is None:
        raise Http404("This attachment no longer exists.")

    return serve_stored(attachment.file, attachment.mime_type, attachment.original_name)


def serve_stored(file, content_type, filename):
    """A stored file's bytes for whoever holds its signed link: shown inline, cached only by their browser."""
    try:
        with file.open("rb") as f:
            data = f.read()
    except (FileNotFoundError, ValueError):
        raise Http404("This file is missing.")

    response = HttpResponse(data, content_type=content_type)
    response["Content-Disposition"] = content_disposition_header(as_attachment=False, filename=filename)
    # The browser may reuse it while the link is valid; shared caches may not.
    response["Cache-Control"] = f"private, max-age={settings.ATTACHMENT_LINK_MAX_AGE}"
    response["X-Content-Type-Options"] = "nosniff"
    return response
