"""A job card: one sheet from one requester, listing several jobs.

Each job is a ticket that routes, notifies and is worked exactly as one raised
alone. The card groups them and gives them one number to quote.
"""

import pytest
from django.urls import reverse

from apps.notifications.models import Notification
from apps.tickets.models import JobCard, Ticket, TicketLog
from apps.tickets.phone import normalise_phone
from tests import factories

pytestmark = pytest.mark.django_db


@pytest.fixture
def tap(plumbing):
    return factories.make_service_item(plumbing, "Leaking tap or pipe")


@pytest.fixture
def light(electrical):
    return factories.make_service_item(electrical, "Lighting fault")


@pytest.fixture
def hostel(nrb, facility_types):
    return factories.make_facility(nrb, "Mekatilili", facility_types["hostel"])


@pytest.fixture
def quarters(nrb, facility_types):
    return factories.make_facility(nrb, "Staff Quarters A", facility_types["residential"])


def _job(item, facility, detail, description="Needs fixing"):
    return {
        "service_item": item.pk,
        "location": {"facility": facility.pk, "detail": detail},
        "description": description,
    }


@pytest.fixture
def three_jobs(tap, light, hostel, quarters):
    """The same fault in two rooms of one hostel, and a light in another building."""
    return [
        _job(tap, hostel, "Room 12", "Tap drips all night"),
        _job(tap, hostel, "Room 14", "Tap drips all night"),
        _job(light, quarters, "Corridor, 2nd floor", "Two tubes out"),
    ]


def _raise(api, jobs, **extra):
    return api.post(reverse("job-card-create"), {"jobs": jobs, **extra}, format="json")


def test_each_job_becomes_a_ticket_numbered_under_the_card(
    api, requester, three_jobs, plumbing, electrical, priorities
):
    api.force_authenticate(requester)
    response = _raise(api, three_jobs, contact_phone="0712 345 678")

    assert response.status_code == 201
    body = response.json()
    card = JobCard.objects.get(card_no=body["card_no"])
    assert card.card_no == f"JC-NRB-{card.pk:05d}"
    assert body["card_no"] == card.card_no
    assert [j["ticket_no"] for j in body["jobs"]] == [
        f"{card.card_no}/1",
        f"{card.card_no}/2",
        f"{card.card_no}/3",
    ]

    tickets = [Ticket.objects.get(pk=j["id"]) for j in body["jobs"]]
    assert [t.trade for t in tickets] == [plumbing, plumbing, electrical]
    assert [t.location_detail for t in tickets] == ["Room 12", "Room 14", "Corridor, 2nd floor"]
    for t in tickets:
        assert t.job_card == card
        assert t.raised_by == requester
        assert t.requester_campus == requester.campus
        assert t.status == "open"
        assert t.contact_phone == "+254712345678"
        assert TicketLog.objects.filter(ticket=t, event_type="created").count() == 1
    assert card.contact_phone == "+254712345678"


def test_each_job_reaches_only_its_own_trade(
    api, requester, three_jobs, nrb_plumber, nrb_electrician, priorities
):
    """Routing is per job: a mixed card is not one queue's work."""
    api.force_authenticate(requester)
    body = _raise(api, three_jobs).json()
    plumbing_nos = {j["ticket_no"] for j in body["jobs"][:2]}
    electrical_nos = {body["jobs"][2]["ticket_no"]}

    api.force_authenticate(nrb_plumber)
    listed = {r["ticket_no"] for r in api.get(reverse("ticket-list")).json()["results"]}
    assert listed == plumbing_nos

    api.force_authenticate(nrb_electrician)
    listed = {r["ticket_no"] for r in api.get(reverse("ticket-list")).json()["results"]}
    assert listed == electrical_nos


def test_one_bad_job_raises_nothing(api, requester, three_jobs, tap, msa, facility_types, priorities):
    """All or nothing: half a card would leave the requester unsure what went in."""
    elsewhere = factories.make_facility(msa, "Mombasa Block", facility_types["building"])
    jobs = [three_jobs[0], _job(tap, elsewhere, "Room 1")]

    api.force_authenticate(requester)
    response = _raise(api, jobs)

    assert response.status_code == 400
    errors = response.json()["jobs"]
    assert errors[0] == {}
    assert "location" in errors[1]
    assert not JobCard.objects.exists()
    assert not Ticket.objects.exists()


def test_every_job_needs_where_in_the_facility(api, requester, tap, hostel, priorities):
    api.force_authenticate(requester)
    response = _raise(api, [_job(tap, hostel, "  ")])
    assert response.status_code == 400
    assert "location" in response.json()["jobs"][0]


# ─── Adding to a card already sent ──────────────────────────────────────────


def _add(api, card_no, jobs, **extra):
    return api.post(reverse("job-card-jobs", args=[card_no]), {"jobs": jobs, **extra}, format="json")


def test_jobs_added_to_a_card_number_on_after_its_last(api, requester, three_jobs, tap, hostel, nrb_hos, priorities):
    api.force_authenticate(requester)
    card = _raise(api, three_jobs, contact_phone="0712 345 678").json()

    response = _add(api, card["card_no"], [_job(tap, hostel, "Room 20")], contact_phone="0799 999 999")

    assert response.status_code == 201, response.json()
    body = response.json()
    assert body["card_no"] == card["card_no"]
    assert [j["ticket_no"] for j in body["jobs"]] == [f"{card['card_no']}/4"]
    added = Ticket.objects.get(pk=body["jobs"][0]["id"])
    assert added.job_card.card_no == card["card_no"]
    assert added.contact_phone == "+254712345678"
    (message,) = Notification.objects.filter(user=nrb_hos, event_type="ticket_created")
    assert added.pk in [j["id"] for j in message.jobs]


def test_only_whoever_sent_the_card_adds_to_it(api, requester, three_jobs, tap, hostel, nrb, priorities):
    api.force_authenticate(requester)
    card_no = _raise(api, three_jobs).json()["card_no"]
    colleague = factories.make_user("colleague", campus=nrb, role="user")

    api.force_authenticate(colleague)
    assert _add(api, card_no, [_job(tap, hostel, "Room 20")]).status_code == 403
    assert Ticket.objects.count() == 3


# ─── The contact number ─────────────────────────────────────────────────────


@pytest.mark.parametrize(
    "given,stored",
    [
        ("0712 345 678", "+254712345678"),  # the way most people type it
        ("+254-712-345678", "+254712345678"),
        ("254712345678", "+254712345678"),
        ("712345678", "+254712345678"),  # trunk zero omitted
        ("+254 (0) 712 345 678", "+254712345678"),
        ("0110 123 456", "+254110123456"),  # the newer 01 mobile range
        ("(020) 2711000", "+254202711000"),  # Nairobi landline
        ("  ", ""),
    ],
)
def test_numbers_are_stored_in_one_dialable_form(given, stored):
    assert normalise_phone(given) == stored
