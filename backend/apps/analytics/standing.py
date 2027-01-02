"""How each campus, section, technician, building, issue or priority stands: its live work now, and its last period.

Every table of figures in the app reads `rows`, so a number means the same wherever it shows.
"""

from django.db.models import Max

from apps.org.models import Campus, Trade

from . import metrics

# The days the dashboards' tables and the registers look back over.
DAYS = 30

LIVE = ("open_now", "waiting", "with_technician", "on_hold", "overdue")
PERIOD = ("total", "settled", "resolution_sla_pct", "resolution_seconds_avg", "rating_avg", "rating_count")
DIMENSIONS = ("campus", "trade", "technician", "facility", "service_item", "priority")

# Every campus and section has a row, the calm ones included; anything else, only once it has work.
_REGISTER = {"campus": Campus, "trade": Trade}


def rows(qs, window: dict, dimension: str) -> list:
    """A row per `dimension` over `qs` (already scoped): LIVE as of now, PERIOD over the window, by name."""
    period = {row["key"]: row for row in metrics.group(qs, window, [dimension])}
    live = {row["key"]: row for row in metrics.snapshot(qs, [dimension])}
    # A job nobody has belongs to no technician's row.
    names = {key: row["label"] for key, row in (live | period).items() if key is not None}
    if dimension in _REGISTER:
        names = dict(_REGISTER[dimension].objects.values_list("pk", "name"))
    found = [
        {
            "key": key,
            "label": name,
            **{k: live.get(key, {}).get(k, 0) for k in LIVE},
            **{k: period.get(key, {}).get(k, 0 if k in ("total", "settled", "rating_count") else None) for k in PERIOD},
        }
        for key, name in names.items()
    ]
    return sorted(found, key=lambda row: row["label"])


def facilities(qs, window: dict) -> list:
    """`rows` by building, each with its most reported issue in the window and its last ticket.

    A building whose tickets are all old and settled has a row too, for that last ticket.
    """
    found = {row["key"]: row for row in rows(qs, window, "facility")}
    top = top_issues(qs, window)
    last = qs.order_by().values("facility_id", "facility__name").annotate(last=Max("created_at"))
    calm = {k: None if k.endswith(("pct", "avg")) else 0 for k in LIVE + PERIOD}
    return sorted(
        (
            {
                "key": row["facility_id"], "label": row["facility__name"], **calm,
                **found.get(row["facility_id"], {}),
                "top_issue": top.get(row["facility_id"]),
                "last_raised_at": row["last"],
            }
            for row in last
        ),
        key=lambda row: row["label"],
    )


def top_issues(qs, window: dict) -> dict:
    """Each building's most reported issue in the window: {facility id: {name, count}}. A tie goes by name."""
    top = {}
    for row in metrics.group(qs, window, ["facility", "service_item"]):
        if not row["total"]:
            continue
        best = top.get(row["key"])
        if best is None or (-row["total"], row["label_2"]) < (-best["count"], best["name"]):
            top[row["key"]] = {"name": row["label_2"], "count": row["total"]}
    return top
