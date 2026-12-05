"""Report periods: Kenya's financial year and its quarters, and the trail's movement over a period."""

from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from django.urls import reverse
from django.utils import timezone

from apps.analytics import metrics
from apps.analytics.export import period_words
from apps.tickets.lifecycle import assign_ticket, transition_status
from apps.tickets.models import Ticket, TicketLog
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


@pytest.mark.parametrize(
    "window, start",
    [
        ({"from": eat(2026, 10, 1), "to": NOW, "bucket": "day",
          "period": {"fy": 2026, "quarter": 2, "from": eat(2026, 10, 1), "to": eat(2027, 1, 1) - END}},
         eat(2026, 7, 1)),
        ({"from": eat(2026, 10, 26), "to": NOW, "bucket": "day"}, eat(2026, 7, 1)),
        ({"from": eat(2026, 2, 1), "to": eat(2026, 3, 1), "bucket": "day"}, eat(2025, 7, 1)),
    ],
)
def test_the_year_to_date_starts_on_the_first_of_july_before_the_period_ends(window, start):
    year = metrics.fy_to_date(window)
    assert (year["from"], year["to"]) == (start, window["to"])


def test_the_api_reads_a_quarter(api, manager, requester, nrb, electrical, priorities):
    now = timezone.now()
    fy = metrics.fy_of(now)
    local_month = timezone.localtime(now, EAT).month
    quarter = (local_month - metrics.FY_START_MONTH) % 12 // 3 + 1
    start, _ = metrics.fy_bounds(fy, quarter)
    inside = factories.make_ticket(requester, nrb, electrical)
    before = factories.make_ticket(requester, nrb, electrical)
    Ticket.objects.filter(pk=before.pk).update(created_at=start - timedelta(minutes=1))

    api.force_authenticate(manager)
    totals = api.get(reverse("analytics:analytics"), {"fy": fy, "quarter": quarter}).json()["totals"]

    assert totals["total"] == 1
    assert inside.created_at >= start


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


# ─── What moved in a period ─────────────────────────────────────────────────


def test_movement_counts_the_trail_in_the_window_whenever_the_ticket_was_raised(
    nrb_electrical_ticket, msa_electrical_ticket, nrb_electrician, msa_electrician, nrb_hos, msa_hos, requester,
):
    from apps.tickets.scope import reporting_ticket_qs

    ticket = factories.age_ticket(nrb_electrical_ticket, days=200)
    assign_ticket(ticket, nrb_electrician, nrb_hos)
    for status in ("in_progress", "resolved"):
        transition_status(ticket, status, nrb_electrician)
    TicketLog.objects.create(ticket=ticket, event_type="escalated", from_value="hos", to_value="hod")
    # Before the window, and at a campus out of the HOS's scope: neither counts.
    stale = TicketLog.objects.create(ticket=ticket, event_type="reopened")
    TicketLog.objects.filter(pk=stale.pk).update(created_at=timezone.now() - timedelta(days=60))
    assign_ticket(msa_electrical_ticket, msa_electrician, msa_hos)

    window = metrics.resolve_window({"days": "30"})
    moved = metrics.movement(reporting_ticket_qs(nrb_hos, "hos"), window)

    assert moved == {
        "assigned": 1, "reassigned": 0, "resolved": 1, "reopened": 0, "closed": 0,
        "escalated_hos": 0, "escalated_hod": 1,
    }
