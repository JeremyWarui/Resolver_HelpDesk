"""Every ticket write runs under the row lock, and lands whole or not at all.

The lock itself only bites on PostgreSQL (the suite runs on SQLite, which has
no FOR UPDATE), so what is pinned here is that each write path asks for it.
"""

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db.models.query import QuerySet
from django.urls import reverse

from apps.tickets.lifecycle import assign_ticket, transition_status
from apps.tickets.models import Ticket, TicketAttachment, TicketComment, TicketLog
from tests import factories

pytestmark = pytest.mark.django_db


@pytest.fixture
def locks(monkeypatch):
    """The `of=` argument of every select_for_update() on a ticket made while it is active."""
    calls = []
    original = QuerySet.select_for_update

    def spy(self, *args, **kwargs):
        if self.model is Ticket:
            calls.append(kwargs.get("of"))
        return original(self, *args, **kwargs)

    monkeypatch.setattr(QuerySet, "select_for_update", spy)
    return calls


@pytest.fixture
def log_write_fails(monkeypatch):
    """Every TicketLog write raises from here on."""

    def broken(*args, **kwargs):
        raise RuntimeError("log write failed")

    monkeypatch.setattr(TicketLog.objects, "create", broken)


@pytest.fixture
def assigned_ticket(nrb_electrical_ticket, nrb_electrician, nrb_hos):
    assign_ticket(nrb_electrical_ticket, nrb_electrician, nrb_hos)
    return nrb_electrical_ticket


def test_a_status_change_locks_the_row(api, assigned_ticket, nrb_electrician, locks):
    api.force_authenticate(nrb_electrician)
    response = api.post(
        reverse("ticket-status", args=[assigned_ticket.pk]),
        {"status": "in_progress"},
        format="json",
    )

    assert response.status_code == 204, response.json()
    assert locks == [("self",)]


def test_an_assignment_locks_the_row(
    api, nrb_hos, nrb_electrician, nrb_electrical_ticket, locks
):
    response = factories.assign(api, nrb_hos, nrb_electrical_ticket, nrb_electrician)

    assert response.json()["jobs"][0]["ok"] is True, response.json()
    assert locks == [("self",)]


def test_a_claim_locks_the_row(api, nrb_electrician, nrb_electrical_ticket, locks):
    api.force_authenticate(nrb_electrician)
    response = api.post(reverse("ticket-claim", args=[nrb_electrical_ticket.pk]))

    assert response.status_code == 204, response.json()
    assert locks == [("self",)]


def test_a_comment_locks_the_row(api, assigned_ticket, nrb_electrician, locks):
    api.force_authenticate(nrb_electrician)
    response = api.post(
        reverse("ticket-comments", args=[assigned_ticket.pk]),
        {"body": "Breaker replaced."},
        format="json",
    )

    assert response.status_code == 201, response.json()
    assert locks == [("self",)]


def test_an_upload_locks_the_row(api, nrb_hos, nrb_electrical_ticket, media, locks):
    api.force_authenticate(nrb_hos)
    response = api.post(
        reverse("ticket-attachments", args=[nrb_electrical_ticket.pk]),
        {"files": factories.an_image()},
        format="multipart",
    )

    assert response.status_code == 201, response.json()
    assert locks == [("self",)]


def test_a_status_change_is_undone_when_its_log_row_fails(
    assigned_ticket, nrb_electrician, log_write_fails
):
    """The ticket and its history move together, or neither moves."""

    with pytest.raises(RuntimeError):
        transition_status(assigned_ticket, "in_progress", nrb_electrician)

    assert Ticket.objects.get(pk=assigned_ticket.pk).status == "assigned"


def test_an_assignment_is_undone_when_its_log_row_fails(
    nrb_electrical_ticket, nrb_electrician, nrb_hos, log_write_fails
):
    with pytest.raises(RuntimeError):
        assign_ticket(nrb_electrical_ticket, nrb_electrician, nrb_hos)

    stored = Ticket.objects.get(pk=nrb_electrical_ticket.pk)
    assert stored.assigned_to_id is None
    assert stored.status == "open"


def test_a_comment_is_undone_when_its_log_row_fails(
    api, assigned_ticket, nrb_electrician, log_write_fails
):
    api.force_authenticate(nrb_electrician)

    with pytest.raises(RuntimeError):
        api.post(
            reverse("ticket-comments", args=[assigned_ticket.pk]),
            {"body": "Breaker replaced."},
            format="json",
        )

    assert not TicketComment.objects.filter(ticket=assigned_ticket).exists()


def test_a_new_ticket_is_undone_when_its_log_row_fails(
    api, requester, nrb, electrical, facility_types, priorities, log_write_fails
):
    from apps.facilities.models import Facility

    block = Facility.objects.create(
        campus=nrb, facility_type=facility_types["office_block"], name="Admin Block"
    )
    item = factories.make_service_item(electrical)

    api.force_authenticate(requester)

    with pytest.raises(RuntimeError):
        factories.raise_job(api, item, {"facility": block.pk, "detail": "Room 204"})

    assert not Ticket.objects.exists()


def test_an_upload_with_one_bad_file_stores_none_of_them(
    api, nrb_hos, nrb_electrical_ticket, media
):
    """A refused file stores none of the batch, so a retry stores each once."""
    bad = SimpleUploadedFile("notes.txt", b"plain text", content_type="text/plain")
    api.force_authenticate(nrb_hos)

    response = api.post(
        reverse("ticket-attachments", args=[nrb_electrical_ticket.pk]),
        {"files": [factories.an_image(), bad]},
        format="multipart",
    )

    assert response.status_code == 400
    assert not TicketAttachment.objects.exists()


def test_a_bad_status_body_on_a_ticket_out_of_scope_is_still_a_403(
    api, msa_hos, nrb_electrical_ticket
):
    """Scope is checked first, as on every ticket route, whatever the body says."""
    api.force_authenticate(msa_hos)
    response = api.post(
        reverse("ticket-status", args=[nrb_electrical_ticket.pk]),
        {"status": "not-a-status"},
        format="json",
    )

    assert response.status_code == 403


def test_an_upload_that_fails_part_way_leaves_no_file_behind(
    api, nrb_hos, nrb_electrical_ticket, media, monkeypatch
):
    calls = {"n": 0}
    original = TicketAttachment.save

    def second_save_fails(self, *args, **kwargs):
        calls["n"] += 1
        if calls["n"] == 2:
            raise RuntimeError("disk full")
        return original(self, *args, **kwargs)

    monkeypatch.setattr(TicketAttachment, "save", second_save_fails)
    api.force_authenticate(nrb_hos)

    with pytest.raises(RuntimeError):
        api.post(
            reverse("ticket-attachments", args=[nrb_electrical_ticket.pk]),
            {"files": [factories.an_image("a.jpg"), factories.an_image("b.jpg")]},
            format="multipart",
        )

    assert not TicketAttachment.objects.exists()
    assert [p for p in media.rglob("*") if p.is_file()] == []
