"""The Feedback page's two reads: the period's ratings, a page at a time, and
its figures over every rating in the period."""

from datetime import timedelta

import pytest
from django.urls import reverse
from django.utils import timezone

from apps.analytics import metrics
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
    assert summary["count"] == 25 and summary["commented"] == 10
    assert summary["stars"] == [
        {"stars": 5, "count": 20}, {"stars": 4, "count": 0}, {"stars": 3, "count": 0},
        {"stars": 2, "count": 5}, {"stars": 1, "count": 0},
    ]
    assert summary["average"] == pytest.approx((20 * 5 + 5 * 2) / 25, abs=0.01)


def test_the_period_is_when_the_rating_was_given(api, manager, requester, nrb, electrical, priorities):
    recent = _rated(requester, nrb, electrical, 4, days_ago=3)
    older = _rated(requester, nrb, electrical, 1, days_ago=40)
    factories.age_ticket(recent, days=60)  # raised long ago, rated this week
    api.force_authenticate(manager)

    month = {r["ticket_no"] for r in api.get(reverse(LIST), {"days": 30}).json()["results"]}
    quarter = {r["ticket_no"] for r in api.get(reverse(LIST), {"days": 90}).json()["results"]}

    assert month == {recent.ticket_no}
    assert quarter == {recent.ticket_no, older.ticket_no}
    assert api.get(reverse(SUMMARY), {"days": 30}).json()["count"] == 1


def test_a_star_narrows_the_list_and_leaves_the_figures_whole(
    api, manager, requester, nrb, electrical, priorities
):
    _rated(requester, nrb, electrical, 2, "Came back")
    _rated(requester, nrb, electrical, 5)
    api.force_authenticate(manager)

    rows = api.get(reverse(LIST), {"days": 30, "rating": 2}).json()["results"]
    summary = api.get(reverse(SUMMARY), {"days": 30, "rating": 2}).json()

    assert [r["rating"] for r in rows] == [2]
    assert summary["count"] == 2


@pytest.mark.parametrize("bad", ["0", "6", "two", "4.5", ""])
def test_a_star_outside_one_to_five_is_refused(api, manager, bad):
    api.force_authenticate(manager)
    assert api.get(reverse(LIST), {"rating": bad}).status_code == 400


def test_a_bad_period_falls_back_to_the_default_rather_than_failing(
    api, manager, requester, nrb, electrical, priorities
):
    _rated(requester, nrb, electrical, 3)
    api.force_authenticate(manager)

    for params in ({"days": "lots"}, {"date_from": "yesterday", "date_to": "2026-13-40"}):
        assert api.get(reverse(LIST), params).status_code == 200
        assert api.get(reverse(SUMMARY), params).json()["count"] == 1


def test_a_technicians_figures_are_their_own_jobs_only(
    api, nrb, electrical, nrb_electrician, requester, priorities
):
    colleague = factories.make_technician("elec_two", nrb, [electrical])
    _rated(requester, nrb, electrical, 5, assigned_to=nrb_electrician)
    _rated(requester, nrb, electrical, 1, assigned_to=colleague)
    api.force_authenticate(nrb_electrician)

    summary = api.get(reverse(SUMMARY), {"days": 30}).json()

    assert (summary["count"], summary["average"]) == (1, 5.0)


def test_a_requester_reads_no_figures(api, requester):
    api.force_authenticate(requester)
    assert api.get(reverse(SUMMARY)).status_code == 403


def test_the_figures_over_no_ratings_are_empty_not_zero(db):
    summary = metrics.ratings(Ticket.objects.none())
    assert (summary["count"], summary["average"], summary["commented"]) == (0, None, 0)
    assert [s["count"] for s in summary["stars"]] == [0, 0, 0, 0, 0]


def test_pages_over_a_fixed_window_are_disjoint_and_cover_it_all(
    api, manager, requester, nrb, electrical, priorities
):
    rated = [_rated(requester, nrb, electrical, 4, days_ago=n % 5) for n in range(45)]
    now = timezone.now()
    window = {"date_from": (now - timedelta(days=30)).isoformat(), "date_to": now.isoformat()}
    api.force_authenticate(manager)

    seen = []
    for page in (1, 2, 3):
        seen += [r["id"] for r in api.get(reverse(LIST), {**window, "page": page}).json()["results"]]
    # A rating given after the window was fixed stays out of every page.
    _rated(requester, nrb, electrical, 1)

    assert len(seen) == len(set(seen)) == 45
    assert set(seen) == {t.pk for t in rated}
    assert api.get(reverse(SUMMARY), window).json()["count"] == 45


def test_a_hos_reads_only_their_campuses_figures(
    api, nrb_hos, requester, msa_requester, nrb, msa, electrical, priorities
):
    _rated(requester, nrb, electrical, 5)
    _rated(msa_requester, msa, electrical, 1)
    api.force_authenticate(nrb_hos)

    summary = api.get(reverse(SUMMARY), {"days": 30}).json()

    assert (summary["count"], summary["average"]) == (1, 5.0)


def test_the_figures_need_a_signed_in_caller(api):
    assert api.get(reverse(SUMMARY)).status_code == 401


def test_the_figures_ignore_a_star_however_it_is_written(
    api, manager, requester, nrb, electrical, priorities
):
    _rated(requester, nrb, electrical, 3)
    _rated(requester, nrb, electrical, 5)
    api.force_authenticate(manager)

    for rating in ("abc", "2", "9"):
        response = api.get(reverse(SUMMARY), {"days": 30, "rating": rating})
        assert response.status_code == 200 and response.json()["count"] == 2


def test_several_stars_narrow_the_list_together(api, manager, requester, nrb, electrical, priorities):
    for stars in (1, 2, 4, 5):
        _rated(requester, nrb, electrical, stars)
    api.force_authenticate(manager)

    rows = api.get(reverse(LIST), {"days": 30, "rating": "1,2"}).json()["results"]

    assert sorted(r["rating"] for r in rows) == [1, 2]
    assert api.get(reverse(LIST), {"rating": "1,7"}).status_code == 400


def _resolved(requester, campus, trade, days_ago, assigned_to=None):
    ticket = factories.make_ticket(requester, campus, trade, assigned_to=assigned_to, status="resolved")
    Ticket.objects.filter(pk=ticket.pk).update(resolved_at=timezone.now() - timedelta(days=days_ago, hours=1))
    return ticket


def test_the_summary_says_how_much_resolved_work_was_rated_and_what_still_waits(
    api, nrb_hos, requester, nrb, electrical, nrb_electrician, priorities
):
    rated = _resolved(requester, nrb, electrical, 3, nrb_electrician)
    factories.rate_ticket(rated, 4)
    _resolved(requester, nrb, electrical, 9, nrb_electrician)
    _resolved(requester, nrb, electrical, 2, nrb_electrician)
    api.force_authenticate(nrb_hos)

    summary = api.get(reverse(SUMMARY), {"days": 30}).json()

    assert summary["rated_pct"] == round(1 / 3 * 100, 1)
    assert summary["waiting"] == {"count": 2, "oldest_days": 9}


def test_the_summary_has_a_row_per_technician_with_their_stars(
    api, nrb_hos, requester, nrb, electrical, plumbing, nrb_electrician, priorities
):
    nrb_electrician.first_name, nrb_electrician.last_name = "Kevin", "Barasa"
    nrb_electrician.save(update_fields=["first_name", "last_name"])
    for stars in (5, 4, 2):
        _rated(requester, nrb, electrical, stars, assigned_to=nrb_electrician)
    api.force_authenticate(nrb_hos)

    (row,) = api.get(reverse(SUMMARY), {"days": 30}).json()["technicians"]

    assert row == {
        "id": nrb_electrician.pk, "full_name": "Kevin Barasa", "trade": "Electrical",
        "count": 3, "average": round(11 / 3, 2), "stars": [0, 1, 0, 1, 1], "low": 1,
    }


def test_a_technician_reads_no_one_elses_row(api, requester, nrb, electrical, nrb_electrician, priorities):
    _rated(requester, nrb, electrical, 5, assigned_to=nrb_electrician)
    api.force_authenticate(nrb_electrician)
    assert "technicians" not in api.get(reverse(SUMMARY), {"days": 30}).json()


# ─── By section and campus ──────────────────────────────────────────────────

SECTIONS = "ticket-feedback-sections"


def test_ratings_by_section_are_for_the_admin_and_manager_only(api, nrb_hos, nrb_hod, nrb_electrician, requester, manager, admin_user):
    for user in (nrb_hos, nrb_hod, nrb_electrician, requester):
        api.force_authenticate(user)
        assert api.get(reverse(SECTIONS)).status_code == 403
    for user in (manager, admin_user):
        api.force_authenticate(user)
        assert api.get(reverse(SECTIONS)).status_code == 200


def test_ratings_by_section_average_each_trade_at_each_campus(
    api, manager, requester, msa_requester, nrb, msa, electrical, plumbing, nrb_electrician, priorities
):
    for stars in (5, 4):
        _rated(requester, nrb, electrical, stars, assigned_to=nrb_electrician)
    _rated(msa_requester, msa, electrical, 2)
    _rated(requester, nrb, plumbing, 5)
    _resolved(msa_requester, msa, plumbing, 1)
    api.force_authenticate(manager)

    data = api.get(reverse(SECTIONS), {"days": 30}).json()

    assert [c["name"] for c in data["campuses"]] == ["Mombasa", "Nairobi"]
    rows = {r["trade"]["name"]: r for r in data["rows"]}
    assert rows["Electrical"]["cells"] == [{"average": 2.0, "count": 1}, {"average": 4.5, "count": 2}]
    assert (rows["Electrical"]["average"], rows["Electrical"]["count"]) == (round(11 / 3, 2), 3)
    assert rows["Plumbing"]["cells"] == [None, {"average": 5.0, "count": 1}]
    assert (data["count"], data["average"]) == (4, 4.0)
    # Too few ratings to name a best section or one that needs attention.
    assert (data["best"], data["worst"], data["enough"]) == (None, None, 5)
    assert data["waiting"] == {"count": 1, "campuses": 1}
    assert data["low_technicians"] == []


def test_best_and_needs_attention_rest_on_enough_ratings(
    api, manager, requester, msa_requester, nrb, msa, electrical, plumbing, priorities
):
    for stars in (4, 4, 4, 4, 3):
        _rated(requester, nrb, electrical, stars)
    _rated(msa_requester, msa, electrical, 1)  # one rating: lowest, but not enough to name
    _rated(requester, nrb, plumbing, 5)  # one rating: highest, but not enough to name
    api.force_authenticate(manager)

    data = api.get(reverse(SECTIONS), {"days": 30}).json()

    assert data["best"] == {"trade": "Electrical", "average": round(20 / 6, 2)}
    assert data["worst"] == {"trade": "Electrical", "campus": "Nairobi", "average": 3.8, "count": 5}


def test_a_technician_under_the_line_is_named(api, manager, requester, nrb, electrical, nrb_electrician, priorities):
    for stars in (3, 2):
        _rated(requester, nrb, electrical, stars, assigned_to=nrb_electrician)
    api.force_authenticate(manager)

    (low,) = api.get(reverse(SECTIONS), {"days": 30}).json()["low_technicians"]

    assert (low["id"], low["average"], low["count"], low["low"]) == (nrb_electrician.pk, 2.5, 2, 1)
    assert (low["trade"], low["campus"]) == ("Electrical", "Nairobi")


def test_the_period_is_named_by_its_months(db):
    from datetime import datetime

    from apps.analytics.sections import period_label

    tz = metrics.REPORT_TZ
    start, end = datetime(2026, 7, 1, tzinfo=tz), datetime(2026, 9, 30, 23, tzinfo=tz)
    assert period_label({"from": start, "to": end, "period": {"from": start, "to": end}}) == "July to September"
    # A rolling window is named by its dates, as months would overlap the one before.
    assert period_label({"from": start, "to": end}) == "1 July to 30 September"
    assert period_label({"from": start, "to": datetime(2026, 7, 20, tzinfo=tz)}) == "1 to 20 July"


# ─── A technician's own ratings ─────────────────────────────────────────────


def test_with_comments_narrows_the_list_to_ratings_that_say_something(api, manager, requester, nrb, electrical, priorities):
    said = _rated(requester, nrb, electrical, 4, comment="Quick and tidy")
    _rated(requester, nrb, electrical, 5)
    api.force_authenticate(manager)

    rows = api.get(reverse(LIST), {"days": 30, "commented": "1"}).json()["results"]

    assert [r["ticket_no"] for r in rows] == [said.ticket_no]


@pytest.mark.parametrize("value", ["0", "yes", ""])
def test_commented_narrows_only_when_it_is_one(api, manager, requester, nrb, electrical, priorities, value):
    _rated(requester, nrb, electrical, 4, comment="Quick and tidy")
    _rated(requester, nrb, electrical, 5)
    api.force_authenticate(manager)

    assert api.get(reverse(LIST), {"days": 30, "commented": value}).json()["count"] == 2


def test_a_technician_sets_their_rating_against_their_trades_average(
    api, requester, nrb, msa, electrical, nrb_electrician, priorities
):
    """The average is everyone's in their (campus, trade): theirs and a colleague's, never another campus's."""
    from tests import factories as f

    colleague = f.make_technician("nrb_electrician_two", nrb, [electrical])
    _rated(requester, nrb, electrical, 5, assigned_to=nrb_electrician)
    _rated(requester, nrb, electrical, 3, assigned_to=colleague)
    _rated(requester, msa, electrical, 1)
    api.force_authenticate(nrb_electrician)

    body = api.get(reverse(SUMMARY), {"days": 30}).json()

    assert body["average"] == 5
    assert body["trades"] == [{"trade": electrical.name, "average": 4.0, "count": 2}]


def test_only_a_technician_is_given_their_trades_average(api, manager, requester, nrb, electrical, priorities):
    _rated(requester, nrb, electrical, 5)
    api.force_authenticate(manager)

    assert "trades" not in api.get(reverse(SUMMARY), {"days": 30}).json()


def test_a_rating_says_who_gave_it_and_where_the_job_was(api, manager, requester, nrb, electrical, priorities):
    ticket = _rated(requester, nrb, electrical, 5, comment="Spotless")
    api.force_authenticate(manager)

    [row] = api.get(reverse(LIST), {"days": 30}).json()["results"]

    from apps.accounts.identity import display_name

    assert row["requester"] == display_name(requester)
    assert row["facility"] == (ticket.facility.name if ticket.facility else "")


def test_the_ratings_list_reads_in_a_fixed_number_of_queries(api, manager, requester, nrb, electrical, priorities, django_assert_max_num_queries):
    for stars in (5, 4, 3, 2, 1):
        _rated(requester, nrb, electrical, stars, comment="Said something")
    api.force_authenticate(manager)

    with django_assert_max_num_queries(12):
        assert api.get(reverse(LIST), {"days": 30}).json()["count"] == 5
