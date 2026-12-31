"""The ticket row: its number, location, rating, resolution target and handover."""

import re
from datetime import timedelta

import pytest
from django.db import IntegrityError, connection, transaction
from django.test.utils import CaptureQueriesContext
from django.urls import reverse
from django.utils import timezone

from apps.tickets.lifecycle import transition_status
from apps.tickets.models import Ticket
from tests import factories

pytestmark = pytest.mark.django_db

TICKET_NO = re.compile(r"^JC-[A-Z]{2,10}-\d{5}/\d+$")


def test_the_ticket_number_names_the_campus_and_is_unique(
    requester, msa_requester, nrb, msa, electrical, priorities
):
    """The card's number is allocated from the pk its insert hands back, so a
    job's `<card_no>/<n>` is unique by construction."""
    nairobi = factories.make_ticket(requester, nrb, electrical)
    mombasa = factories.make_ticket(msa_requester, msa, electrical)

    assert TICKET_NO.match(nairobi.ticket_no), nairobi.ticket_no
    assert nairobi.ticket_no.startswith(f"JC-{nrb.code.upper()}-")
    assert mombasa.ticket_no.startswith(f"JC-{msa.code.upper()}-")
    assert nairobi.ticket_no != mombasa.ticket_no


def test_the_ticket_number_survives_every_later_save(
    nrb_electrical_ticket, nrb_electrician
):
    """It is on the row, so a save that touches other columns must not
    reallocate it — the number is what people quote."""
    ticket = nrb_electrical_ticket
    original = ticket.ticket_no

    factories.hand_to(ticket, nrb_electrician)
    transition_status(ticket, "in_progress", nrb_electrician)

    ticket.refresh_from_db()
    assert ticket.ticket_no == original


def test_a_rating_shows_on_the_ticket_it_belongs_to(
    api, requester, nrb_electrician, nrb_electrical_ticket
):
    """The stars on the list row and on the detail."""
    ticket = factories.resolve(nrb_electrical_ticket, nrb_electrician)

    api.force_authenticate(requester)
    assert api.get(reverse("ticket-list")).json()["results"][0]["rating"] is None

    api.post(
        reverse("ticket-feedback", args=[ticket.pk]),
        {"rating": 4, "comment": "Sorted the same morning."},
        format="json",
    )

    assert api.get(reverse("ticket-detail", args=[ticket.pk])).json()["rating"] == 4
    assert api.get(reverse("ticket-list")).json()["results"][0]["rating"] == 4


def test_a_list_row_says_where_in_the_facility_when_its_clock_started_and_when_its_hold_began(
    api, nrb_hos, nrb_electrical_ticket
):
    """The SLA bar measures from the clock's last start: for a reopened ticket, the reopen."""
    restarted, held = timezone.now() - timedelta(hours=1), timezone.now()
    Ticket.objects.filter(pk=nrb_electrical_ticket.pk).update(
        location_detail="Room 12", clock_started_at=restarted, paused_at=held, **factories.at_status("pending")
    )
    api.force_authenticate(nrb_hos)

    (row,) = api.get(reverse("ticket-list")).json()["results"]

    def iso(when):
        return when.isoformat().replace("+00:00", "Z")

    assert (row["location_detail"], row["clock_started_at"], row["paused_at"]) == ("Room 12", iso(restarted), iso(held))


def test_the_ticket_list_joins_few_tables_and_reads_in_a_fixed_number_of_queries(
    api, nrb_hos, requester, nrb, electrical, priorities
):
    api.force_authenticate(nrb_hos)

    def read():
        with CaptureQueriesContext(connection) as queries:
            rows = api.get(reverse("ticket-list")).json()["results"]
        return rows, [q["sql"] for q in queries]

    factories.make_ticket(requester, nrb, electrical)
    _, one = read()
    for _ in range(4):
        factories.make_ticket(requester, nrb, electrical)
    rows, five = read()

    assert len(rows) == 5
    assert len(five) == len(one)
    # PostgreSQL's planning time climbs steeply with each table joined.
    assert max(sql.count(" JOIN ") for sql in five) <= 4


def test_the_detail_carries_the_resolution_target_and_the_list_row_does_not(api, nrb_hos, nrb_electrical_ticket):
    api.force_authenticate(nrb_hos)
    detail = api.get(reverse("ticket-detail", args=[nrb_electrical_ticket.pk])).json()
    assert detail["priority"]["resolution_minutes"] == nrb_electrical_ticket.priority.resolution_minutes
    row = api.get(reverse("ticket-list")).json()["results"][0]
    assert set(row["priority"]) == {"name"}


def _row(api, user, **params):
    api.force_authenticate(user)
    return api.get(reverse("ticket-list"), params).json()["results"][0]


def test_the_list_row_carries_the_latest_handover_to_staff(
    api, nrb_hos, nrb_electrician, nrb_plumber, nrb, electrical, nrb_electrical_ticket
):
    second = factories.make_technician("second.sparky", nrb, [electrical])
    factories.assign_ok(api, nrb_hos, nrb_electrical_ticket, nrb_electrician, "Bring the long ladder.")
    factories.assign_ok(api, nrb_hos, nrb_electrical_ticket, second, "Ask at reception for the key.")

    assert _row(api, nrb_hos)["handover_note"] == "Ask at reception for the key."
    assert _row(api, second)["handover_note"] == "Ask at reception for the key."


def test_the_requester_never_reads_the_handover(api, nrb_hos, nrb_electrician, requester, nrb_electrical_ticket):
    factories.assign_ok(api, nrb_hos, nrb_electrical_ticket, nrb_electrician, "Bring the long ladder.")

    assert _row(api, requester)["handover_note"] == ""
    assert _row(api, requester, mine="1")["handover_note"] == ""


def _detail_handover(api, user, ticket):
    api.force_authenticate(user)
    return api.get(reverse("ticket-detail", args=[ticket.pk])).json()["handover_note"]


def test_the_detail_carries_the_handover_to_staff_and_not_to_the_requester(
    api, nrb_hos, nrb_electrician, requester, nrb_electrical_ticket
):
    factories.assign_ok(api, nrb_hos, nrb_electrical_ticket, nrb_electrician, "Bring the long ladder.")

    assert _detail_handover(api, nrb_electrician, nrb_electrical_ticket) == "Bring the long ladder."
    assert _detail_handover(api, requester, nrb_electrical_ticket) == ""


def test_an_undone_reassignment_leaves_the_holder_their_own_handover(
    api, nrb_hos, nrb_electrician, nrb, electrical, nrb_electrical_ticket
):
    second = factories.make_technician("second.sparky", nrb, [electrical])
    factories.assign_ok(api, nrb_hos, nrb_electrical_ticket, nrb_electrician, "Bring the long ladder.")
    answer = factories.assign(api, nrb_hos, nrb_electrical_ticket, second, note="Use the spare key.").json()
    assert _detail_handover(api, second, nrb_electrical_ticket) == "Use the spare key."

    api.force_authenticate(nrb_hos)
    assert api.post(reverse("ticket-bulk-undo"), {"token": answer["undo_token"]}, format="json").status_code == 204
    assert _detail_handover(api, nrb_electrician, nrb_electrical_ticket) == "Bring the long ladder."
    assert _row(api, nrb_hos)["handover_note"] == "Bring the long ladder."


def test_assigning_a_job_again_to_its_holder_without_a_note_keeps_the_handover(
    api, nrb_hos, nrb_electrician, nrb, electrical, nrb_electrical_ticket
):
    factories.assign_ok(api, nrb_hos, nrb_electrical_ticket, nrb_electrician, "Bring the long ladder.")
    factories.assign_ok(api, nrb_hos, nrb_electrical_ticket, nrb_electrician, "")
    assert _row(api, nrb_hos)["handover_note"] == "Bring the long ladder."

    # Someone else taking it over with nothing said was told nothing.
    second = factories.make_technician("second.sparky", nrb, [electrical])
    factories.assign_ok(api, nrb_hos, nrb_electrical_ticket, second, "")
    assert _row(api, nrb_hos)["handover_note"] == ""


def test_a_reopened_ticket_carries_no_old_handover(api, nrb_hos, nrb_electrician, nrb_electrical_ticket):
    factories.assign_ok(api, nrb_hos, nrb_electrical_ticket, nrb_electrician, "Bring the long ladder.")
    ticket = Ticket.objects.get(pk=nrb_electrical_ticket.pk)
    for status in ("in_progress", "resolved", "open"):
        transition_status(ticket, status, nrb_electrician, reason="Still broken.")

    assert _row(api, nrb_hos)["handover_note"] == ""


@pytest.mark.parametrize("rating", [0, 6])
def test_a_rating_outside_one_to_five_is_refused_by_the_database(
    nrb_electrical_ticket, rating
):
    """The view validates it, but the constraint is what actually holds: no
    caller here runs full_clean(), so the field validators never fire."""
    with pytest.raises(IntegrityError), transaction.atomic():
        Ticket.objects.filter(pk=nrb_electrical_ticket.pk).update(rating=rating)
