"""The Feedback page's two reads: the period's ratings, a page at a time, and
its figures over every rating in the period."""

from datetime import timedelta

import pytest
from django.urls import reverse
from django.utils import timezone

from apps.tickets.models import Ticket

from . import factories

pytestmark = pytest.mark.django_db

LIST = "ticket-feedback-list"
SUMMARY = "ticket-feedback-summary"


def _rated(requester, campus, trade, stars, comment="", days_ago=0, assigned_to=None):
    """A ticket rated `days_ago` days ago."""
    ticket = factories.make_ticket(requester, campus, trade, assigned_to=assigned_to)
    factories.rate_ticket(ticket, stars, comment)
    Ticket.objects.filter(pk=ticket.pk).update(rated_at=timezone.now() - timedelta(days=days_ago))
    return ticket


def test_the_figures_cover_every_rating_in_the_period_not_one_page(
    api, manager, requester, nrb, electrical, priorities
):
    for n in range(25):
        _rated(requester, nrb, electrical, 5 if n % 5 else 2, "Good" if n < 10 else "")
    api.force_authenticate(manager)

    page = api.get(reverse(LIST), {"days": 30}).json()
    summary = api.get(reverse(SUMMARY), {"days": 30}).json()

    assert (page["count"], len(page["results"]), page["next"] is not None) == (25, 20, True)
    assert summary["count"] == 25 and summary["low"] == 5
    assert summary["stars"] == [
        {"stars": 5, "count": 20}, {"stars": 4, "count": 0}, {"stars": 3, "count": 0},
        {"stars": 2, "count": 5}, {"stars": 1, "count": 0},
    ]
    assert summary["average"] == pytest.approx((20 * 5 + 5 * 2) / 25, abs=0.01)


def test_a_technician_reads_the_ratings_on_jobs_assigned_to_them_not_their_trade_mates(
    api, nrb, electrical, nrb_electrician, requester, priorities
):
    colleague = factories.make_technician("elec_two", nrb, [electrical])
    mine = _rated(requester, nrb, electrical, 5, "Sorted the same day", assigned_to=nrb_electrician)
    _rated(requester, nrb, electrical, 1, assigned_to=colleague)
    api.force_authenticate(nrb_electrician)

    rows = api.get(reverse(LIST), {"days": 30}).json()["results"]
    summary = api.get(reverse(SUMMARY), {"days": 30}).json()

    assert [(r["ticket_no"], r["comment"]) for r in rows] == [(mine.ticket_no, "Sorted the same day")]
    assert (summary["count"], summary["average"]) == (1, 5.0)


def test_a_hos_reads_only_their_campuses_ratings(
    api, nrb_hos, requester, msa_requester, nrb, msa, electrical, plumbing, priorities
):
    ours = {_rated(requester, nrb, electrical, 5).ticket_no, _rated(requester, nrb, plumbing, 2).ticket_no}
    _rated(msa_requester, msa, electrical, 1)
    api.force_authenticate(nrb_hos)

    rows = api.get(reverse(LIST), {"days": 30}).json()["results"]
    summary = api.get(reverse(SUMMARY), {"days": 30}).json()

    assert {r["ticket_no"] for r in rows} == ours
    assert (summary["count"], summary["average"]) == (2, 3.5)


def test_the_summary_has_a_row_per_technician(
    api, nrb_hos, requester, nrb, electrical, plumbing, nrb_electrician, priorities
):
    nrb_electrician.first_name, nrb_electrician.last_name = "Kevin", "Barasa"
    nrb_electrician.save(update_fields=["first_name", "last_name"])
    for stars in (5, 4, 2):
        _rated(requester, nrb, electrical, stars, assigned_to=nrb_electrician)
    api.force_authenticate(nrb_hos)

    (row,) = api.get(reverse(SUMMARY), {"days": 30}).json()["technicians"]

    assert row == {
        "id": nrb_electrician.pk, "full_name": "Kevin Barasa", "trade": "Electrical", "campus": "Nairobi",
        "count": 3, "average": round(11 / 3, 2), "low": 1,
    }


# ─── By section and campus ──────────────────────────────────────────────────


@pytest.mark.parametrize("who", ["nrb_hos", "nrb_hod", "nrb_electrician"])
def test_only_who_covers_every_campus_gets_the_grid(api, request, electrical, who):
    api.force_authenticate(request.getfixturevalue(who))
    assert "grid" not in api.get(reverse(SUMMARY), {"days": 30}).json()
