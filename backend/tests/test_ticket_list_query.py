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


def test_search_cannot_reach_a_ticket_outside_scope(
    api, nrb_hos, nrb_electrical_ticket, msa_electrical_ticket
):
    """The Mombasa ticket's own number finds nothing for the Nairobi HOS."""
    body = _page(api, nrb_hos, search=msa_electrical_ticket.ticket_no)

    assert body["results"] == []
    assert body["count"] == 0


def test_ordering_sorts_every_page_not_just_the_first(api, nrb_hos, many_nrb_tickets):
    seen = []
    for page in (1, 2, 3):
        seen += [r["ticket_no"] for r in _page(
            api, nrb_hos, ordering="ticket_no", page_size=10, page=page
        )["results"]]

    assert seen == sorted(t.ticket_no for t in many_nrb_tickets)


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


def test_sorting_by_number_puts_job_10_after_job_9(api, nrb_hos, two_cards):
    a, b, added = two_cards

    assert _every_page(api, nrb_hos, ordering="ticket_no") == [*a, added, *b]
    assert _every_page(api, nrb_hos, ordering="-ticket_no") == [*b, *a, added]
