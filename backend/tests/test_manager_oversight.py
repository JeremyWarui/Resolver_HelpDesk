"""The manager reads the whole organisation and acts on no ticket.

The ticket list, any one job on it, the figures and the ratings cover every
campus. Acting on a ticket is refused, except one the manager raised themselves.
"""

import pytest
from django.urls import reverse

from tests import factories

pytestmark = pytest.mark.django_db


def test_a_manager_reads_the_reporting_for_every_campus(
    api,
    manager,
    nrb_electrical_ticket,
    msa_electrical_ticket,
):
    api.force_authenticate(manager)
    body = api.get(reverse("analytics:analytics"))

    assert body.status_code == 200
    assert body.data["totals"]["open_backlog"] == 2


@pytest.mark.parametrize("dimension", ["trade", "facility", "technician"])
def test_a_manager_may_break_the_figures_down_by(
    api,
    manager,
    nrb_electrical_ticket,
    msa_electrical_ticket,
    nrb_electrician,
    msa_electrician,
    dimension,
):
    for ticket, tech in (
        (nrb_electrical_ticket, nrb_electrician),
        (msa_electrical_ticket, msa_electrician),
    ):
        ticket.assigned_to = tech
        ticket.status = "assigned"
        ticket.save(update_fields=["assigned_to", "status"])

    api.force_authenticate(manager)
    body = api.get(reverse("analytics:analytics"), {"group_by": dimension}).data

    assert body["breakdown"]
    assert sum(row["total"] for row in body["breakdown"]) == 2


def test_a_manager_breakdown_carries_response_and_resolution_times(
    api, manager, nrb_electrical_ticket, msa_electrical_ticket
):
    api.force_authenticate(manager)
    rows = api.get(reverse("analytics:analytics"), {"group_by": "facility"}).data[
        "breakdown"
    ]

    assert len(rows) == 2
    for row in rows:
        assert "response_seconds_avg" in row
        assert "resolution_seconds_avg" in row
        assert "resolution_sla_pct" in row


def test_a_manager_lists_every_campuses_tickets(
    api, manager, nrb_electrical_ticket, msa_electrical_ticket
):
    api.force_authenticate(manager)
    rows = api.get(reverse("ticket-list")).json()["results"]
    assert {r["id"] for r in rows} == {nrb_electrical_ticket.pk, msa_electrical_ticket.pk}


def test_a_manager_reads_any_job_its_trail_comments_and_photos(
    api, manager, nrb_electrical_ticket, msa_electrical_ticket
):
    api.force_authenticate(manager)
    for ticket in (nrb_electrical_ticket, msa_electrical_ticket):
        for name in ("ticket-detail", "ticket-logs", "ticket-comments", "ticket-attachments"):
            assert api.get(reverse(name, args=[ticket.pk])).status_code == 200, name
    detail = api.get(reverse("ticket-detail", args=[nrb_electrical_ticket.pk])).json()
    assert detail["viewer_is_requester"] is False


def test_a_manager_cannot_comment_on_or_escalate_a_job_they_read(
    api, manager, nrb_electrical_ticket, nrb_electrician
):
    nrb_electrical_ticket.assigned_to = nrb_electrician
    nrb_electrical_ticket.status = "in_progress"
    nrb_electrical_ticket.save(update_fields=["assigned_to", "status"])
    api.force_authenticate(manager)
    pk = nrb_electrical_ticket.pk

    commented = api.post(reverse("ticket-comments", args=[pk]), {"body": "Any news?"}, format="json")
    escalated = api.post(reverse("ticket-escalate", args=[pk]), {"note": "Taking too long."}, format="json")

    assert (commented.status_code, escalated.status_code) == (403, 403)
    nrb_electrical_ticket.refresh_from_db()
    assert nrb_electrical_ticket.comments.count() == 0
    assert nrb_electrical_ticket.current_level == "technician"


def test_a_manager_reads_every_campuses_ratings_and_filter_options(
    api, manager, nrb_electrical_ticket, msa, plumbing, msa_requester
):
    msa_plumbing = factories.make_ticket(msa_requester, msa, plumbing)
    factories.rate_ticket(nrb_electrical_ticket, 4)
    factories.rate_ticket(msa_plumbing, 2)
    api.force_authenticate(manager)

    rows = api.get(reverse("ticket-feedback-list")).json()["results"]
    assert {r["ticket_no"] for r in rows} == {
        nrb_electrical_ticket.ticket_no,
        msa_plumbing.ticket_no,
    }
    options = api.get(reverse("ticket-filter-options")).json()
    assert [t["name"] for t in options["trades"]] == ["Electrical", "Plumbing"]


def test_a_manager_reads_the_campus_registers_but_cannot_change_them(
    api, manager, nrb
):
    api.force_authenticate(manager)
    assert api.get(reverse("campus-list")).status_code == 200
    assert api.get(reverse("campus-roster")).status_code == 200
    assert api.post(
        reverse("campus-list"), {"name": "New", "code": "NEW"}, format="json"
    ).status_code == 403
    assert api.patch(
        reverse("campus-detail", args=[nrb.pk]), {"name": "X"}, format="json"
    ).status_code == 403


@pytest.mark.parametrize("role", ["nrb_hos", "nrb_electrician", "requester"])
def test_only_the_admin_and_manager_read_the_campus_registers(api, request, role):
    api.force_authenticate(request.getfixturevalue(role))
    assert api.get(reverse("campus-list")).status_code == 403
    assert api.get(reverse("campus-roster")).status_code == 403


def test_a_manager_cannot_change_a_ticket_status(
    api,
    manager,
    nrb_electrical_ticket,
    nrb_electrician,
):
    nrb_electrical_ticket.assigned_to = nrb_electrician
    nrb_electrical_ticket.status = "assigned"
    nrb_electrical_ticket.save(update_fields=["assigned_to", "status"])

    api.force_authenticate(manager)
    response = api.post(
        reverse("ticket-status", args=[nrb_electrical_ticket.pk]),
        {"status": "in_progress"},
        format="json",
    )
    assert response.status_code == 403
    nrb_electrical_ticket.refresh_from_db()
    assert nrb_electrical_ticket.status == "assigned"


def test_a_manager_cannot_claim_a_ticket(api, manager, nrb_electrical_ticket):
    api.force_authenticate(manager)
    response = api.post(reverse("ticket-claim", args=[nrb_electrical_ticket.pk]))
    assert response.status_code == 403


def test_a_manager_cannot_upload_to_someone_elses_ticket(
    api,
    manager,
    nrb_electrical_ticket,
    settings,
    tmp_path,
):
    settings.MEDIA_ROOT = str(tmp_path)
    from tests.test_attachments import an_image

    api.force_authenticate(manager)
    response = api.post(
        reverse("ticket-attachments", args=[nrb_electrical_ticket.pk]),
        {"files": an_image()},
        format="multipart",
    )

    assert response.status_code == 403
    assert nrb_electrical_ticket.attachments.count() == 0


def test_a_manager_still_reads_a_ticket_they_raised(
    api, manager, nrb, electrical, priorities
):
    """Everyone can raise a ticket, the manager included, and see their own."""
    own = factories.make_ticket(manager, nrb, electrical)
    api.force_authenticate(manager)

    assert api.get(reverse("ticket-detail", args=[own.pk])).status_code == 200
    rows = api.get(reverse("ticket-list"), {"mine": "1"}).json()["results"]
    assert [r["id"] for r in rows] == [own.pk]
