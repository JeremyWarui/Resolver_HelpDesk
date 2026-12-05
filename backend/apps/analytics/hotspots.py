"""
Facilities and recurring issues for management (M2): where the work keeps
coming from, the same issue at the same place again and again, and the jobs
by kind of work and facility type.

Nothing here counts tickets itself; every number comes from `metrics`. A case
takes A2's count (`overview.REPEAT_AT`) and its suggestion per trade
(`overview.SUGGESTIONS`), but is stricter than A2's flag: the same place inside
the facility, within `metrics.REPEAT_DAYS`, where A2 counts an issue across a building over
the whole period.
"""

from apps.facilities.models import Facility
from apps.org.models import ServiceItem

from . import metrics
from .overview import REPEAT_AT, SUGGESTIONS
from .sections import period_label

# How many facilities the busiest list shows, how many cases, and how many months each facility's trend covers.
FACILITY_ROWS = 6
CASE_ROWS = 6
TREND_MONTHS = 4


def _top_issue(by_item, facility_id):
    """A facility's most frequent issue and its count; a tie goes by name."""
    items = [r for r in by_item if r["key"] == facility_id]
    top = min(items, key=lambda r: (-r["total"], r["label_2"]), default=None)
    return {"name": top["label_2"], "count": top["total"]} if top else None


def _span(count: int, days: int) -> str:
    """ "5 times in 74 days", "3 times in 1 day", "3 times on one day"."""
    return f"{count} times on one day" if days == 0 else f"{count} times in {days} day{'' if days == 1 else 's'}"


def _case(case, facilities, items) -> dict:
    facility = facilities[case["facility_id"]]
    return {
        "facility": facility.name,
        "campus": facility.campus.name,
        "location": case["location"],
        "issue": items[case["service_item_id"]],
        "count": case["count"],
        "span": _span(case["count"], case["days"]),
        "note": f"Suggested: {SUGGESTIONS.get(case['trade_code'], 'an inspection of the fixture').lower()}.",
    }


def _grid(cells) -> dict:
    """Jobs by trade and facility type, the busiest trade and type first, a tie by name."""
    by_trade, by_type = {}, {}
    for c in cells:
        if c["label_2"]:
            by_trade[c["label"]] = by_trade.get(c["label"], 0) + c["total"]
            by_type[c["label_2"]] = by_type.get(c["label_2"], 0) + c["total"]
    busiest = lambda totals: sorted(totals, key=lambda name: (-totals[name], name))  # noqa: E731
    return {
        "types": busiest(by_type),
        "rows": [{"trade": t, "jobs": {c["label_2"]: c["total"] for c in cells if c["label"] == t and c["label_2"]}}
                 for t in busiest(by_trade)],
    }


def build(qs, window: dict, facility_rows: int | None = FACILITY_ROWS, case_rows: int | None = CASE_ROWS) -> dict:
    """Every figure on the Facilities and recurring issues tab, over `qs` (scoped, and narrowed to a campus or trade).

    The page shows the busiest `facility_rows` and the first `case_rows` cases; the downloads pass None for all."""
    by_facility = sorted(
        (r for r in metrics.group(qs, window, ["facility"]) if r["key"] is not None),
        key=lambda r: (-r["total"], r["label"]),
    )
    by_item = metrics.group(qs, window, ["facility", "service_item"])
    by_issue = sorted(metrics.group(qs, window, ["service_item"]), key=lambda r: (-r["total"], r["label"]))
    found = metrics.repeats(qs, window, REPEAT_AT)
    repeat_at = found["by_facility"]
    cases = found["cases"][:case_rows]
    shown = [r["key"] for r in by_facility[:facility_rows]]
    facilities = Facility.objects.select_related("campus", "facility_type").in_bulk(
        set(shown) | {c["facility_id"] for c in cases}
    )
    items = {p.pk: p.label for p in ServiceItem.objects.select_related("item").filter(pk__in={c["service_item_id"] for c in cases})}
    trend = metrics.monthly_by(qs.filter(facility_id__in=shown), window["to"], TREND_MONTHS, "facility")
    jobs = sum(r["total"] for r in by_facility)
    busiest = by_facility[0] if by_facility else None
    issue = by_issue[0] if by_issue else None
    grid = metrics.group(qs, window, ["trade", "facility_type"])

    return {
        "period_label": period_label(window),
        "cards": {
            "facilities_with_repeats": len(repeat_at),
            "facilities_with_jobs": len(by_facility),
            "repeat_pct": metrics.whole_share(len(found["ids"]), jobs),
            "busiest": {"name": busiest["label"], "campus": facilities[busiest["key"]].campus.name, "jobs": busiest["total"]}
            if busiest else None,
            "issue": {"name": issue["label"], "jobs": issue["total"],
                      "facilities": len({r["key"] for r in by_item if r["key_2"] == issue["key"] and r["key"] is not None})}
            if issue else None,
        },
        "facilities": [
            {
                "id": r["key"],
                "name": r["label"],
                "type": facilities[r["key"]].facility_type.name,
                "campus": facilities[r["key"]].campus.name,
                "jobs": r["total"],
                "issue": _top_issue(by_item, r["key"]),
                "repeats": repeat_at.get(r["key"], 0),
                "trend": trend.get(r["key"], [0] * TREND_MONTHS),
            }
            for r in by_facility[:facility_rows]
        ],
        "trend_months": metrics.month_names(window["to"], TREND_MONTHS),
        "cases": [_case(c, facilities, items) for c in cases],
        "case_count": len(found["cases"]),
        "grid": _grid(grid),
    }
