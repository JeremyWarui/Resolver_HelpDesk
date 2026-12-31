"""A job card: one sheet from one requester, listing several jobs.

Each job is a ticket that routes, notifies and is worked exactly as one raised
alone. The card groups them and gives them one number to quote.
"""

import pytest
from django.urls import reverse
from django.utils.dateparse import parse_datetime

from apps.notifications.models import Notification
from apps.tickets.models import JobCard, Ticket, TicketLog
from apps.tickets.phone import InvalidPhoneNumber, normalise_phone
from apps.tickets.serializers import MAX_JOBS_PER_CARD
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
    assert [parse_datetime(j["resolution_due_at"]) for j in body["jobs"]] == [t.resolution_due_at for t in tickets]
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


def test_jobs_sent_together_were_raised_at_one_time(api, requester, three_jobs, priorities):
    api.force_authenticate(requester)
    assert _raise(api, three_jobs).status_code == 201

    assert Ticket.objects.values("created_at").distinct().count() == 1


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


def test_supervisors_hear_of_every_job_in_one_message_for_the_card(api, requester, three_jobs, nrb_hos, nrb_hod, priorities):
    """One message per card, listing each job. The requester filed it, so is not told."""
    api.force_authenticate(requester)
    body = _raise(api, three_jobs).json()
    for supervisor in (nrb_hos, nrb_hod):
        (message,) = Notification.objects.filter(user=supervisor, event_type="ticket_created")
        assert [j["id"] for j in message.jobs] == [j["id"] for j in body["jobs"]]
        assert message.title == f"3 new jobs on {body['card_no']}"
    assert not Notification.objects.filter(user=requester).exists()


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


def test_a_card_needs_a_job(api, requester, priorities):
    api.force_authenticate(requester)
    response = _raise(api, [])
    assert response.status_code == 400
    assert "jobs" in response.json()


def test_a_card_holds_a_bounded_number_of_jobs(api, requester, tap, hostel, priorities):
    api.force_authenticate(requester)
    jobs = [_job(tap, hostel, f"Room {n}") for n in range(MAX_JOBS_PER_CARD + 1)]
    response = _raise(api, jobs)
    assert response.status_code == 400
    assert not Ticket.objects.exists()


def test_a_retired_service_cannot_go_on_a_card(api, requester, tap, hostel, priorities):
    tap.is_active = False
    tap.save(update_fields=["is_active"])
    api.force_authenticate(requester)
    response = _raise(api, [_job(tap, hostel, "Room 1")])
    assert response.status_code == 400
    assert not Ticket.objects.exists()


def test_every_job_needs_where_in_the_facility(api, requester, tap, hostel, priorities):
    api.force_authenticate(requester)
    response = _raise(api, [_job(tap, hostel, "  ")])
    assert response.status_code == 400
    assert "location" in response.json()["jobs"][0]


def test_someone_without_a_campus_cannot_raise_one(api, three_jobs, priorities):
    nowhere = factories.make_user("nowhere")
    api.force_authenticate(nowhere)
    assert _raise(api, three_jobs).status_code == 400


def test_a_list_row_says_which_card_it_came_on(
    api, requester, three_jobs, nrb, electrical, priorities
):
    other = factories.make_ticket(requester, nrb, electrical)
    api.force_authenticate(requester)
    card_no = _raise(api, three_jobs).json()["card_no"]

    rows = api.get(reverse("ticket-list"), {"mine": "1"}).json()["results"]
    by_no = {r["ticket_no"]: r["job_card_no"] for r in rows}
    assert by_no[other.ticket_no] == other.job_card.card_no
    assert {v for k, v in by_no.items() if k.startswith(card_no)} == {card_no}


def test_searching_the_card_number_finds_every_job_on_it(api, requester, three_jobs, priorities):
    api.force_authenticate(requester)
    card_no = _raise(api, three_jobs).json()["card_no"]
    rows = api.get(reverse("ticket-list"), {"mine": "1", "search": card_no}).json()["results"]
    assert len(rows) == 3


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


def test_adding_to_a_card_that_does_not_exist_is_a_404(api, requester, tap, hostel, priorities):
    api.force_authenticate(requester)
    assert _add(api, "JC-NRB-99999", [_job(tap, hostel, "Room 1")]).status_code == 404


def test_added_jobs_are_checked_as_a_new_card_is(api, requester, three_jobs, tap, msa, facility_types, priorities):
    api.force_authenticate(requester)
    card_no = _raise(api, three_jobs).json()["card_no"]
    elsewhere = factories.make_facility(msa, "Mombasa Block", facility_types["building"])

    assert _add(api, card_no, []).status_code == 400
    assert _add(api, card_no, [_job(tap, elsewhere, "Room 1")]).status_code == 400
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


@pytest.mark.parametrize(
    "given",
    [
        "07123",  # too short for a Kenyan mobile
        "071234567890",  # too long
        "not-a-number",
        "12",
        "+447700900000",  # a UK number, almost always a typo here
        "0912345678",  # 09 is not an allocated Kenyan prefix
    ],
)
def test_unusable_numbers_are_rejected(given):
    with pytest.raises(InvalidPhoneNumber):
        normalise_phone(given)


def test_a_card_with_an_unusable_number_is_refused(api, requester, three_jobs, priorities):
    api.force_authenticate(requester)
    response = _raise(api, three_jobs, contact_phone="07123")

    assert response.status_code == 400
    assert "contact_phone" in response.json()
    assert not Ticket.objects.exists()


def test_a_card_raised_without_a_number_is_accepted(api, requester, three_jobs, priorities):
    """The number is a convenience for the technician, not a gate on the repair."""
    api.force_authenticate(requester)
    response = _raise(api, three_jobs)

    assert response.status_code == 201, response.json()
    assert set(Ticket.objects.values_list("contact_phone", flat=True)) == {""}
