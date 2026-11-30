"""
Ratings by section and campus, for the administration: where the work is rated
well and where it is not, and the technicians under the line.

A section is a trade at a campus. Every number comes from `metrics`; this
module only arranges them.
"""

from django.db.models import Q
from django.utils import timezone

from apps.accounts.models import TechnicianTrade
from apps.org.models import Campus, Trade

from . import metrics

# A technician averaging under this is listed by name.
BELOW = 3.8
# A section's average is coloured, and can be named best or needing attention,
# only once it rests on this many ratings.
ENOUGH = 5


def period_label(window) -> str:
    """The months the window covers, in Kenyan time: "July to September"."""
    span = window.get("period") or window
    start = timezone.localtime(span["from"], metrics.REPORT_TZ)
    end = timezone.localtime(span["to"], metrics.REPORT_TZ)
    return f"{start:%B}" if (start.year, start.month) == (end.year, end.month) else f"{start:%B} to {end:%B}"


def _weighted(pairs):
    """The average over (average, count) pairs, weighted by count; None with no ratings."""
    total = sum(count for _, count in pairs)
    return round(sum(avg * count for avg, count in pairs) / total, 2) if total else None


def technician_labels(ids) -> dict:
    """Each technician's trades, by name, and home campus: {id: (trades, campus)}."""
    labels = {}
    links = TechnicianTrade.objects.filter(user_id__in=ids).select_related("trade", "user__campus").order_by("trade__name")
    for link in links:
        trades, _ = labels.get(link.user_id, ([], None))
        if link.trade.name not in trades:
            trades.append(link.trade.name)
        labels[link.user_id] = (trades, link.user.campus.name if link.user.campus else "")
    return {uid: (", ".join(trades), campus) for uid, (trades, campus) in labels.items()}


def build(qs, window) -> dict:
    """The page over `qs`, the caller's reporting scope; ratings are read by when they were given."""
    rated = metrics.rated_in(qs, window)
    overall = metrics.ratings(rated)
    cells = metrics.cell_ratings(rated)
    campuses = list(Campus.objects.order_by("name"))
    rated_trades = {trade_id for trade_id, _ in cells}
    trades = Trade.objects.filter(Q(is_active=True) | Q(pk__in=rated_trades)).order_by("name")

    rows = []
    for trade in trades:
        here = [cells.get((trade.pk, c.pk)) for c in campuses]
        rows.append({
            "trade": {"id": trade.pk, "name": trade.name, "code": trade.code},
            "cells": [{"average": round(cell[0], 2), "count": cell[1]} if cell else None for cell in here],
            "average": _weighted([cell for cell in here if cell]),
            "count": sum(cell[1] for cell in here if cell),
        })

    named = {c.pk: c.name for c in campuses}
    by_name = {t.pk: t.name for t in trades}
    graded = [r for r in rows if r["count"] >= ENOUGH]
    best = max(graded, key=lambda r: r["average"], default=None)
    worst = min(
        ((key, cell) for key, cell in cells.items() if cell[1] >= ENOUGH), key=lambda item: item[1][0], default=None
    )

    technicians = [t for t in metrics.technician_ratings(rated) if t["average"] < BELOW]
    labels = technician_labels([t["id"] for t in technicians])
    low = [
        {**t, "trade": labels.get(t["id"], ("", ""))[0], "campus": labels.get(t["id"], ("", ""))[1]}
        for t in sorted(technicians, key=lambda t: t["average"])
    ]
    for row in low:
        del row["stars"]

    waiting = metrics.waiting_for_rating(qs)
    return {
        "period_label": period_label(window),
        "average": overall["average"],
        "count": overall["count"],
        "best": {"trade": best["trade"]["name"], "average": best["average"]} if best else None,
        "worst": (
            {"trade": by_name[worst[0][0]], "campus": named[worst[0][1]],
             "average": round(worst[1][0], 2), "count": worst[1][1]}
            if worst else None
        ),
        "waiting": {"count": waiting["count"], "campuses": waiting["campuses"]},
        "campuses": [{"id": c.pk, "name": c.name} for c in campuses],
        "rows": rows,
        "below": BELOW,
        "enough": ENOUGH,
        "low_technicians": low,
    }
