"""Ticket attachments in a private Vercel Blob store.

Vercel's functions keep no files between requests, so on Vercel uploads go to
Blob instead of MEDIA_ROOT. The store is private: nothing in it has a public
URL. Files reach a browser only through `attachment-file`, whose links are
signed and expire (see apps.tickets.attachment_links).

settings.py switches to this backend when BLOB_READ_WRITE_TOKEN (or
BLOB_STORE_ID with Vercel's OIDC token) is set; otherwise files stay on disk,
as they do locally and on a server.
"""

import mimetypes

from django.core.files.base import ContentFile
from django.core.files.storage import Storage
from django.utils.deconstruct import deconstructible


@deconstructible
class VercelBlobStorage(Storage):
    """Django storage over a private Vercel Blob store, keyed by Django's own name."""

    access = "private"

    def _save(self, name, content):
        from vercel.blob.sync import put_blob

        content.seek(0)
        data = content.read()
        put_blob(
            name,
            data,
            access=self.access,
            content_type=mimetypes.guess_type(name)[0] or "application/octet-stream",
        )
        return name

    def _open(self, name, mode="rb"):
        from vercel.blob.sync import get_blob

        file = ContentFile(get_blob(name, access=self.access).body)
        file.name = name
        return file

    def delete(self, name):
        from vercel.blob import BlobNotFoundError
        from vercel.blob.sync import delete_blob

        try:
            delete_blob(name)
        except BlobNotFoundError:
            pass

    def exists(self, name):
        from vercel.blob import BlobNotFoundError
        from vercel.blob.sync import head_blob

        try:
            head_blob(name)
        except BlobNotFoundError:
            return False
        return True

    def size(self, name):
        from vercel.blob.sync import head_blob

        return head_blob(name).size

    def url(self, name):
        # A private blob has no address of its own; links are signed per viewer.
        raise NotImplementedError("Private blobs are served through the attachment-file view.")


class VercelRequestHeadersMiddleware:
    """Hand the request's headers to the Vercel SDK, which reads its OIDC token from them.

    Only needed when the store is reached with BLOB_STORE_ID and OIDC rather
    than BLOB_READ_WRITE_TOKEN; harmless otherwise.
    """

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        from vercel.headers import set_headers

        set_headers(request.headers)
        try:
            return self.get_response(request)
        finally:
            set_headers(None)
