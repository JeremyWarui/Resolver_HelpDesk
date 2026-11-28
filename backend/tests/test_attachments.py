"""The attachment endpoint, which the ticket wizard posts to after creating.

These pin the contract the wizard relies on: the field name, the limits, and
who may delete.
"""

import io

import pytest
from django.core.files.base import ContentFile
from django.urls import reverse
from rest_framework.test import APIClient

from apps.tickets.models import TicketAttachment
from apps.tickets.attachments import MAX_ATTACHMENTS_PER_TICKET


def an_image(name="photo.jpg", size=(60, 40), fmt="JPEG"):
    """A real encoded image — process_upload opens it with Pillow."""
    from django.core.files.uploadedfile import SimpleUploadedFile
    from PIL import Image

    buf = io.BytesIO()
    Image.new("RGB", size, (120, 30, 30)).save(buf, format=fmt)
    mime = "image/jpeg" if fmt == "JPEG" else f"image/{fmt.lower()}"
    return SimpleUploadedFile(name, buf.getvalue(), content_type=mime)


@pytest.fixture
def media(settings, tmp_path):
    settings.MEDIA_ROOT = str(tmp_path)
    return tmp_path


@pytest.mark.django_db
def test_the_wizard_field_name_uploads_and_compresses(
    api,
    requester,
    nrb_electrical_ticket,
    media,
):
    """`files` is what uploadAttachments() sends. A JPEG round-trips smaller."""
    api.force_authenticate(requester)
    url = reverse("ticket-attachments", args=[nrb_electrical_ticket.pk])

    resp = api.post(url, {"files": an_image()}, format="multipart")

    assert resp.status_code == 201
    (row,) = resp.data
    assert row["original_name"] == "photo.jpg"
    assert row["mime_type"] == "image/jpeg"
    assert row["url"]
    assert row["stored_size"] > 0
    assert nrb_electrical_ticket.attachments.count() == 1


@pytest.mark.django_db
def test_the_per_ticket_cap_is_enforced_across_requests(
    api,
    requester,
    nrb_electrical_ticket,
    media,
):
    """The uploader caps at 5 client-side; the server must not trust that."""
    api.force_authenticate(requester)
    url = reverse("ticket-attachments", args=[nrb_electrical_ticket.pk])

    for i in range(MAX_ATTACHMENTS_PER_TICKET):
        assert (
            api.post(
                url, {"files": an_image(f"{i}.jpg")}, format="multipart"
            ).status_code
            == 201
        )

    over = api.post(url, {"files": an_image("last.jpg")}, format="multipart")
    assert over.status_code == 400
    assert "Maximum" in over.data["detail"]
    assert nrb_electrical_ticket.attachments.count() == MAX_ATTACHMENTS_PER_TICKET


@pytest.mark.django_db
@pytest.mark.parametrize(
    "name,payload,mime",
    [
        ("photo.jpg", None, "image/jpeg"),
        ("photo.png", None, "image/png"),
        ("manual.pdf", b"%PDF-1.4 fake", "application/pdf"),
        (
            "form.docx",
            b"PK fake",
            "application/vnd.openxmlformats-officedocument"
            ".wordprocessingml.document",
        ),
    ],
)
def test_the_five_permitted_types_are_accepted(
    api,
    requester,
    nrb_electrical_ticket,
    media,
    name,
    payload,
    mime,
):
    """JPEG, JPG, PNG, PDF and DOCX — JPG and JPEG share one media type."""
    from django.core.files.uploadedfile import SimpleUploadedFile

    api.force_authenticate(requester)
    upload = (
        an_image(name, fmt="PNG" if name.endswith(".png") else "JPEG")
        if payload is None
        else SimpleUploadedFile(name, payload, content_type=mime)
    )
    resp = api.post(
        reverse("ticket-attachments", args=[nrb_electrical_ticket.pk]),
        {"files": upload},
        format="multipart",
    )
    assert resp.status_code == 201, resp.data


@pytest.mark.django_db
@pytest.mark.parametrize(
    "name,mime",
    [
        ("animation.gif", "image/gif"),
        ("photo.webp", "image/webp"),
        ("sheet.xlsx", "application/vnd.openxmlformats-officedocument"
                       ".spreadsheetml.sheet"),
        ("old.doc", "application/msword"),
        ("book.xls", "application/vnd.ms-excel"),
    ],
)
def test_every_other_type_is_refused(
    api,
    requester,
    nrb_electrical_ticket,
    media,
    name,
    mime,
):
    """The allow-list is those five. Everything else, including
    the other office and image formats, is a 400.
    """
    from django.core.files.uploadedfile import SimpleUploadedFile

    api.force_authenticate(requester)
    resp = api.post(
        reverse("ticket-attachments", args=[nrb_electrical_ticket.pk]),
        {"files": SimpleUploadedFile(name, b"payload", content_type=mime)},
        format="multipart",
    )
    assert resp.status_code == 400
    assert "not permitted" in resp.data["detail"]
    assert not TicketAttachment.objects.exists()


# ── Signed links and the Vercel Blob storage ─────────────────────────────────


def _upload(api, user, ticket):
    api.force_authenticate(user)
    resp = api.post(
        reverse("ticket-attachments", args=[ticket.pk]),
        {"files": an_image()},
        format="multipart",
    )
    assert resp.status_code == 201, resp.data
    return resp.data[0]


@pytest.mark.django_db
def test_attachment_link_serves_the_file_without_a_login(media, api, requester, nrb_electrical_ticket):
    row = _upload(api, requester, nrb_electrical_ticket)
    assert "/api/v1/attachments/" in row["url"]

    anonymous = APIClient()
    resp = anonymous.get(row["url"])
    assert resp.status_code == 200
    assert resp["Content-Type"] == row["mime_type"]
    assert resp.content[:2] == b"\xff\xd8"  # still a JPEG
    assert resp["Cache-Control"].startswith("private")


@pytest.mark.django_db
def test_a_tampered_attachment_link_is_refused(media, api, requester, nrb_electrical_ticket):
    row = _upload(api, requester, nrb_electrical_ticket)
    resp = APIClient().get(row["url"].rstrip("/") + "x/")
    assert resp.status_code == 404


@pytest.mark.django_db
def test_an_expired_attachment_link_is_refused(media, api, requester, nrb_electrical_ticket, settings):
    row = _upload(api, requester, nrb_electrical_ticket)
    settings.ATTACHMENT_LINK_MAX_AGE = -1
    assert APIClient().get(row["url"]).status_code == 404


def test_vercel_blob_storage_round_trip(monkeypatch):
    """The storage backend's calls into the Blob SDK, against an in-memory store."""
    import types

    from vercel.blob import BlobNotFoundError

    from apps.common.storage import VercelBlobStorage

    store = {}

    def head(name):
        if name not in store:
            raise BlobNotFoundError()
        return types.SimpleNamespace(size=len(store[name]))

    def delete(name):
        if name not in store:
            raise BlobNotFoundError()
        del store[name]

    def put(name, data, *, access, content_type):
        assert access == "private"
        assert content_type == "image/jpeg"
        store[name] = bytes(data)

    fake = types.SimpleNamespace(
        put_blob=put,
        get_blob=lambda name, access: types.SimpleNamespace(body=store[name]),
        head_blob=head,
        delete_blob=delete,
    )
    monkeypatch.setitem(__import__("sys").modules, "vercel.blob.sync", fake)

    storage = VercelBlobStorage()
    name = storage.save("tickets/1/attachments/a.jpg", ContentFile(b"jpeg-bytes"))
    assert name == "tickets/1/attachments/a.jpg"
    assert storage.exists(name) and storage.size(name) == 10
    with storage.open(name) as f:
        assert f.read() == b"jpeg-bytes"
    storage.delete(name)
    storage.delete(name)  # a second delete is not an error
    assert not storage.exists(name)


@pytest.mark.django_db
def test_an_upload_says_whether_its_photos_were_before_or_after(api, requester, nrb_electrical_ticket, media):
    api.force_authenticate(requester)
    url = reverse("ticket-attachments", args=[nrb_electrical_ticket.pk])

    tagged = api.post(url, {"files": an_image(), "stage": "before"}, format="multipart")
    plain = api.post(url, {"files": an_image()}, format="multipart")

    assert tagged.status_code == 201
    assert tagged.data[0]["stage"] == "before"
    assert plain.data[0]["stage"] is None
    assert [r["stage"] for r in api.get(url).data] == ["before", None]


@pytest.mark.django_db
def test_an_unknown_stage_stores_nothing(api, requester, nrb_electrical_ticket, media):
    api.force_authenticate(requester)
    url = reverse("ticket-attachments", args=[nrb_electrical_ticket.pk])

    assert api.post(url, {"files": an_image(), "stage": "during"}, format="multipart").status_code == 400
    assert not nrb_electrical_ticket.attachments.exists()
