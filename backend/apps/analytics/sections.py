"""Ratings by section and campus, and the limits a rating is judged by."""

from apps.accounts.models import TechnicianTrade
from apps.org.models import Campus, Trade

from . import metrics

# The lowest average the snapshot calls on track.
BELOW = 3.8
# An average is judged only once it rests on this many ratings.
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


def grid(rated) -> dict:
    """Each section's average at each campus and over them all, from a set of rated tickets."""
    sums = metrics.cell_rating_sums(rated)
    campuses = list(Campus.objects.order_by("name"))
    rows = []
    for trade in Trade.objects.order_by("name"):
        cells = [sums.get((trade.pk, c.pk), (0, 0)) for c in campuses]
        rows.append({
            "trade": trade.name,
            "cells": [_average(*cell) for cell in cells],
            "all": _average(sum(stars for stars, _ in cells), sum(count for _, count in cells)),
        })
    return {"campuses": [c.name for c in campuses], "rows": rows}


def _average(stars, count) -> dict:
    return {"average": metrics.tenths(stars, count), "count": count}
