"""Service quality for management: the cards, the months, the rows and the sentences, and both downloads."""

import io
from datetime import timedelta

import pytest
from django.urls import reverse
from django.utils import timezone

from apps.analytics import metrics
from apps.analytics import quality
from apps.analytics.report_format import duration
from apps.analytics.words import period_label
from apps.tickets.models import Ticket

from . import factories
from .test_export import _pdf, _table

pytestmark = pytest.mark.django_db

QUALITY = "analytics:quality"
HOUR = 3600


def _job(requester, campus, trade, *, days_ago=3, late_hours=None, open_overdue_hours=None, rating=None, status=None):
    """A job raised `days_ago` days ago with a 24h target.

    `late_hours` resolves it that far past target (negative: before it); `open_overdue_hours`
    leaves it in progress that far past target; neither leaves it open and on time.
    """
    ticket = factories.make_ticket(requester, campus, trade)
    now = timezone.now()
    raised = now - timedelta(days=days_ago)
    fields = {"created_at": raised, "clock_started_at": raised, "resolution_due_at": raised + timedelta(hours=24)}
    if late_hours is not None:
        fields |= {"status": "resolved", "resolved_at": fields["resolution_due_at"] + timedelta(hours=late_hours)}
    elif open_overdue_hours is not None:
        fields |= {"status": "in_progress", "resolution_due_at": now - timedelta(hours=open_overdue_hours)}
    if status:
        fields["status"] = status
    Ticket.objects.filter(pk=ticket.pk).update(**fields)
    ticket.refresh_from_db()
    if rating:
        factories.rate_ticket(ticket, rating)
    return ticket


def _jobs(n, *args, **kwargs):
    return [_job(*args, **kwargs) for _ in range(n)]


def _page(api, user, **params):
    api.force_authenticate(user)
    response = api.get(reverse(QUALITY), {"days": 30, **params})
    assert response.status_code == 200, response.content
    return response.json()


def _finding(page, kind):
    found = [f["text"] for f in page["findings"] if f["kind"] == kind]
    return found[0] if found else None


# ─── Who reads it, and what narrows it ──────────────────────────────────────


def test_service_quality_and_both_downloads_are_the_admins_and_the_managers_only(
    api, nrb_hos, nrb_hod, nrb_electrician, requester, manager, admin_user
):
    routes = (QUALITY, "analytics:export-management-xlsx", "analytics:export-management-pdf")
    for user in (nrb_hos, nrb_hod, nrb_electrician, requester):
        api.force_authenticate(user)
        for route in routes:
            assert api.get(reverse(route)).status_code == 403, (user, route)
    for user in (manager, admin_user):
        api.force_authenticate(user)
        for route in routes:
            assert api.get(reverse(route)).status_code == 200, (user, route)


def test_a_trade_and_a_campus_narrow_every_figure(
    api, manager, requester, msa_requester, nrb, msa, electrical, plumbing, priorities
):
    _job(requester, nrb, electrical, late_hours=-1)
    _job(requester, nrb, plumbing, late_hours=-1)
    _job(msa_requester, msa, electrical, late_hours=-1)

    by_trade = _page(api, manager, trade=electrical.pk)
    by_both = _page(api, manager, trade=electrical.pk, campus=nrb.pk)

    assert by_trade["cards"]["requests"] == 2 and by_trade["trade"] == {"id": electrical.pk, "name": "Electrical"}
    assert [r["label"] for r in by_trade["sections"]] == ["Electrical"]
    assert by_both["cards"]["requests"] == 1 and [r["label"] for r in by_both["campuses"]] == ["Nairobi"]


@pytest.mark.parametrize("value", ["abc", "999999", "", "²"])
def test_a_trade_that_is_not_one_is_refused(api, manager, value):
    api.force_authenticate(manager)
    assert api.get(reverse(QUALITY), {"trade": value}).status_code == 400


# ─── The cards, months and rows ─────────────────────────────────────────────


def test_the_cards_count_requests_on_time_late_overdue_and_ratings(
    api, manager, requester, nrb, electrical, priorities
):
    _jobs(3, requester, nrb, electrical, late_hours=-2, rating=4)
    _job(requester, nrb, electrical, late_hours=2, rating=2)
    _job(requester, nrb, electrical, late_hours=30)
    _job(requester, nrb, electrical, open_overdue_hours=72)
    _job(requester, nrb, electrical, days_ago=0)

    cards = _page(api, manager)["cards"]

    assert (cards["requests"], cards["resolved"], cards["open"]) == (7, 5, 2)
    assert (cards["met"], cards["measurable"], cards["within_pct"], cards["late"]) == (3, 5, 60.0, 2)
    assert cards["late_median_seconds"] == 16 * HOUR
    assert cards["overdue"] == 1 and cards["overdue_oldest_seconds"] == pytest.approx(72 * HOUR, abs=60)
    assert (cards["rating_avg"], cards["rating_count"]) == (3.5, 4)


def test_the_share_rated_is_of_the_jobs_the_requests_card_calls_resolved(
    api, manager, requester, nrb, electrical, priorities
):
    _jobs(4, requester, nrb, electrical, late_hours=-1, rating=5)
    _job(requester, nrb, electrical, late_hours=-1)
    # Raised before the period and resolved in it: not among the card's resolved, so not in its share.
    old = _jobs(12, requester, nrb, electrical, days_ago=60)
    Ticket.objects.filter(pk__in=[t.pk for t in old]).update(status="resolved", resolved_at=timezone.now() - timedelta(days=2))

    cards = _page(api, manager)["cards"]

    assert (cards["resolved"], cards["rated_pct"]) == (5, 80)


def test_no_resolved_jobs_in_the_period_says_no_share_rated(api, manager, requester, nrb, electrical, priorities):
    old = _jobs(12, requester, nrb, electrical, days_ago=60)
    Ticket.objects.filter(pk__in=[t.pk for t in old]).update(status="resolved", resolved_at=timezone.now() - timedelta(days=2))

    page = _page(api, manager)

    assert (page["cards"]["resolved"], page["cards"]["rated_pct"], _finding(page, "unrated")) == (0, None, None)


def test_a_late_job_reopened_and_live_again_is_no_longer_late(api, manager, requester, nrb, electrical, priorities):
    _job(requester, nrb, electrical, late_hours=-1)
    _job(requester, nrb, electrical, late_hours=10, status="open")

    cards = _page(api, manager)["cards"]

    assert (cards["late"], cards["late_median_seconds"], cards["measurable"]) == (0, None, 1)


def test_every_month_of_the_period_is_listed_and_they_add_up_to_the_cards(
    api, manager, requester, nrb, electrical, priorities
):
    _job(requester, nrb, electrical, days_ago=80, late_hours=-1)
    _job(requester, nrb, electrical, days_ago=80, late_hours=5)
    _job(requester, nrb, electrical, days_ago=2, late_hours=-1)

    page = _page(api, manager, days=90)

    months = page["months"]
    assert len(months) >= 3 and len({m["label"] for m in months}) == len(months), "every month once, empty ones too"
    assert any(m["total"] == 0 and m["resolution_sla_pct"] is None for m in months), "a month between with nothing"
    assert sum(m["met"] for m in months) == page["cards"]["met"] == 2
    assert sum(m["met"] + m["missed"] for m in months) == page["cards"]["measurable"] == 3


def test_a_section_row_carries_live_overdue_work_and_its_rating_count(
    api, manager, requester, msa_requester, nrb, msa, electrical, plumbing, priorities
):
    _job(requester, nrb, electrical, late_hours=-1, rating=5)
    _job(requester, nrb, electrical, open_overdue_hours=5)
    _job(msa_requester, msa, plumbing, late_hours=3)

    page = _page(api, manager)

    sections = {r["label"]: r for r in page["sections"]}
    assert (sections["Electrical"]["requests"], sections["Electrical"]["resolved"]) == (2, 1)
    assert (sections["Electrical"]["open_late"], sections["Electrical"]["rating_count"]) == (1, 1)
    assert sections["Plumbing"]["within_pct"] == 0.0 and "missed" not in sections["Plumbing"]
    assert {r["label"] for r in page["campuses"]} == {"Nairobi", "Mombasa"}


# ─── The sentences ──────────────────────────────────────────────────────────


def test_half_a_minute_rounds_up_as_the_page_rounds_it():
    assert [duration(minutes * 60) for minutes in (12.5, 11.5, 0.5, 9.4)] == ["13m", "12m", "1m", "9m"]


def test_the_direction_says_the_rise_against_the_months_before_and_the_best_month(
    api, manager, requester, nrb, electrical, priorities
):
    _jobs(10, requester, nrb, electrical, days_ago=120, late_hours=5)  # the period before: 0%
    _jobs(5, requester, nrb, electrical, days_ago=80, late_hours=-1)
    _jobs(5, requester, nrb, electrical, days_ago=80, late_hours=5)
    _jobs(10, requester, nrb, electrical, days_ago=3, late_hours=-1)

    page = _page(api, manager, days=90)

    best = next(m["label"] for m in page["months"] if m["resolution_sla_pct"] == 100)
    assert _finding(page, "improving") == (
        f"Resolved within target rose to 75%, from 0% in {page['previous_label']}; {best} was the best month at 100%."
    )


def test_no_direction_is_said_on_too_few_jobs_before(api, manager, requester, nrb, electrical, priorities):
    _job(requester, nrb, electrical, days_ago=45, late_hours=5)  # one job before
    _jobs(10, requester, nrb, electrical, late_hours=-1)

    page = _page(api, manager)

    assert not {"improving", "slipping", "steady"} & {f["kind"] for f in page["findings"]}


def test_a_month_on_too_few_jobs_is_never_the_best(api, manager, requester, nrb, electrical, priorities):
    _jobs(10, requester, nrb, electrical, days_ago=120, late_hours=5)
    _job(requester, nrb, electrical, days_ago=80, late_hours=-1)  # 100%, on one job
    _jobs(6, requester, nrb, electrical, days_ago=3, late_hours=-1)
    _jobs(4, requester, nrb, electrical, days_ago=3, late_hours=5)

    assert "was the best month" not in _finding(_page(api, manager, days=90), "improving")


def test_a_steady_share_says_it_held_by_the_same_rounding(api, manager, requester, nrb, electrical, priorities):
    _jobs(10, requester, nrb, electrical, days_ago=45, late_hours=-1)
    _jobs(10, requester, nrb, electrical, late_hours=-1)

    page = _page(api, manager)

    assert _finding(page, "steady") == f"Resolved within target held at 100%, as in {page['previous_label']}."


def test_the_lowest_section_under_target_names_the_campus_with_most_late_jobs(
    api, manager, requester, msa_requester, nrb, msa, electrical, priorities
):
    _jobs(5, requester, nrb, electrical, late_hours=3)
    _jobs(2, msa_requester, msa, electrical, late_hours=3)
    _jobs(3, requester, nrb, electrical, late_hours=-1)

    assert _finding(_page(api, manager), "below_target") == (
        "Electrical resolved 30% within target, against a target of 75%; most late jobs were at Nairobi."
    )


def test_two_campuses_are_named_only_when_together_they_hold_most_late_jobs(
    api, manager, requester, msa_requester, nrb, msa, electrical, priorities
):
    _jobs(3, requester, nrb, electrical, late_hours=3)
    _jobs(3, msa_requester, msa, electrical, late_hours=3)
    _jobs(4, requester, nrb, electrical, late_hours=-1)

    # Neither holds more than half, so both are named; a tie goes by name.
    assert _finding(_page(api, manager), "below_target") == (
        "Electrical resolved 40% within target, against a target of 75%;"
        " most late jobs were at Mombasa and Nairobi."
    )


def test_a_section_with_few_resolved_jobs_is_never_named_below_target(
    api, manager, requester, nrb, electrical, priorities
):
    _jobs(9, requester, nrb, electrical, late_hours=3)

    page = _page(api, manager)

    assert _finding(page, "below_target") is None and _finding(page, "on_target") is None


def test_on_target_says_it_covers_only_the_sections_with_enough_jobs(
    api, manager, requester, nrb, electrical, plumbing, priorities
):
    _jobs(10, requester, nrb, electrical, late_hours=-1)
    _jobs(3, requester, nrb, plumbing, late_hours=5)  # 0%, on too few to judge

    assert _finding(_page(api, manager), "on_target") == (
        "Every section with 10 or more resolved jobs had at least 75% of them within target."
    )


def test_satisfaction_names_the_lowest_trade_at_a_campus_only_under_the_line(
    api, manager, requester, msa_requester, nrb, msa, electrical, plumbing, priorities
):
    _jobs(5, msa_requester, msa, electrical, late_hours=-1, rating=2)
    _jobs(5, requester, nrb, plumbing, late_hours=-1, rating=5)
    _job(requester, nrb, electrical, late_hours=-1, rating=1)  # lower, on one rating

    assert _finding(_page(api, manager), "satisfaction") == (
        "Ratings average 3.3 from 11 ratings. Electrical at Mombasa averages 2.0 from 5 ratings,"
        " the lowest of any trade at a campus with 5 or more, under the 3.8 line."
    )


def test_satisfaction_names_nobody_when_every_trade_is_above_the_line(
    api, manager, requester, nrb, electrical, priorities
):
    _jobs(5, requester, nrb, electrical, late_hours=-1, rating=4)

    assert _finding(_page(api, manager), "satisfaction") == "Ratings average 4.0 from 5 ratings."


def test_unrated_says_the_share_of_resolved_jobs_without_a_rating(api, manager, requester, nrb, electrical, priorities):
    _job(requester, nrb, electrical, late_hours=-1, rating=5)
    _jobs(3, requester, nrb, electrical, late_hours=-1)

    assert _finding(_page(api, manager), "unrated") == "75% of resolved jobs are not yet rated."


def test_nothing_raised_says_nothing(api, manager, priorities):
    page = _page(api, manager)

    assert page["findings"] == [] and page["cards"]["requests"] == 0
    assert all(m["total"] == 0 for m in page["months"])


# ─── The downloads ──────────────────────────────────────────────────────────


def test_the_workbook_says_what_the_page_says(api, manager, requester, nrb, electrical, priorities):
    from openpyxl import load_workbook

    for late in (-1, -1, 4):
        _job(requester, nrb, electrical, late_hours=late, rating=4)
    page = _page(api, manager)

    response = api.get(reverse("analytics:export-management-xlsx"), {"days": 30})

    assert response.status_code == 200
    assert response["Content-Disposition"].startswith('attachment; filename="service-quality-every-campus-')
    wb = load_workbook(io.BytesIO(response.content))
    assert wb.sheetnames == [
        "1 Summary", "2 By month", "3 By section", "4 By campus", "5 Facilities", "6 Same issue, same place", "7 By kind and type",
    ]
    summary = [[c for c in row if c is not None] for row in wb["1 Summary"].iter_rows(values_only=True)]
    assert ["Requests", "3", "3 resolved · 0 still open"] in summary
    assert ["Resolved within target", "67%", "2 of 3"] in summary
    for finding in page["findings"]:
        assert any(finding["text"] in row for row in summary)
    section = list(wb["3 By section"].iter_rows(values_only=True))
    # Whole, as the page shows it, so the workbook cannot print a figure the page rounded away.
    assert section[1][:4] == ("Electrical", 3, 3, 0.67)


def test_the_pdf_for_management_prints_the_pages_findings_and_sections(
    api, monkeypatch, manager, requester, nrb, electrical, priorities
):
    for late in (-1, 4):
        _job(requester, nrb, electrical, late_hours=late)
    page = _page(api, manager)

    words, tables = _pdf(api, manager, monkeypatch, route="analytics:export-management-pdf", days=30)

    assert "SERVICE QUALITY AND FACILITIES REPORT" in words
    for finding in page["findings"]:
        assert finding["text"] in words
    assert _table(tables, "Section", "Requests") == [["Electrical", "2", "2", "50%", "0", "—", "0"]]


# ─── Round figures and edge readings ────────────────────────────────────────


def test_a_share_and_a_rating_are_rounded_once_from_their_counts_halves_up():
    # 35 of 47 is 74.47%: rounded once it is 74, never 74.5 and then 75.
    assert [metrics.whole_share(p, w) for p, w in ((35, 47), (1, 8), (29, 40), (0, 3), (3, 3))] == [74, 13, 73, 0, 100]
    assert metrics.whole_share(1, 0) is None
    # 13 stars over 4 is 3.25, which shows as 3.3; 12997 over 4000 is 3.24925, which shows as 3.2.
    assert [metrics.tenths(t, n) for t, n in ((13, 4), (12997, 4000), (81, 20), (5, 1))] == [3.3, 3.2, 4.1, 5.0]
    assert metrics.tenths(0, 0) is None


def test_lateness_is_said_as_every_duration_is():
    assert [duration(h * HOUR) for h in (0.2, 2.5, 23.4, 23.6, 24, 36, 60)] == [
        "12m", "2h 30m", "23h 24m", "23h 36m", "1d", "1d 12h", "2d 12h",
    ]
    # Rounded to the minute first, so a minute short of the hour or the day is the hour or the day.
    assert [duration(s) for s in (0, 29, 3570, 86_376, 86_400)] == ["0m", "0m", "1h", "1d", "1d"]


def test_a_section_at_35_of_47_on_time_is_74_percent_and_below_target(
    api, manager, requester, nrb, electrical, priorities
):
    _jobs(35, requester, nrb, electrical, late_hours=-1)
    _jobs(12, requester, nrb, electrical, late_hours=3)

    page = _page(api, manager)

    assert page["cards"]["within_pct"] == 74 and page["sections"][0]["within_pct"] == 74
    assert _finding(page, "below_target") == "Electrical resolved 74% within target, against a target of 75%."


def _row(label, met, measurable, raised_late=0, key=None):
    return {"key": key or label, "label": label, "met": met, "measurable": measurable, "raised_late": raised_late,
            "within_pct": metrics.whole_share(met, measurable)}


def test_a_section_printed_at_the_target_is_never_called_below_it():
    # 149 of 200 is 74.5%, shown as 75%: judged as shown.
    found = quality._below_target([_row("Electrical", 149, 200), _row("Plumbing", 90, 100)], [])

    assert found["kind"] == "on_target"


def test_sections_tied_at_the_bottom_are_named_together():
    rows = [_row("Plumbing", 60, 100), _row("Electrical", 60, 100), _row("Painting", 90, 100)]

    assert quality._below_target(rows, [])["text"] == (
        "Electrical and Plumbing each resolved 60% within target, against a target of 75%,"
        " the lowest of the sections with 10 or more resolved jobs."
    )


def test_one_campus_in_the_report_names_no_campus_for_its_late_jobs():
    pairs = [{"key": "Electrical", "key_2": 1, "label_2": "Nairobi", "missed": 4}]

    found = quality._below_target([_row("Electrical", 40, 100), _row("Painting", 90, 100)], pairs)

    assert found["text"] == (
        "Electrical resolved 40% within target, against a target of 75%,"
        " the lowest of the sections with 10 or more resolved jobs."
    )


def test_the_unrated_share_is_what_the_cards_rated_share_leaves():
    assert quality._unrated(67, 200)["text"] == "66% of resolved jobs are not yet rated."  # 33.5% rated shows as 34%
    assert quality._unrated(1, 250)["text"] == "Fewer than 1% of resolved jobs are rated."
    assert quality._unrated(0, 9)["text"] == "100% of resolved jobs are not yet rated."
    assert quality._unrated(249, 250) is None


def test_one_rating_is_said_in_the_singular(api, manager, requester, nrb, electrical, priorities):
    _job(requester, nrb, electrical, late_hours=-1, rating=4)

    assert _finding(_page(api, manager), "satisfaction") == "Ratings average 4.0 from 1 rating."


def test_work_raised_but_too_little_resolved_says_so_rather_than_nothing_raised(
    api, manager, requester, nrb, electrical, priorities
):
    for _ in range(5):
        _job(requester, nrb, electrical, days_ago=0)

    page = _page(api, manager)

    assert page["findings"] == [{
        "kind": "too_few",
        "text": "Too few jobs were resolved to judge the period yet; each reading needs 10 or more.",
    }]


def test_a_quarter_is_set_beside_the_quarter_before_cut_to_as_long_as_it_has_run():
    q1 = metrics.resolve_window({"fy": "2025", "quarter": "1"})
    q3 = metrics.resolve_window({"fy": "2025", "quarter": "3"})
    year = metrics.resolve_window({"fy": "2025"})

    assert period_label(metrics.previous_window(q1)) == "April to June"
    assert period_label(metrics.previous_window(q3)) == "October to December"
    assert period_label(metrics.previous_window(year)) == "July 2024 to June 2025"
    before = metrics.previous_window(q1)
    assert before["to"] <= metrics.fy_bounds(2024, 4)[1] and before["from"] == metrics.fy_bounds(2024, 4)[0]


def test_a_running_quarter_is_set_beside_as_much_of_the_quarter_before():
    now = timezone.now()
    fy = metrics.fy_of(now)
    quarter = next(q for q in (4, 3, 2, 1) if metrics.fy_bounds(fy, q)[0] <= now)
    window = metrics.resolve_window({"fy": str(fy), "quarter": str(quarter)})

    before = metrics.previous_window(window)

    assert before["to"] - before["from"] <= window["to"] - window["from"]
    assert before["to"] < window["from"]


def test_a_period_over_two_years_names_its_years():
    tz = metrics.REPORT_TZ
    from datetime import datetime

    start, end = datetime(2025, 11, 30, tzinfo=tz), datetime(2026, 11, 30, tzinfo=tz)
    assert period_label({"from": start, "to": end}) == "30 November 2025 to 30 November 2026"
    assert period_label({"from": start, "to": end, "whole_months": True}) == "November 2025 to November 2026"


def test_a_rolling_week_is_named_by_its_dates_not_its_month():
    from datetime import datetime

    tz = metrics.REPORT_TZ
    week = {"from": datetime(2026, 11, 23, tzinfo=tz), "to": datetime(2026, 11, 30, tzinfo=tz), "bucket": "day"}

    assert (period_label(week), period_label(metrics.previous_window(week))) == ("23 to 30 November", "16 to 22 November")


def test_a_whole_quarter_is_set_beside_the_whole_quarter_before_however_long_each_is():
    q3 = metrics.resolve_window({"fy": "2025", "quarter": "3"})  # January to March, 90 days
    leap = metrics.resolve_window({"fy": "2024"})

    before = metrics.previous_window(q3)

    assert (before["from"], before["to"]) == metrics.fy_bounds(2025, 2)  # October to December, 92 days
    assert (metrics.previous_window(leap)["from"], metrics.previous_window(leap)["to"]) == metrics.fy_bounds(2023)


def test_every_section_tied_under_target_is_measured_against_the_target_not_called_lowest():
    found = quality._below_target([_row("Plumbing", 60, 100), _row("Painting", 60, 100)], [])

    assert found["text"] == "Painting and Plumbing each resolved 60% within target, against a target of 75%."


def test_the_only_trade_at_a_campus_with_enough_ratings_is_not_called_the_lowest(
    api, manager, requester, nrb, electrical, priorities
):
    _jobs(5, requester, nrb, electrical, late_hours=-1, rating=3)

    assert _finding(_page(api, manager), "satisfaction") == (
        "Ratings average 3.0 from 5 ratings. Electrical at Nairobi averages 3.0 from 5 ratings, under the 3.8 line."
    )


def test_the_page_is_served_its_figures_as_it_shows_them(api, manager, requester, nrb, electrical, priorities):
    _jobs(2, requester, nrb, electrical, late_hours=-1, rating=4)
    _job(requester, nrb, electrical, late_hours=5, rating=5)

    page = _page(api, manager)

    assert (page["cards"]["within_pct"], page["cards"]["rating_avg"], page["cards"]["rated_pct"]) == (67, 4.3, 100)
    worked = [m for m in page["months"] if m["total"]]
    assert page["sections"][0]["within_pct"] == 67 and worked[-1]["resolution_sla_pct"] == 67
    assert page["target_pct"] == 75


def test_ratings_are_of_the_jobs_raised_in_the_period_like_every_figure_on_the_page(
    api, manager, requester, nrb, electrical, plumbing, priorities
):
    _job(requester, nrb, electrical, late_hours=-1, rating=4)
    old = _job(requester, nrb, plumbing, days_ago=60, late_hours=-1)
    factories.rate_ticket(old, 1)  # rated now, raised before the period

    page = _page(api, manager)

    assert (page["cards"]["rating_avg"], page["cards"]["rating_count"]) == (4.0, 1)
    assert sum(r["rating_count"] for r in page["sections"]) == page["cards"]["rating_count"]


def test_satisfaction_tied_across_every_cell_does_not_call_them_the_lowest():
    pairs = {(1, 1): (15, 5), (2, 1): (15, 5)}
    from apps.org.models import Campus as C, Trade as T

    T.objects.create(pk=1, name="Carpentry", code="CARPX")
    T.objects.create(pk=2, name="Masonry", code="MASX")
    C.objects.create(pk=1, name="Nairobi", code="NRBX")

    found = quality._satisfaction(3.0, 10, pairs)

    assert found["text"] == (
        "Ratings average 3.0 from 10 ratings. Carpentry at Nairobi and Masonry at Nairobi each average 3.0, under the 3.8 line."
    )


def test_a_best_month_is_named_only_when_every_month_with_work_is_judged():
    from datetime import datetime

    tz = metrics.REPORT_TZ
    months = [
        {"month": datetime(2026, 7, 1, tzinfo=tz), "label": "July", "met": 9, "missed": 1, "resolution_sla_pct": 90},
        {"month": datetime(2026, 8, 1, tzinfo=tz), "label": "August", "met": 1, "missed": 0, "resolution_sla_pct": 100},
    ]
    now, before = {"met": 10, "measurable": 11, "raised_late": 0}, {"met": 5, "measurable": 10, "raised_late": 0}

    found = quality._direction(now, before, months, "April to June", 0)

    assert found["text"] == "Resolved within target rose to 91%, from 50% in April to June."


def test_a_running_quarter_is_named_by_the_dates_it_covers_and_so_is_its_comparison():
    now = timezone.now()
    fy = metrics.fy_of(now)
    quarter = next(q for q in (4, 3, 2, 1) if metrics.fy_bounds(fy, q)[0] <= now)
    window = metrics.resolve_window({"fy": str(fy), "quarter": str(quarter)})
    if window["to"] >= window["period"]["to"]:
        pytest.skip("the quarter has just ended")

    label = period_label(window)

    start = timezone.localtime(window["from"], metrics.REPORT_TZ)
    assert label.startswith(f"{start.day} {start:%B}") and str(timezone.localtime(now, metrics.REPORT_TZ).day) in label



def test_a_smaller_section_lower_in_the_table_is_not_passed_over_as_lowest():
    rows = [_row("Masonry", 19, 33), _row("Plumbing", 33, 40), _row("Painting", 0, 3)]

    assert quality._below_target(rows, [])["text"] == (
        "Masonry resolved 58% within target, against a target of 75%,"
        " the lowest of the sections with 10 or more resolved jobs."
    )


def test_a_running_year_set_beside_the_same_dates_a_year_before_names_both_years():
    from datetime import datetime

    from apps.analytics.words import compared

    tz = metrics.REPORT_TZ
    period = {"fy": 2026, "quarter": None, "from": datetime(2026, 7, 1, tzinfo=tz), "to": datetime(2027, 6, 30, tzinfo=tz)}
    window = {"from": period["from"], "to": datetime(2026, 11, 30, 12, tzinfo=tz), "period": period, "bucket": "day"}

    assert compared(window, metrics.previous_window(window)) == ("1 July to 30 November 2026", "1 July to 30 November 2025")


def test_a_month_the_window_only_partly_covers_is_labelled_by_its_dates(
    api, manager, requester, nrb, electrical, priorities
):
    months = _page(api, manager)["months"]

    first = timezone.localtime(timezone.now() - timedelta(days=30), metrics.REPORT_TZ)
    assert months[0]["label"].startswith(f"{first.day} ") and all(m["label"] for m in months)


@pytest.mark.parametrize("dates", [("0001-01-02", "0002-01-01"), ("1900-01-01", "2026-01-01")])
def test_a_date_range_out_of_bounds_falls_back_to_the_default_period(api, manager, dates):
    api.force_authenticate(manager)
    for route in (QUALITY, "analytics:export-management-xlsx", "analytics:export-management-pdf"):
        response = api.get(reverse(route), {"date_from": dates[0], "date_to": dates[1]})
        assert response.status_code == 200, route


def test_a_rise_is_not_claimed_while_the_periods_own_jobs_are_open_past_target(
    api, manager, requester, nrb, electrical, priorities
):
    _jobs(15, requester, nrb, electrical, days_ago=45, late_hours=-1)
    _jobs(5, requester, nrb, electrical, days_ago=45, late_hours=5)
    _jobs(15, requester, nrb, electrical, late_hours=-1)
    _jobs(5, requester, nrb, electrical, open_overdue_hours=100)

    page = _page(api, manager)

    # Resolved within target is settled work only, on the card and in the sentence alike.
    assert (page["cards"]["within_pct"], page["cards"]["within_pct_before"]) == (100, 75)
    assert _finding(page, "improving") is None and _finding(page, "on_target") is None
    assert _finding(page, "unsettled") == (
        f"Resolved within target is 100%, against 75% in {page['previous_label']}, but 5 jobs raised in the period"
        " are open past target and will count as late when they close."
    )


def test_a_fall_still_says_how_many_of_the_periods_jobs_are_open_past_target():
    now, before = {"met": 6, "measurable": 10}, {"met": 9, "measurable": 10}

    found = quality._direction(now, before, [], "October", 2)

    assert found == {"kind": "slipping", "text": (
        "Resolved within target fell to 60%, from 90% in October, and 2 jobs raised in the period are open past target."
    )}


def test_a_section_whose_late_jobs_are_still_open_is_never_called_on_target(
    api, manager, requester, msa_requester, nrb, msa, electrical, priorities
):
    _jobs(10, requester, nrb, electrical, late_hours=-1)
    _jobs(10, msa_requester, msa, electrical, open_overdue_hours=5)

    page = _page(api, manager)

    assert page["sections"][0]["within_pct"] == 100 and page["sections"][0]["open_late"] == 10
    assert _finding(page, "on_target") is None


def test_the_lowest_section_says_how_many_more_of_its_jobs_are_open_past_target():
    row = _row("Masonry", 5, 10, raised_late=3)

    assert quality._below_target([row, _row("Plumbing", 9, 10)], [])["text"] == (
        "Masonry resolved 50% within target, against a target of 75%,"
        " the lowest of the sections with 10 or more resolved jobs; 3 more of its jobs are open past target."
    )


def test_a_trade_or_campus_id_too_long_to_be_one_is_a_400(api, manager):
    api.force_authenticate(manager)
    for param in ("trade", "campus"):
        assert api.get(reverse(QUALITY), {param: "9" * 5000}).status_code == 400, param


def test_nothing_is_compared_with_a_period_whose_own_late_work_is_still_open():
    now, before = {"met": 15, "measurable": 20}, {"met": 10, "measurable": 10}

    found = quality._direction(now, before, [], "October", 0, 20)

    assert found == {"kind": "unsettled", "text": (
        "Resolved within target is 75%; October cannot be set beside it yet, as 20 of its jobs are open past target."
    )}
    assert quality._direction(now, before, [], "October", 2, 1)["text"].endswith(
        "as 1 of its jobs is open past target, and so are 2 of this period's."
    )


def test_a_month_tied_for_best_is_not_called_the_best():
    from datetime import datetime

    tz = metrics.REPORT_TZ
    months = [
        {"month": datetime(2026, 10, 1, tzinfo=tz), "label": "October", "met": 10, "missed": 0, "resolution_sla_pct": 100},
        {"month": datetime(2026, 11, 1, tzinfo=tz), "label": "November", "met": 10, "missed": 0, "resolution_sla_pct": 100},
    ]

    found = quality._direction({"met": 20, "measurable": 20}, {"met": 5, "measurable": 10}, months, "Q1", 0)

    assert found["text"] == "Resolved within target rose to 100%, from 50% in Q1."


def test_one_open_late_job_is_said_in_the_singular():
    row = _row("Masonry", 5, 10, raised_late=1)

    assert quality._below_target([row, _row("Plumbing", 9, 10)], [])["text"].endswith(
        "; 1 more of its jobs is open past target."
    )
    assert quality._direction({"met": 10, "measurable": 10}, {"met": 9, "measurable": 10}, [], "October", 1)["text"].endswith(
        "but 1 job raised in the period is open past target and will count as late when it closes."
    )


def test_two_campuses_are_not_named_when_a_third_holds_as_many_late_jobs_as_the_second():
    pairs = [{"key": "Electrical", "key_2": k, "label_2": name, "missed": n} for k, name, n in
             ((1, "Embu", 4), (2, "Mombasa", 2), (3, "Nairobi", 2))]

    found = quality._below_target([_row("Electrical", 2, 10), _row("Painting", 9, 10)], pairs)

    assert found["text"] == (
        "Electrical resolved 20% within target, against a target of 75%,"
        " the lowest of the sections with 10 or more resolved jobs."
    )
