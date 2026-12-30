"""
Service quality for management: requests, jobs resolved within target, late work
and ratings, by month, section and campus, with the sentences read first.

Every number comes from `metrics`, and is served as it is shown: a percentage
whole, a rating to one place. The page and both management downloads read `build`.
"""

from datetime import timedelta

from apps.org.models import Campus, Trade

from . import metrics, sections
from .words import compared, is_are, period_label, plural

# A section, a month or a period is judged on this many resolved jobs, so one
# late job in a quiet trade or month is not news.
JUDGED_FROM = 10


def _names(names) -> str:
    """ "A", "A and B", "A, B and C"."""
    return names[0] if len(names) == 1 else ", ".join(names[:-1]) + f" and {names[-1]}"


def _rows(qs, window, dimension, sums) -> list:
    """A row per trade or campus with requests in the window, or open late work now, the most requests first.

    `sums` is `metrics.cell_rating_sums`: (stars, ratings) by (trade id, campus id). `met`, `measurable` and
    `raised_late` (the period's jobs open past target now) are for the findings; `_served` takes them out.
    """
    model, side = (Trade, 0) if dimension == "trade" else (Campus, 1)
    period = {row["key"]: row for row in metrics.group(qs, window, [dimension])}
    live = {row["key"]: row for row in metrics.snapshot(qs, [dimension])}
    names = dict(model.objects.filter(pk__in={*period, *live}).values_list("pk", "name"))
    rows = []
    for key, name in names.items():
        row = period.get(key, {})
        rated = [cell for pair, cell in sums.items() if pair[side] == key]
        ratings = sum(count for _, count in rated)
        met, measurable = row.get("met", 0), row.get("measurable", 0)
        rows.append({
            "key": key,
            "label": name,
            "requests": row.get("total", 0),
            "resolved": row.get("settled", 0),
            "met": met,
            "measurable": measurable,
            "raised_late": row.get("overdue_raised", 0),
            "within_pct": metrics.whole_share(met, measurable),
            "open_late": live.get(key, {}).get("overdue", 0),
            "rating_avg": metrics.tenths(sum(stars for stars, _ in rated), ratings),
            "rating_count": ratings,
        })
    return sorted(rows, key=lambda r: (-r["requests"], r["label"]))


def _served(row) -> dict:
    """A row as the page shows it, without the counts only the sentences read."""
    return {k: v for k, v in row.items() if k not in ("met", "measurable", "raised_late")}


def _months(qs, window) -> list:
    """A row per month of the window, with its label: "July", "July 2026" when the period spans two years,
    or its dates when the window covers only part of it: "31 October"."""
    months = metrics.outcomes_by_month(qs, window)
    two_years = bool(months) and months[0]["month"].year != months[-1]["month"].year
    rows = []
    for month in months:
        start = month["month"]
        end = (start + timedelta(days=32)).replace(day=1) - timedelta(microseconds=1)
        part = {"from": max(start, window["from"]), "to": min(end, window["to"])}
        part["whole_months"] = part["from"] == start and part["to"] == end
        rows.append({
            "total": month["total"], "met": month["met"], "missed": month["missed"],
            "resolution_sla_pct": metrics.whole_share(month["met"], month["met"] + month["missed"]),
            "label": period_label(part, years=two_years),
        })
    return rows


def _open_late(n: int, jobs: str = "job{s} raised in the period") -> str:
    """ "5 jobs raised in the period are open past target": late, with no outcome yet, so in no share."""
    return f"{n} {jobs.format(s='' if n == 1 else 's')} {is_are(n)} open past target"


def _direction(now, before, months, previous_label, open_late, open_late_before=0) -> dict | None:
    """Whether resolved within target rose, fell or held against the period before, on enough resolved jobs each side.

    Jobs open past target are in no share until they close late, so nothing is compared while the period before
    has some, and no rise or hold is claimed while this one has.
    """
    if min(now["measurable"], before["measurable"]) < JUDGED_FROM:
        return None
    within, was = (metrics.whole_share(n["met"], n["measurable"]) for n in (now, before))
    if open_late_before:
        text = (f"Resolved within target is {within}%; {previous_label} cannot be set beside it yet, as "
                f"{_open_late(open_late_before, 'of its jobs')}")
        if open_late:
            text += f", and so {is_are(open_late)} {open_late} of this period's"
        return _finding("unsettled", f"{text}.")
    if open_late and within >= was:
        they_close = "it closes" if open_late == 1 else "they close"
        return _finding("unsettled", f"Resolved within target is {within}%, against {was}% in {previous_label}, "
                                     f"but {_open_late(open_late)} and will count as late when {they_close}.")
    if within == was:
        return _finding("steady", f"Resolved within target held at {within}%, as in {previous_label}.")
    rose = within > was
    text = f"Resolved within target {'rose' if rose else 'fell'} to {within}%, from {was}% in {previous_label}"
    text += _standout_month(months, rose)
    if open_late:
        text += f", and {_open_late(open_late)}"
    return _finding("improving" if rose else "slipping", f"{text}.")


def _standout_month(months, rose) -> str:
    """The best month of a rise, or the weakest of a fall, when one stands alone and every month can be judged."""
    worked = [m for m in months if m["met"] + m["missed"]]
    if len(worked) < 2 or any(m["met"] + m["missed"] < JUDGED_FROM for m in worked):
        return ""
    edge = (max if rose else min)(m["resolution_sla_pct"] for m in worked)
    picked = [m for m in worked if m["resolution_sla_pct"] == edge]
    if len(picked) > 1:
        return ""
    return f"; {picked[0]['label']} was the {'best' if rose else 'weakest'} month at {edge}%"


def _finding(kind, text) -> dict:
    return {"kind": kind, "text": text}


def _where_late(low, pairs) -> str:
    """Where a section's resolved-late jobs were: one campus, or two only when they hold more than half;
    nothing when the report covers one campus."""
    if len({p["key_2"] for p in pairs}) < 2:
        return ""
    late_at = sorted((p for p in pairs if p["key"] == low["key"] and p["missed"]), key=lambda p: (-p["missed"], p["label_2"]))
    if not late_at:
        return ""
    first, *others = late_at
    if not others:
        return f"; all its late jobs were at {first['label_2']}"
    half = sum(p["missed"] for p in late_at) / 2
    if first["missed"] > half:
        return f"; most late jobs were at {first['label_2']}"
    second, *rest = others
    # Two are named only when no third holds as many as the second.
    if first["missed"] + second["missed"] > half and not (rest and rest[0]["missed"] == second["missed"]):
        return f"; most late jobs were at {first['label_2']} and {second['label_2']}"
    return ""


def _below_target(trades, pairs) -> dict | None:
    """The lowest sections under target on enough resolved jobs, where their late jobs were, and how many more are
    open past target. No section is called on target while any judged one has jobs open past target."""
    judged = [r for r in trades if r["measurable"] >= JUDGED_FROM]
    if not judged:
        return None
    target, lowest = metrics.SLA_TARGET_PCT, min(r["within_pct"] for r in judged)
    if lowest >= target:
        if any(r["raised_late"] for r in judged):
            return None
        return _finding("on_target", f"Every section with {JUDGED_FROM} or more resolved jobs had at least "
                                     f"{target}% of them within target.")
    low = sorted((r for r in judged if r["within_pct"] == lowest), key=lambda r: r["label"])
    names, each = _names([r["label"] for r in low]), "" if len(low) == 1 else " each"
    text = f"{names}{each} resolved {lowest}% within target, against a target of {target}%"
    if len(low) < len(judged):
        # Lowest only of those judged: a smaller section can sit lower in the table.
        text += f", the lowest of the sections with {JUDGED_FROM} or more resolved jobs"
    if len(low) == 1:
        text += _where_late(low[0], pairs)
        if low[0]["raised_late"]:
            text += f"; {_open_late(low[0]['raised_late'], 'more of its jobs')}"
    return _finding("below_target", f"{text}.")


def _satisfaction(average, count, sums) -> dict | None:
    """The period's average rating, and the lowest-rated trades at one campus when they are under the line."""
    if not count:
        return None
    text = f"Ratings average {average:.1f} from {plural(count, 'rating')}."
    return _finding("satisfaction", f"{text}{_lowest_rated(sums)}")


def _lowest_rated(sums) -> str:
    enough = {pair: (metrics.tenths(total, n), n) for pair, (total, n) in sums.items() if n >= sections.ENOUGH}
    lowest = min((average for average, _ in enough.values()), default=None)
    if lowest is None or lowest >= sections.BELOW:
        return ""
    trades = dict(Trade.objects.values_list("pk", "name"))
    campuses = dict(Campus.objects.values_list("pk", "name"))
    low = sorted((f"{trades[t]} at {campuses[c]}", n) for (t, c), (average, n) in enough.items() if average == lowest)
    under = f"under the {sections.BELOW} line"
    if len(low) == 1:
        (name, ratings), = low
        which = "" if len(enough) == 1 else f", the lowest of any trade at a campus with {sections.ENOUGH} or more"
        return f" {name} averages {lowest:.1f} from {plural(ratings, 'rating')}{which}, {under}."
    which = "" if len(low) == len(enough) else ", the lowest"
    return f" {_names([name for name, _ in low])} each average {lowest:.1f}{which}, {under}."


def _unrated(rated: int, resolved: int) -> dict | None:
    """The share of the period's resolved jobs nobody has rated yet, as the card's rated share leaves it."""
    shown = metrics.whole_share(rated, resolved)
    if shown is None or shown >= 100:
        return None
    if shown == 0 and rated:
        return _finding("unrated", "Fewer than 1% of resolved jobs are rated.")
    return _finding("unrated", f"{100 - shown}% of resolved jobs are not yet rated.")


def build(qs, window: dict) -> dict:
    """Every figure on the Service quality tab, over `qs` (scoped, and narrowed to a campus or trade)."""
    previous = metrics.previous_window(window)
    label, previous_label = compared(window, previous)
    current, before = metrics.totals(qs, window), metrics.totals(qs, previous)
    months = _months(qs, window)
    # Like every figure on the page, ratings are of the jobs raised in the window.
    sums = metrics.cell_rating_sums(metrics.raised_in(qs, window))
    ratings = sum(count for _, count in sums.values())
    average = metrics.tenths(sum(stars for stars, _ in sums.values()), ratings)
    trades = _rows(qs, window, "trade", sums)
    findings = [
        _direction(current, before, months, previous_label, current["overdue_raised"], before["overdue_raised"]),
        _below_target(trades, metrics.group(qs, window, ["trade", "campus"])),
        _satisfaction(average, ratings, sums),
        # Of the jobs the Requests card calls resolved, so its count and the share rated speak of the same jobs.
        _unrated(current["settled_rated"], current["settled"]),
    ]
    return {
        "period_label": label,
        "previous_label": previous_label,
        "target_pct": metrics.SLA_TARGET_PCT,
        "cards": {
            **_cards(current, before),
            "late_median_seconds": metrics.lateness(qs, window),
            "overdue_oldest_seconds": metrics.oldest_overdue(qs),
            "rating_avg": average,
            "rating_count": ratings,
        },
        "months": months,
        "sections": [_served(r) for r in trades],
        "campuses": [_served(r) for r in _rows(qs, window, "campus", sums)],
        "findings": [f for f in findings if f] or _too_few(current["total"]),
    }


def _cards(current, before) -> dict:
    """The cards read straight off the period's totals and the period before's."""
    return {
        "requests": current["total"],
        "resolved": current["settled"],
        "open": current["open"],
        "met": current["met"],
        "measurable": current["measurable"],
        "within_pct": metrics.whole_share(current["met"], current["measurable"]),
        "within_pct_before": metrics.whole_share(before["met"], before["measurable"]),
        "late": current["missed"],
        "overdue": current["overdue"],
        "rated_pct": metrics.whole_share(current["settled_rated"], current["settled"]),
    }


def _too_few(requests) -> list:
    """What to say when there are requests but nothing can be judged yet."""
    if not requests:
        return []
    return [_finding("too_few", "Too few jobs were resolved to judge the period yet; "
                                f"each reading needs {JUDGED_FROM} or more.")]
