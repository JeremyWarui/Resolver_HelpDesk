"""
The sections nobody covers. A technician sees a ticket only where the campus and the section both match, so a
pair with no technician is work a requester can report that no one will ever see.
"""

from apps.org.models import Campus, Trade

from . import metrics


def gaps(qs, campus_ids) -> list:
    """Every campus and section pair with no working technician, and its open work in `qs`, the most first."""
    staffed = metrics.technicians_by(campus_ids, "campus_id", "trade_id")
    open_work = {(row["key"], row["key_2"]): row["open_now"] for row in metrics.snapshot(qs, ["campus", "trade"])}
    trades = list(Trade.objects.all())
    found = [
        {"campus_id": c.pk, "campus": c.name, "trade_id": t.pk, "trade": t.name, "open": open_work.get((c.pk, t.pk), 0)}
        for c in Campus.objects.filter(pk__in=campus_ids)
        for t in trades
        if (c.pk, t.pk) not in staffed
    ]
    return sorted(found, key=lambda g: (-g["open"], g["campus"], g["trade"]))
