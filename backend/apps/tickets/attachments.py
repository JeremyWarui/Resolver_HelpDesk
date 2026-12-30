"""
Ticket attachments: checking and shrinking an upload, storing it, and the signed link that serves it.

`<img>` and `<a>` carry no JWT, so the link is the permission: it names one
file and expires after ATTACHMENT_LINK_MAX_AGE.
"""

import io

from django.conf import settings
from django.core import signing
from django.core.exceptions import ValidationError
from django.core.files.base import ContentFile
from django.http import Http404, HttpResponse
from django.urls import reverse
from django.utils.http import content_disposition_header
from django.views.decorators.http import require_GET

from apps.tickets.models import TicketAttachment

# Measured on what arrives, not on what is stored: the stored size would pass
# or fail a file by how well it happened to compress.
MAX_FILE_SIZE = 10 * 1024 * 1024
MAX_ATTACHMENTS_PER_TICKET = 5
IMAGE_MAX_DIMENSION = 1920
IMAGE_QUALITY = 75

IMAGE_MIME_TYPES = {"image/jpeg", "image/png"}

# Every type a ticket accepts, and the extension it is stored under.
MIME_TO_EXT = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "application/pdf": ".pdf",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
}

SALT = "tickets.attachment-file"


def process_upload(file_obj, content_type: str) -> tuple[bytes, str]:
    """Validate and compress an uploaded file.

    Returns (processed_bytes, final_content_type).
    Raises ValidationError for oversized or disallowed files.
    """
    raw = file_obj.read()

    if len(raw) > MAX_FILE_SIZE:
        mb = len(raw) / 1024 / 1024
        raise ValidationError(f"File exceeds the 10 MB limit ({mb:.1f} MB uploaded).")

    # Browsers append parameters ("image/jpeg; charset=...").
    base_type = content_type.split(";")[0].strip().lower()

    if base_type not in MIME_TO_EXT:
        raise ValidationError(f"File type '{base_type}' is not permitted.")

    if base_type in IMAGE_MIME_TYPES:
        return _compress_image(raw, base_type)

    return raw, base_type


def _compress_image(raw: bytes, content_type: str) -> tuple[bytes, str]:
    """Resize and recompress an image, keeping its format.

    Returns (bytes, final_content_type).
    """
    from PIL import Image, ImageOps  # deferred: only image uploads need PIL

    img = Image.open(io.BytesIO(raw))

    # Re-encoding discards EXIF, so bake the rotation into the pixels first.
    img = ImageOps.exif_transpose(img)

    w, h = img.size
    if max(w, h) > IMAGE_MAX_DIMENSION:
        ratio = IMAGE_MAX_DIMENSION / max(w, h)
        img = img.resize((int(w * ratio), int(h * ratio)), Image.LANCZOS)

    out = io.BytesIO()
    if content_type == "image/png":
        img.save(out, format="PNG", optimize=True)
        return out.getvalue(), "image/png"

    # JPEG has no alpha channel, so flatten before encoding.
    img.convert("RGB").save(out, format="JPEG", quality=IMAGE_QUALITY, optimize=True)
    return out.getvalue(), "image/jpeg"


def store_uploads(ticket, files, stage) -> list:
    """Store the files on the ticket, all or none, and return the new attachments.

    The caller holds the ticket's row lock, so two uploads cannot both take the last slot.
    Raises ValidationError when they do not fit or one is refused.
    """
    slots_left = MAX_ATTACHMENTS_PER_TICKET - ticket.attachments.count()
    if slots_left <= 0:
        raise ValidationError(f"Maximum {MAX_ATTACHMENTS_PER_TICKET} attachments per ticket.")
    if len(files) > slots_left:
        raise ValidationError(f"Only {slots_left} attachment slot(s) remaining.")
    # Every file is checked before any is stored.
    ready = [(f.name, *process_upload(f, f.content_type or "application/octet-stream")) for f in files]

    created = []
    try:
        for name, data, mime in ready:
            attachment = TicketAttachment(ticket=ticket, original_name=name, mime_type=mime, stage=stage)
            # The stored path is random; only this name's extension is kept.
            attachment.file.save(f"upload{MIME_TO_EXT[mime]}", ContentFile(data), save=False)
            created.append(attachment)
            attachment.save()
    except Exception:
        # The rows roll back with the transaction; the files on disk do not.
        for attachment in created:
            attachment.file.delete(save=False)
        raise
    return created


def signed_link(route, pk, salt, request=None) -> str:
    """The address of `route` for this one file, open to whoever holds it until it expires."""
    path = reverse(route, args=[signing.dumps(pk, salt=salt, compress=True)])
    return request.build_absolute_uri(path) if request else path


def signed_pk(token, salt) -> int:
    """The file a link names, or a 404 when the link is not ours or has expired."""
    try:
        return signing.loads(token, salt=salt, max_age=settings.ATTACHMENT_LINK_MAX_AGE)
    except signing.BadSignature:  # includes SignatureExpired
        raise Http404("This link has expired or is not valid.")


def signed_url(attachment, request=None):
    """The link that serves `attachment` to whoever holds it, until it expires."""
    return signed_link("attachment-file", attachment.pk, SALT, request)


@require_GET
def attachment_file(request, token):
    attachment = TicketAttachment.objects.filter(pk=signed_pk(token, SALT)).first()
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
