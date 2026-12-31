"""Report periods: Kenya's financial year and its quarters."""

from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from django.urls import reverse
from django.utils import timezone

from apps.analytics import metrics
from apps.analytics.report_data import period_words
from apps.analytics.words import period_labels
from apps.tickets.models import Ticket
from tests import factories

EAT = ZoneInfo("Africa/Nairobi")
# A Wednesday in the second quarter of 2026/27.
NOW = datetime(2026, 11, 25, 12, 0, tzinfo=EAT)
END = timedelta(microseconds=1)


@pytest.fixture
def frozen(monkeypatch):
    monkeypatch.setattr(timezone, "now", lambda: NOW)
    return NOW


def eat(*parts):
    return datetime(*parts, tzinfo=EAT)


# ─── The financial year ─────────────────────────────────────────────────────


@pytest.mark.parametrize(
    "moment, fy",
    [
        (eat(2026, 7, 1, 0, 30), 2026),
        # 21:30 UTC on 30 June is already 1 July in Nairobi.
        (datetime(2026, 6, 30, 21, 30, tzinfo=ZoneInfo("UTC")), 2026),
        (eat(2026, 6, 30, 23, 59), 2025),
        (eat(2027, 3, 31, 12, 0), 2026),
    ],
)
def test_a_moment_belongs_to_the_financial_year_it_falls_in_in_kenya(moment, fy):
    assert metrics.fy_of(moment) == fy


def test_the_four_quarters_cover_the_year_without_a_gap():
    quarters = [metrics.fy_bounds(2025, q) for q in (1, 2, 3, 4)]
    assert [start for start, _ in quarters] == [
        eat(2025, 7, 1), eat(2025, 10, 1), eat(2026, 1, 1), eat(2026, 4, 1),
    ]
    assert quarters[-1][1] == eat(2026, 7, 1) - END
    for (_, end), (start, _) in zip(quarters, quarters[1:]):
        assert start - end == END
    assert metrics.fy_bounds(2025) == (quarters[0][0], quarters[-1][1])


def test_a_running_quarter_counts_up_to_now_and_keeps_its_full_span(frozen):
    window = metrics.resolve_window({"fy": "2026", "quarter": "2", "bucket": "week"})

    assert (window["from"], window["to"], window["bucket"]) == (eat(2026, 10, 1), NOW, "week")
    assert window["period"] == {
        "fy": 2026, "quarter": 2, "from": eat(2026, 10, 1), "to": eat(2027, 1, 1) - END,
    }


def test_a_finished_year_runs_to_its_last_instant(frozen):
    window = metrics.resolve_window({"fy": "2025"})

    assert (window["from"], window["to"]) == (eat(2025, 7, 1), eat(2026, 7, 1) - END)
    assert window["period"]["quarter"] is None


def test_the_financial_period_wins_over_days(frozen):
    window = metrics.resolve_window({"fy": "2026", "quarter": "1", "days": "7"})
    assert (window["from"], window["to"]) == (eat(2026, 7, 1), eat(2026, 10, 1) - END)


@pytest.mark.parametrize(
    "params",
    [
        {"fy": "abc"},
        {"fy": ""},
        {"fy": "-1"},
        {"fy": "1999"},
        {"fy": "2027"},  # not started
        {"fy": "2026", "quarter": "3"},  # starts in January
        {"fy": "2026", "quarter": "5"},
        {"fy": "2026", "quarter": "0"},
        {"fy": "2026", "quarter": "x"},
        {"quarter": "2"},
    ],
)
def test_a_bad_financial_period_falls_back_to_the_default_window(frozen, params):
    window = metrics.resolve_window(params)

    assert "period" not in window
    assert (window["from"], window["to"]) == (datetime(2026, 10, 27, tzinfo=metrics.REPORT_TZ), NOW)


def test_the_api_reads_a_quarter(api, manager, requester, nrb, electrical, priorities):
    fy = metrics.fy_of(timezone.now()) - 1
    start, end = metrics.fy_bounds(fy, 2)
    for moment in (start, end, start - END, end + END, None):
        ticket = factories.make_ticket(requester, nrb, electrical)
        if moment:
            Ticket.objects.filter(pk=ticket.pk).update(created_at=moment)

    api.force_authenticate(manager)
    totals = api.get(reverse("analytics:analytics"), {"fy": fy, "quarter": 2}).json()["totals"]

    # Raised on its first and last instant; not just before or after, and not now.
    assert totals["total"] == 2


# ─── How a report names its period ──────────────────────────────────────────


def test_a_quarter_is_named_as_the_financial_year_names_it(frozen):
    words = period_words(metrics.resolve_window({"fy": "2026", "quarter": "2"}), timezone.now())
    assert words == {
        "kind": "quarter",
        "title": "Financial Year 2026/27, Quarter 2 (1 October 2026 to 31 December 2026)",
        "short": "FY 2026/27 Q2",
        "slug": "fy2026-27-q2",
        "running": True,
    }


def test_a_finished_year_is_named_and_no_longer_running(frozen):
    words = period_words(metrics.resolve_window({"fy": "2025"}), timezone.now())
    assert (words["kind"], words["title"], words["short"], words["running"]) == (
        "year", "Financial Year 2025/26 (1 July 2025 to 30 June 2026)", "FY 2025/26", False,
    )


def test_the_last_days_and_those_before_share_no_date(frozen):
    assert period_labels(metrics.resolve_window({"days": "7"})) == {
        "period_label": "19 to 25 November", "previous_label": "12 to 18 November up to 12:00",
    }


@pytest.mark.parametrize("days", [1, 7, 90])
@pytest.mark.parametrize("now", [eat(2026, 11, 25, 0, 5), eat(2026, 11, 25, 9), eat(2026, 11, 25, 23, 59)])
def test_the_days_before_run_from_midnight_to_the_same_hour(days, now):
    window = {**metrics.last_days(days, now), "bucket": "day"}
    before = metrics.previous_window(window)

    assert (before["from"], before["to"]) == (window["from"] - timedelta(days=days), now - timedelta(days=days))


@pytest.mark.parametrize(
    "now, labels",
    [
        (eat(2027, 1, 1, 9), ("26 December 2026 to 1 January 2027", "19 to 25 December 2026 up to 09:00")),
        (eat(2027, 1, 8, 9), ("2 to 8 January 2027", "26 December 2026 to 1 January 2027 up to 09:00")),
        (eat(2027, 1, 14, 9), ("8 to 14 January", "1 to 7 January up to 09:00")),
    ],
)
def test_both_periods_say_their_years_when_either_side_leaves_the_year(now, labels):
    window = {**metrics.last_days(7, now), "bucket": "day"}
    assert tuple(period_labels(window).values()) == labels


def test_a_quarter_still_running_is_set_against_the_last_up_to_the_same_time_and_a_finished_one_against_it_whole(frozen):
    running, finished = (period_labels(metrics.resolve_window({"fy": "2026", "quarter": q}))["previous_label"] for q in "21")

    assert running.endswith(" up to 12:00") and finished == "April to June 2026"


def test_today_is_named_by_its_one_date(frozen):
    words = period_words(metrics.resolve_window({"days": "1"}), timezone.now())
    assert (words["title"], words["slug"]) == ("25 November 2026", "2026-11-25")


def test_any_other_period_is_named_by_its_dates(frozen):
    words = period_words(metrics.resolve_window({"days": "30"}), timezone.now())
    assert (words["kind"], words["title"], words["slug"]) == (
        "range", "27 October 2026 to 25 November 2026", "2026-10-27-to-2026-11-25",
    )
