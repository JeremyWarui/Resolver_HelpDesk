"""
The Reports overview: the period's figures from `metrics`, arranged by section.
The dashboard and the snapshot read its tables too.
"""

from apps.common.roles import EVERY_CAMPUS_ROLES
from apps.org.models import Campus, Facility, ServiceItem

from . import insights, metrics
from .words import period_labels

# The same fault this many times at one place within `metrics.REPEAT_DAYS` is a pattern.
REPEAT_AT = 3


def build(qs, window: dict, role: str) -> dict:
    """Every section of the overview, over `qs` (already scoped and narrowed)."""
    trades = metrics.group(qs, window, ["trade"])
    # Only an HOS or HOD reads about a technician.
    technicians = [] if role in EVERY_CAMPUS_ROLES else metrics.group(qs, window, ["technician"])
    return {
        **period_labels(window),
        "target_pct": metrics.SLA_TARGET_PCT,
        "current": metrics.public(metrics.totals(qs, window)),
        "previous": metrics.before(qs, window),
        "insights": insights.build(
            qs, window, campuses=figure_table(qs, window, "campus"), trades=trades,
            cells=metrics.group(qs, window, ["campus", "trade"]),
            gaps=staffing_gaps(qs, Campus.objects.values_list("id", flat=True)),
            repeat=_repeat_at_busiest(qs, window), technicians=technicians,
        ),
        "trades": [
            {k: row[k] for k in ("key", "label", "total", "settled", "resolution_sla_pct", "rating_avg")}
            for row in trades
        ],
        "trend": metrics.trend(qs, window, window["bucket"]),
        "bottlenecks": metrics.bottlenecks(qs),
    }


def figure_table(qs, window: dict, dimension: str) -> list:
    """A row per campus or trade with work raised in the period or live now, by name."""
    period = {row["key"]: row for row in metrics.group(qs, window, [dimension])}
    live = {row["key"]: row for row in metrics.snapshot(qs, [dimension])}
    labels = {key: row["label"] for key, row in (live | period).items()}
    rows = []
    for key, label in labels.items():
        row, now = period.get(key, {}), live.get(key, {})
        rows.append({
            "key": key,
            "label": label,
            "total": row.get("total", 0),
            "settled": row.get("settled", 0),
            "open_now": now.get("open_now", 0),
            "overdue": now.get("overdue", 0),
            "at_hod": now.get("at_hod", 0),
            "resolution_sla_pct": row.get("resolution_sla_pct"),
            "resolution_seconds_avg": row.get("resolution_seconds_avg"),
            "rating_avg": row.get("rating_avg"),
        })
    return sorted(rows, key=lambda row: row["label"])


def staffing_gaps(qs, campus_ids) -> list:
    """Campus and trade pairs with live work and no technician to send, most open work first."""
    staffed = metrics.technicians_by(campus_ids, "campus_id", "trade_id")
    gaps = [
        {"campus": row["label"], "trade": row["label_2"], "open": row["open_now"]}
        for row in metrics.snapshot(qs, ["campus", "trade"])
        if (row["key"], row["key_2"]) not in staffed
    ]
    return sorted(gaps, key=lambda g: (-g["open"], g["campus"], g["trade"]))


def _repeat_at_busiest(qs, window):
    """The most repeated issue at the busiest facility with a repeat case, or None."""
    cases = metrics.repeats(qs, window, REPEAT_AT)["cases"]
    if not cases:
        return None
    places = Facility.objects.select_related("campus").in_bulk({case["facility_id"] for case in cases})
    jobs = {row["key"]: row["total"] for row in metrics.group(qs, window, ["facility"])}
    # Cases come most repeated first, so the first at a facility is the one it repeats most.
    case = min(cases, key=lambda c: (-jobs[c["facility_id"]], places[c["facility_id"]].name))
    place = places[case["facility_id"]]
    return {
        "facility": place.name, "campus": place.campus.name,
        "issue": ServiceItem.objects.select_related("item").get(pk=case["service_item_id"]).label,
        "span": metrics.span_words(case["count"], case["days"]),
    }
