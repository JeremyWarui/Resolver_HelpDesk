"""Facilities and recurring issues: where the work keeps coming from, and what comes back.

Every number comes from `metrics`. A repeat is `metrics.repeats` at `overview.REPEAT_AT`.
"""

from collections import Counter

from apps.org.models import Facility, ServiceItem

from . import metrics
from .overview import REPEAT_AT
from .words import period_labels

# What a building's repeated fault suggests, by trade code. A trade the admin
# adds later falls back to a plain "inspect" line.
SUGGESTIONS = {
    "ELEC": "Electrical survey",
    "PLUMB": "Plumbing overhaul",
    "MAS": "Masonry and drainage works",
    "CARP": "Carpentry repairs or replacement",
    "PAINT": "Repaint",
}
# How many facilities the busiest list shows, how many cases, and how many months each facility's trend covers.
FACILITY_ROWS = 6
CASE_ROWS = 6
TREND_MONTHS = 4


def _most_first(row):
    """Sorts rows by their count, the most first, then by name."""
    return -row["total"], row["label"]


def _top_issue(by_issue, facility_id):
    """A facility's most frequent issue and its count; a tie goes by name."""
    issues = [r for r in by_issue if r["key"] == facility_id]
    top = min(issues, key=lambda r: (-r["total"], r["label_2"]))
    return {"name": top["label_2"], "count": top["total"]}


def _case(case, facility, issue) -> dict:
    return {
        "facility": facility.name,
        "campus": facility.campus.name,
        "location": case["location"],
        "issue": issue.label,
        "count": case["count"],
        "span": metrics.span_words(case["count"], case["days"]),
        "note": f"Suggested: {SUGGESTIONS.get(case['trade_code'], 'an inspection of the fixture').lower()}.",
    }


def _grid(cells) -> dict:
    """Jobs by trade and facility type, the busiest trade and type first, a tie by name."""
    trades, types, rows = Counter(), Counter(), {}
    for cell in cells:
        trade, kind, jobs = cell["label"], cell["label_2"], cell["total"]
        trades[trade] += jobs
        types[kind] += jobs
        rows.setdefault(trade, {})[kind] = jobs
    return {"types": _busiest_first(types), "rows": [{"trade": t, "jobs": rows[t]} for t in _busiest_first(trades)]}


def _busiest_first(counts):
    return sorted(counts, key=lambda name: (-counts[name], name))


def build(qs, window: dict) -> dict:
    """Every figure on the Facilities and recurring issues tab, over `qs` (scoped, and narrowed to a campus or trade)."""
    busiest = sorted(metrics.group(qs, window, ["facility"]), key=_most_first)
    issues_there = metrics.group(qs, window, ["facility", "service_item"])
    found = metrics.repeats(qs, window, REPEAT_AT)
    cases, shown = found["cases"][:CASE_ROWS], busiest[:FACILITY_ROWS]
    places = Facility.objects.select_related("campus", "facility_type").in_bulk(
        {r["key"] for r in shown} | {c["facility_id"] for c in cases}
    )
    issues = ServiceItem.objects.select_related("item").in_bulk({c["service_item_id"] for c in cases})
    trend = metrics.monthly_by(
        qs.filter(facility_id__in=[r["key"] for r in shown]), window["to"], TREND_MONTHS, "facility"
    )
    return {
        "period_label": period_labels(window)["period_label"],
        "cards": {
            "facilities_with_repeats": len(found["by_facility"]),
            "facilities_with_jobs": len(busiest),
            "repeat_pct": metrics.whole_share(len(found["ids"]), sum(r["total"] for r in busiest)),
            "busiest": _busiest(busiest, places),
            "issue": _most_frequent(qs, window, issues_there),
        },
        "facilities": [
            {
                "id": r["key"],
                "name": r["label"],
                "type": places[r["key"]].facility_type.name,
                "campus": places[r["key"]].campus.name,
                "jobs": r["total"],
                "issue": _top_issue(issues_there, r["key"]),
                "repeats": found["by_facility"].get(r["key"], 0),
                "trend": trend.get(r["key"], [0] * TREND_MONTHS),
            }
            for r in shown
        ],
        "trend_months": metrics.month_names(window["to"], TREND_MONTHS),
        "cases": [_case(c, places[c["facility_id"]], issues[c["service_item_id"]]) for c in cases],
        "case_count": len(found["cases"]),
        "grid": _grid(metrics.group(qs, window, ["trade", "facility_type"])),
    }


def _busiest(rows, places):
    if not rows:
        return None
    top = rows[0]
    return {"name": top["label"], "campus": places[top["key"]].campus.name, "jobs": top["total"]}


def _most_frequent(qs, window, issues_there):
    """The issue with the most jobs, and at how many facilities."""
    issues = metrics.group(qs, window, ["service_item"])
    if not issues:
        return None
    top = min(issues, key=_most_first)
    return {"name": top["label"], "jobs": top["total"],
            "facilities": sum(1 for r in issues_there if r["key_2"] == top["key"])}
