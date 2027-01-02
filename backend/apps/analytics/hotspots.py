"""Buildings and repeats: where the work keeps coming from, and what comes back."""

from collections import Counter

from apps.org.models import Facility, FacilityType, Trade

from . import metrics, notes, standing
from .words import period_label

BUILDING_ROWS = 8
REPEAT_ROWS = 6


def build(qs, window: dict) -> dict:
    """Every figure on the tab, over `qs` (scoped, and narrowed to a campus)."""
    buildings, issues = _most_raised(qs, window, "facility"), _most_raised(qs, window, "service_item")
    top, shown = standing.top_issues(qs, window), buildings[:BUILDING_ROWS]
    places = Facility.objects.select_related("campus").in_bulk([b["key"] for b in shown])
    repeats = notes.repeats(qs, window)
    busiest = _first(buildings)
    if busiest:
        busiest["campus"] = places[buildings[0]["key"]].campus.name
    return {
        "period_label": period_label(window),
        "with_repeats": len({r["facility"] for r in repeats}),
        "with_tickets": len(buildings),
        "busiest": busiest,
        "most_reported": _first(issues),
        "buildings": [
            {"id": b["key"], "name": b["label"], "campus": places[b["key"]].campus.name,
             "tickets": b["total"], "top_issue": top[b["key"]]}
            for b in shown
        ],
        "repeats": repeats[:REPEAT_ROWS],
        "grid": _grid(qs, window),
    }


def _most_raised(qs, window, dimension) -> list:
    """A row for each with a ticket raised in the window, the most first."""
    rows = [row for row in metrics.group(qs, window, [dimension]) if row["total"]]
    return sorted(rows, key=lambda row: (-row["total"], row["label"]))


def _first(rows):
    return {"name": rows[0]["label"], "count": rows[0]["total"]} if rows else None


def _grid(qs, window) -> dict:
    """Tickets by section and building type: a count for every pair, none being 0."""
    jobs = Counter()
    for cell in metrics.group(qs, window, ["trade", "facility_type"]):
        jobs[cell["key"], cell["key_2"]] += cell["total"]
    types = list(FacilityType.objects.order_by("name"))
    return {
        "types": [t.name for t in types],
        "rows": [
            {"trade": trade.name, "counts": [jobs[trade.pk, t.pk] for t in types]}
            for trade in Trade.objects.order_by("name")
        ],
    }
