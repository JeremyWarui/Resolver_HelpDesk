"""Report periods: Kenya's financial year and its quarters."""

from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from django.urls import reverse
from django.utils import timezone

from apps.analytics import metrics
from apps.analytics.report_data import period_words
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


def test_the_financial_period_wins_over_days_and_dates(frozen):
    window = metrics.resolve_window({
        "fy": "2026", "quarter": "1", "days": "7",
        "date_from": "2026-11-01T00:00:00+03:00", "date_to": "2026-11-02T00:00:00+03:00",
    })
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
    assert (window["from"], window["to"]) == (NOW - timedelta(days=metrics.DEFAULT_DAYS), NOW)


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


def test_any_other_period_is_named_by_its_dates(frozen):
    words = period_words(metrics.resolve_window({"days": "30"}), timezone.now())
    assert (words["kind"], words["title"], words["slug"]) == (
        "range", "26 October 2026 to 25 November 2026", "2026-10-26-to-2026-11-25",
    )
