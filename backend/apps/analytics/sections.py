"""
Ratings by section and campus, for the administration: where the work is rated
well and where it is not, and the technicians under the line.

A section is a trade at a campus. Every number comes from `metrics`; this
module only arranges them.
"""

from apps.accounts.models import TechnicianTrade
from apps.org.models import Campus, Trade

from . import metrics
from .words import period_label

# A technician averaging under this is listed by name.
BELOW = 3.8
# A section's average is coloured, and can be named best or needing attention,
# only once it rests on this many ratings.
ENOUGH = 5


def technician_labels(ids) -> dict:
    """Each technician's trades, by name, and home campus: {id: (trades, campus)}."""
    links = TechnicianTrade.objects.filter(user_id__in=ids).select_related("trade", "user__campus").order_by("trade__name")
    trades, campuses = {}, {}
    for link in links:
        # A dict keeps each trade once, in order.
        trades.setdefault(link.user_id, {})[link.trade.name] = True
        campuses[link.user_id] = link.user.campus.name if link.user.campus else ""
    return {user_id: (", ".join(names), campuses[user_id]) for user_id, names in trades.items()}


def _low_technicians(rated) -> list:
    """The technicians averaging under BELOW, lowest first."""
    low = sorted((t for t in metrics.technician_ratings(rated) if t["average"] < BELOW), key=lambda t: t["average"])
    labels = technician_labels([t["id"] for t in low])
    rows = []
    for technician in low:
        trade, campus = labels.get(technician["id"], ("", ""))
        rows.append({
            **{k: technician[k] for k in ("id", "full_name", "count", "average", "low")},
            "trade": trade, "campus": campus,
        })
    return rows


def build(qs, window) -> dict:
    """The page over `qs`, the caller's reporting scope; ratings are read by when they were given."""
    rated = metrics.rated_in(qs, window)
    overall = metrics.ratings(rated)
    sums = metrics.cell_rating_sums(rated)
    campuses = list(Campus.objects.order_by("name"))
    trades = list(Trade.objects.order_by("name"))
    rows = [_trade_row(trade, [sums.get((trade.pk, c.pk)) for c in campuses]) for trade in trades]
    waiting = metrics.waiting_for_rating(qs)
    return {
        "period_label": period_label(window),
        "average": overall["average"],
        "count": overall["count"],
        "best": _best_trade(rows),
        "worst": _worst_section(sums, trades, campuses),
        "waiting": {"count": waiting["count"], "campuses": waiting["campuses"]},
        "campuses": [{"id": c.pk, "name": c.name} for c in campuses],
        "rows": rows,
        "below": BELOW,
        "enough": ENOUGH,
        "low_technicians": _low_technicians(rated),
    }


def _average(total, count):
    return round(total / count, 2) if count else None


def _trade_row(trade, cells) -> dict:
    """A trade's average over all campuses and at each; `cells` is a (stars, ratings) per campus, None for none."""
    total = sum(cell[0] for cell in cells if cell)
    count = sum(cell[1] for cell in cells if cell)
    return {
        "trade": {"id": trade.pk, "name": trade.name, "code": trade.code},
        "cells": [{"average": _average(*cell), "count": cell[1]} if cell else None for cell in cells],
        "average": _average(total, count),
        "count": count,
    }


def _best_trade(rows):
    graded = [row for row in rows if row["count"] >= ENOUGH]
    if not graded:
        return None
    best = max(graded, key=lambda row: row["average"])
    return {"trade": best["trade"]["name"], "average": best["average"]}


def _worst_section(sums, trades, campuses):
    graded = {key: total / count for key, (total, count) in sums.items() if count >= ENOUGH}
    if not graded:
        return None
    key = min(graded, key=graded.get)
    return {
        "trade": next(t.name for t in trades if t.pk == key[0]),
        "campus": next(c.name for c in campuses if c.pk == key[1]),
        "average": _average(*sums[key]),
        "count": sums[key][1],
    }
