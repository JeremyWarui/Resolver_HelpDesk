"""`?search=` and `?ordering=` on /tickets/: they reach every page, never past scope."""

import pytest
from django.urls import reverse

from tests import factories

pytestmark = pytest.mark.django_db


def _page(api, user, **params):
    api.force_authenticate(user)
    response = api.get(reverse("ticket-list"), params)
    assert response.status_code == 200, response.json()
    return response.json()


@pytest.fixture
def many_nrb_tickets(requester, nrb, electrical, priorities):
    """25 tickets: three pages of ten, so page 1 never holds them all."""
    return [
        factories.make_ticket(requester, nrb, electrical, description=f"job {n}")
        for n in range(25)
    ]


def test_search_finds_a_ticket_that_is_not_on_the_first_page(
    api, nrb_hos, many_nrb_tickets
):
    first_page = {r["id"] for r in _page(api, nrb_hos, page_size=10)["results"]}
    wanted = next(t for t in many_nrb_tickets if t.id not in first_page)

    body = _page(api, nrb_hos, page_size=10, search=wanted.ticket_no)

    assert [r["id"] for r in body["results"]] == [wanted.id]
    assert body["count"] == 1


def test_search_matches_the_service_item_and_the_description(
    api, nrb_hos, requester, nrb, electrical, plumbing, priorities
):
    leak = factories.make_ticket(
        requester, nrb, plumbing,
        service_item=factories.make_service_item(plumbing, "Leaking tap"),
    )
    smell = factories.make_ticket(
        requester, nrb, electrical, description="Burning smell by the board"
    )
    factories.make_ticket(requester, nrb, electrical)

    assert {r["id"] for r in _page(api, nrb_hos, search="leaking")["results"]} == {leak.id}
    assert {r["id"] for r in _page(api, nrb_hos, search="burning smell")["results"]} == {smell.id}


def test_search_matches_where_the_job_is(api, nrb_hos, requester, nrb, electrical, priorities, facility_types):
    """My Tickets searches by place too: the facility, or where in it."""
    from apps.org.models import Facility

    hostel = Facility.objects.create(campus=nrb, facility_type=facility_types["hostel"], name="Mekatilili")
    in_hostel = factories.make_ticket(requester, nrb, electrical, facility=hostel, location_detail="Room 12")
    factories.make_ticket(requester, nrb, electrical, location_detail="Store")

    assert {r["id"] for r in _page(api, nrb_hos, search="mekatilili")["results"]} == {in_hostel.id}
    assert {r["id"] for r in _page(api, nrb_hos, search="room 12")["results"]} == {in_hostel.id}


def test_search_finds_a_person_on_the_job_and_never_past_scope(
    api, nrb_hos, requester, msa_requester, nrb, msa, electrical, priorities, nrb_electrician
):
    for person, first, last in ((requester, "Caroline", "Wafula"), (msa_requester, "Caroline", "Otieno"), (nrb_electrician, "Kevin", "Barasa")):
        person.first_name, person.last_name = first, last
        person.save()
    ours = factories.make_ticket(requester, nrb, electrical, assigned_to=nrb_electrician, status="assigned")
    factories.make_ticket(msa_requester, msa, electrical)

    for name in ("caroline", "Caroline Wafula", "barasa"):
        assert [r["id"] for r in _page(api, nrb_hos, search=name)["results"]] == [ours.id]


def test_search_cannot_reach_a_ticket_outside_scope(
    api, nrb_hos, nrb_electrical_ticket, msa_electrical_ticket
):
    """The Mombasa ticket's own number finds nothing for the Nairobi HOS."""
    body = _page(api, nrb_hos, search=msa_electrical_ticket.ticket_no)

    assert body["results"] == []
    assert body["count"] == 0


def test_search_combines_with_the_filters(
    api, nrb_hos, requester, nrb, electrical, plumbing, priorities
):
    factories.make_ticket(requester, nrb, plumbing, description="socket by the sink")
    wanted = factories.make_ticket(requester, nrb, electrical, description="socket by the door")

    rows = _page(api, nrb_hos, search="socket by", trade=electrical.pk)["results"]

    assert [r["id"] for r in rows] == [wanted.id]


def test_ordering_sorts_every_page_not_just_the_first(api, nrb_hos, many_nrb_tickets):
    seen = []
    for page in (1, 2, 3):
        seen += [r["ticket_no"] for r in _page(
            api, nrb_hos, ordering="ticket_no", page_size=10, page=page
        )["results"]]

    assert seen == sorted(t.ticket_no for t in many_nrb_tickets)


def test_descending_ordering_reverses_it(api, nrb_hos, many_nrb_tickets):
    many_nrb_tickets[0].save()  # the lowest number is now the latest update

    rows = _page(api, nrb_hos, ordering="-ticket_no", page_size=10)["results"]

    assert rows[0]["ticket_no"] == max(t.ticket_no for t in many_nrb_tickets)


def test_ordering_by_trade_uses_the_trade_name(
    api, nrb_hos, requester, nrb, electrical, plumbing, priorities
):
    factories.make_ticket(requester, nrb, electrical)
    factories.make_ticket(requester, nrb, plumbing)  # newest, so first by default

    names = [r["trade"]["name"] for r in _page(api, nrb_hos, ordering="trade__name")["results"]]

    assert names == sorted(names)
    assert names[0] == "Electrical"


@pytest.mark.parametrize("ordering", ["resolution_due_at", "-resolution_due_at"])
def test_the_due_column_sorts_by_the_resolution_target(
    api, nrb_hos, requester, nrb, electrical, priorities, ordering
):
    """The Due column sends this ordering; the due dates here run against the raise order."""
    from datetime import timedelta

    from django.utils import timezone

    now = timezone.now()
    tickets = [
        factories.make_ticket(requester, nrb, electrical, resolution_due_at=now + timedelta(hours=h))
        for h in (2, 1, 3)
    ]
    by_due = [t.id for t in sorted(tickets, key=lambda t: t.resolution_due_at)]
    if ordering.startswith("-"):
        by_due.reverse()

    assert [r["id"] for r in _page(api, nrb_hos, ordering=ordering)["results"]] == by_due


def test_tied_rows_keep_one_order_across_pages(api, nrb_hos, many_nrb_tickets):
    """Every row shares one status, so only the id tiebreak keeps the pages
    from repeating one ticket and skipping another."""
    seen = []
    for page in (1, 2, 3):
        seen += [r["id"] for r in _page(
            api, nrb_hos, ordering="status", page_size=10, page=page
        )["results"]]

    assert len(seen) == 25
    assert len(set(seen)) == 25


@pytest.mark.parametrize("ordering", ["status", "-status", "trade__name", "-trade__name"])
def test_a_cards_jobs_stay_in_its_order_when_they_tie(api, nrb_hos, requester, electrical, nrb, priorities, ordering):
    card = factories.make_ticket(requester, nrb, electrical).job_card
    for n in (2, 3):
        factories.make_ticket(requester, nrb, electrical, job_card=card, ticket_no=f"{card.card_no}/{n}")

    rows = _page(api, nrb_hos, ordering=ordering)["results"]
    assert [r["ticket_no"] for r in rows] == [f"{card.card_no}/{n}" for n in (1, 2, 3)]


@pytest.fixture
def two_cards(requester, nrb, electrical, priorities):
    """Card A of twelve jobs, card B two hours later, and a job added to A an hour after that."""
    from datetime import timedelta

    from django.utils import timezone

    from apps.tickets.models import Ticket

    now = timezone.now()

    def job(card, n, hours_ago):
        ticket = factories.make_ticket(requester, nrb, electrical, job_card=card, ticket_no=f"{card.card_no}/{n}")
        when = now - timedelta(hours=hours_ago)
        Ticket.objects.filter(pk=ticket.pk).update(created_at=when, updated_at=when)
        return ticket.ticket_no

    a, b = (factories.make_ticket(requester, nrb, electrical).job_card for _ in range(2))
    Ticket.objects.all().delete()
    return [job(a, n, 3) for n in range(1, 13)], [job(b, n, 1) for n in (1, 2)], job(a, 13, 0)


def _every_page(api, user, **params):
    first, second = (_page(api, user, page=p, page_size=10, **params)["results"] for p in (1, 2))
    return [r["ticket_no"] for r in first + second]


def test_sorting_by_raised_goes_by_when_each_job_was_sent(api, nrb_hos, two_cards):
    a, b, added = two_cards

    assert _every_page(api, nrb_hos, ordering="-created_at") == [added, *b, *a]
    assert _every_page(api, nrb_hos, ordering="created_at") == [*a, *b, added]


def test_the_latest_card_comes_first_with_its_jobs_together_across_pages(api, nrb_hos, two_cards):
    a, b, added = two_cards

    assert _every_page(api, nrb_hos) == [*a, added, *b]


def test_a_group_stays_together_across_pages_whatever_sorts_within_it(api, nrb_hos, two_cards):
    """Group by job card sends its card first, so a job added later stays with its card."""
    a, b, added = two_cards

    assert _every_page(api, nrb_hos, ordering="-job_card,created_at") == [*b, *a, added]


def test_sorting_by_number_puts_job_10_after_job_9(api, nrb_hos, two_cards):
    a, b, added = two_cards

    assert _every_page(api, nrb_hos, ordering="ticket_no") == [*a, added, *b]
    assert _every_page(api, nrb_hos, ordering="-ticket_no") == [*b, *a, added]


@pytest.mark.parametrize("field", ["raised_by__password", "contact_phone", "nonsense"])
def test_an_ordering_outside_the_allowed_columns_is_ignored(
    api, nrb_hos, many_nrb_tickets, field
):
    """Sorting by a hidden column would let a caller infer it row by row."""
    default = [r["id"] for r in _page(api, nrb_hos, page_size=25)["results"]]
    asked = [r["id"] for r in _page(api, nrb_hos, page_size=25, ordering=field)["results"]]

    assert asked == default


@pytest.mark.parametrize("param", ["campus", "trade", "facility", "assigned_to"])
@pytest.mark.parametrize("value", ["abc", "²"])
def test_an_id_filter_that_is_not_a_number_matches_nothing(api, admin_user, nrb_electrical_ticket, param, value):
    assert _page(api, admin_user, **{param: value})["count"] == 0


def test_a_number_as_the_table_shows_it_finds_its_job(api, nrb_hos, requester, nrb, electrical, priorities):
    """The table leaves the campus out of a number: TKT-NRB-00042 reads TKT-00042."""
    wanted = factories.make_ticket(requester, nrb, electrical)
    factories.make_ticket(requester, nrb, electrical)
    kind, _campus, rest = wanted.ticket_no.split("-", 2)

    assert [r["id"] for r in _page(api, nrb_hos, search=f"{kind}-{rest}")["results"]] == [wanted.id]


def test_status_takes_several_at_once(api, nrb_hos, requester, nrb, electrical, priorities):
    by_status = {
        status: factories.make_ticket(requester, nrb, electrical, status=status)
        for status in ("open", "assigned", "in_progress", "resolved", "closed")
    }

    assert {r["id"] for r in _page(api, nrb_hos, status="assigned,in_progress")["results"]} == {
        by_status["assigned"].id, by_status["in_progress"].id,
    }


def test_every_column_sorts_both_ways_and_nobody_sorts_last(
    api, nrb_hos, requester, nrb, electrical, priorities, critical_priority, facility_types, nrb_electrician
):
    from apps.org.models import Facility

    nrb_electrician.first_name, nrb_electrician.last_name = "Kevin", "Barasa"
    nrb_electrician.save()
    annex, zone = (
        Facility.objects.create(campus=nrb, facility_type=facility_types["hostel"], name=name) for name in ("Annex", "Zone")
    )
    first = factories.make_ticket(
        requester, nrb, electrical, facility=annex, assigned_to=nrb_electrician, status="assigned",
        service_item=factories.make_service_item(electrical, "Arcing"),
    )
    last = factories.make_ticket(
        requester, nrb, electrical, facility=zone, priority=critical_priority,
        service_item=factories.make_service_item(electrical, "Zapping"),
    )

    for field in ("issue", "facility__name", "priority"):
        assert [r["id"] for r in _page(api, nrb_hos, ordering=field)["results"]] == [first.id, last.id], field
        assert [r["id"] for r in _page(api, nrb_hos, ordering=f"-{field}")["results"]] == [last.id, first.id], field
    for ordering in ("assigned_to", "-assigned_to"):
        assert [r["id"] for r in _page(api, nrb_hos, ordering=ordering)["results"]] == [first.id, last.id], ordering
    assert len(_page(api, nrb_hos, ordering="raised_by")["results"]) == 2


def test_buildings_of_one_name_sort_campus_by_campus(
    api, admin_user, requester, nrb, msa, electrical, priorities, facility_types
):
    def raise_at(campus):
        return factories.make_ticket(requester, campus, electrical, facility=factories.make_facility(campus, "Hostel A"))

    for campus in (nrb, msa, nrb, msa):
        raise_at(campus)

    rows = _page(api, admin_user, ordering="facility__name,campus,-created_at")["results"]

    assert [r["requester_campus"]["name"] for r in rows] == [msa.name, msa.name, nrb.name, nrb.name]
