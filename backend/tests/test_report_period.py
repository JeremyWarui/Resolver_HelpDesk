"""Report periods: Kenya's financial year and its quarters."""

from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from django.utils import timezone

from apps.analytics import metrics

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
    window = metrics.resolve_window({"fy": "2026", "quarter": "2"})

    assert (window["from"], window["to"]) == (eat(2026, 10, 1), NOW)
    assert window["period"] == {
        "fy": 2026, "quarter": 2, "from": eat(2026, 10, 1), "to": eat(2027, 1, 1) - END,
    }
