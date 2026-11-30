"""
Service quality for management (M1): requests, how many were resolved within
target and how late the rest were, what is open past target now, satisfaction,
month by month and by section or campus, and the plain sentences management
reads first.

Nothing here counts tickets itself; every number comes from `metrics`. The page
and both management downloads read `build`, so they say the same things. Every
figure is served as it is shown, a percentage whole and a rating to one place,
each rounded once from its exact counts (`metrics.whole_share`, `metrics.tenths`),
and every sentence judges the figure it prints.
"""

import math

from datetime import timedelta

from django.utils import timezone

from apps.org.models import Campus, Trade

from . import metrics, sections
from .sections import compared, period_label

# Whose Reports page this is: the two roles that read every campus.
QUALITY_ROLES = ("admin", "manager")
# A section, a month or a period is judged on this many resolved jobs, so one
# late job in a quiet trade or month is not news.
JUDGED_FROM = 10


def whole(value: float) -> int:
    """A measure to the nearest whole, halves up, as the page's Math.round does."""
    return math.floor(value + 0.5)


def _ratings(count) -> str:
    return f"{count} rating{'' if count == 1 else 's'}"


def _names(names) -> str:
    """ "A", "A and B", "A, B and C"."""
    return names[0] if len(names) == 1 else ", ".join(names[:-1]) + f" and {names[-1]}"


def _rows(qs, window, dimension, sums) -> list:
    """A row per trade or campus with requests in the window, or open late work now.

    `met`, `measurable` and `raised_late` (its period's jobs open past target now) stay on the server,
    for the sentences to judge with."""
    period = {row["key"]: row for row in metrics.group(qs, window, [dimension])}
    live = {row["key"]: row for row in metrics.snapshot(qs, [dimension])}
    attained = metrics.attainment_by(qs, window, dimension)
    raised_late = metrics.overdue_raised_by(qs, window, [dimension])
    at = 0 if dimension == "trade" else 1
    keys = list(dict.fromkeys([*period, *live, *(pair[at] for pair in sums)]))
    model = Trade if dimension == "trade" else Campus
    names = dict(model.objects.filter(pk__in=keys).values_list("pk", "name"))
    rows = []
    for key in sorted(keys, key=lambda k: (-period.get(k, {}).get("total", 0), names.get(k) or "")):
        row, now = period.get(key, {}), live.get(key, {})
        met, measurable = attained.get(key, (0, 0))
        stars = [cell for pair, cell in sums.items() if pair[at] == key]
        count = sum(n for _, n in stars)
        rows.append({
            "key": key,
            "label": names.get(key) or row.get("label") or now.get("label"),
            "requests": row.get("total", 0),
            "resolved": row.get("settled", 0),
            "met": met,
            "measurable": measurable,
            "raised_late": raised_late.get(key, 0),
            "within_pct": metrics.whole_share(met, measurable),
            "open_late": now.get("overdue", 0),
            "rating_avg": metrics.tenths(sum(t for t, _ in stars), count),
            "rating_count": count,
        })
    return rows


def _served(row) -> dict:
    """A row as the page shows it, without the counts only the sentences read."""
    return {k: v for k, v in row.items() if k not in ("met", "measurable", "raised_late")}


def _month_labels(months, window) -> list:
    """Each month with its label: "July", "July 2026" when the period spans two years, or its dates
    when the window covers only part of it: "31 October"."""
    if not months:
        return months
    spans = months[0]["month"].year != months[-1]["month"].year
    labelled = []
    for m in months:
        start = m["month"]
        end = (start + timedelta(days=32)).replace(day=1) - timedelta(microseconds=1)
        part = {"from": max(start, window["from"]), "to": min(end, window["to"])}
        whole = part["from"] == start and part["to"] == end
        label = timezone.localtime(start, metrics.REPORT_TZ).strftime("%B %Y" if spans else "%B") if whole else period_label(part, years=spans)
        labelled.append(m | {"label": label})
    return labelled


def _open_late(n: int, jobs: str = "job{s} raised in the period") -> str:
    """ "5 jobs raised in the period are open past target": late, with no outcome yet, so in no share."""
    return f"{n} {jobs.format(s='' if n == 1 else 's')} {'is' if n == 1 else 'are'} open past target"


def _direction(now, before, months, previous_label, open_late, open_late_before=0) -> dict | None:
    """Whether resolved within target rose, fell or held against the period before, on enough resolved jobs each
    side. Nothing is compared while the period before has jobs open past target, as its share would flatter it;
    a rise or a hold is not claimed while this period's own jobs are open past target: they can only finish late,
    and no share counts them until they do."""
    if min(now["measurable"], before["measurable"]) < JUDGED_FROM:
        return None
    within, was = (metrics.whole_share(n["met"], n["measurable"]) for n in (now, before))
    if open_late_before:
        text = (f"Resolved within target is {within}%; {previous_label} cannot be set beside it yet, as "
                f"{_open_late(open_late_before, 'of its jobs')}")
        if open_late:
            text += f", and so {'is' if open_late == 1 else 'are'} {open_late} of this period's"
        return {"kind": "unsettled", "text": text + "."}
    if open_late and within >= was:
        return {"kind": "unsettled", "text": (f"Resolved within target is {within}%, against {was}% in {previous_label}, "
                                              f"but {_open_late(open_late)} and will count as late when {'it closes' if open_late == 1 else 'they close'}.")}
    if within == was:
        return {"kind": "steady", "text": f"Resolved within target held at {within}%, as in {previous_label}."}
    rose = within > was
    text = f"Resolved within target {'rose' if rose else 'fell'} to {within}%, from {was}% in {previous_label}"
    worked = [m for m in months if m["met"] + m["missed"]]
    if len(worked) > 1 and all(m["met"] + m["missed"] >= JUDGED_FROM for m in worked):
        edge = (max if rose else min)(m["resolution_sla_pct"] for m in worked)
        picked = [m for m in worked if m["resolution_sla_pct"] == edge]
        # Only a month that stands alone is the best or the weakest.
        if len(picked) == 1:
            text += f"; {picked[0]['label']} was the {'best' if rose else 'weakest'} month at {edge}%"
    if open_late:
        text += f", and {_open_late(open_late)}"
    return {"kind": "improving" if rose else "slipping", "text": text + "."}


def _where_late(low, pairs) -> str:
    """Where a section's resolved-late jobs were: one campus, or two only when they hold more than half;
    nothing when the report covers one campus."""
    if len({p["key_2"] for p in pairs}) < 2:
        return ""
    late_at = sorted((p for p in pairs if p["key"] == low["key"] and p["missed"]), key=lambda p: (-p["missed"], p["label_2"]))
    total = sum(p["missed"] for p in late_at)
    if len(late_at) == 1:
        return f"; all its late jobs were at {late_at[0]['label_2']}"
    if late_at and late_at[0]["missed"] * 2 > total:
        return f"; most late jobs were at {late_at[0]['label_2']}"
    # Two are named only when no third holds as many as the second.
    clear = len(late_at) == 2 or (len(late_at) > 2 and late_at[2]["missed"] < late_at[1]["missed"])
    if len(late_at) > 1 and clear and (late_at[0]["missed"] + late_at[1]["missed"]) * 2 > total:
        return f"; most late jobs were at {late_at[0]['label_2']} and {late_at[1]['label_2']}"
    return ""


def _below_target(trades, pairs) -> dict | None:
    """The lowest sections under target on enough resolved jobs, judged on the figure printed, where their late
    jobs were and how many more are open past target. No section is called on target while any judged one has
    jobs from the period open past target."""
    judged = [r for r in trades if r["measurable"] >= JUDGED_FROM]
    if not judged:
        return None
    lowest = min(r["within_pct"] for r in judged)
    if lowest >= metrics.SLA_TARGET_PCT:
        if any(r["raised_late"] for r in judged):
            return None
        return {"kind": "on_target", "text": (f"Every section with {JUDGED_FROM} or more resolved jobs had at least "
                                              f"{metrics.SLA_TARGET_PCT}% of them within target.")}
    low = sorted((r for r in judged if r["within_pct"] == lowest), key=lambda r: r["label"])
    each = "" if len(low) == 1 else " each"
    text = (f"{_names([r['label'] for r in low])}{each} resolved {lowest}% within target, "
            f"against a target of {metrics.SLA_TARGET_PCT}%")
    if len(low) < len(judged):
        # Lowest only of those judged: a smaller section can sit lower in the table.
        text += f", the lowest of the sections with {JUDGED_FROM} or more resolved jobs"
    if len(low) == 1:
        text += _where_late(low[0], pairs)
        if low[0]["raised_late"]:
            text += f"; {_open_late(low[0]['raised_late'], 'more of its jobs')}"
    return {"kind": "below_target", "text": text + "."}


def _satisfaction(average, count, sums) -> dict | None:
    """The period's average rating, and the trades at one campus under the line on enough ratings, the lowest named."""
    if not count:
        return None
    text = f"Ratings average {average:.1f} from {_ratings(count)}."
    enough = {pair: (metrics.tenths(total, n), n) for pair, (total, n) in sums.items() if n >= sections.ENOUGH}
    lowest = min((avg for avg, _ in enough.values()), default=None)
    if lowest is None or lowest >= sections.BELOW:
        return {"kind": "satisfaction", "text": text}
    trades = dict(Trade.objects.filter(pk__in={t for t, _ in enough}).values_list("pk", "name"))
    campuses = dict(Campus.objects.filter(pk__in={c for _, c in enough}).values_list("pk", "name"))
    low = sorted((f"{trades[t]} at {campuses[c]}", n) for (t, c), (avg, n) in enough.items() if avg == lowest)
    under = f"under the {sections.BELOW} line"
    if len(low) == 1:
        lowest_of = "" if len(enough) == 1 else f", the lowest of any trade at a campus with {sections.ENOUGH} or more"
        text += f" {low[0][0]} averages {lowest:.1f} from {_ratings(low[0][1])}{lowest_of}, {under}."
    else:
        lowest_of = "" if len(low) == len(enough) else ", the lowest"
        text += f" {_names([name for name, _ in low])} each average {lowest:.1f}{lowest_of}, {under}."
    return {"kind": "satisfaction", "text": text}


def _unrated(rated: int, resolved: int) -> dict | None:
    """The share of the period's resolved jobs nobody has rated yet, as the card's rated share leaves it."""
    shown = metrics.whole_share(rated, resolved)
    if shown is None or shown >= 100:
        return None
    if shown == 0 and rated:
        return {"kind": "unrated", "text": "Fewer than 1% of resolved jobs are rated."}
    return {"kind": "unrated", "text": f"{100 - shown}% of resolved jobs are not yet rated."}


def build(qs, window: dict) -> dict:
    """Every figure on the Service quality tab, over `qs` (scoped, and narrowed to a campus or trade)."""
    previous = metrics.previous_window(window)
    current = metrics.totals(qs, window)
    months = _month_labels([m | {"resolution_sla_pct": metrics.whole_share(m["met"], m["met"] + m["missed"])}
                            for m in metrics.outcomes_by_month(qs, window)], window)
    attained, attained_before = metrics.attainment(qs, window), metrics.attainment(qs, previous)
    within = metrics.whole_share(attained["met"], attained["measurable"])
    was = metrics.whole_share(attained_before["met"], attained_before["measurable"])
    # Like every figure on the page, ratings are of the jobs raised in the window.
    given_in = metrics.raised_in(qs, window)
    stars = metrics.ratings(given_in)["stars"]
    count = sum(s["count"] for s in stars)
    average = metrics.tenths(sum(s["stars"] * s["count"] for s in stars), count)
    sums = metrics.cell_rating_sums(given_in)
    # Of the jobs the Requests card calls resolved, so its count and the share rated speak of the same jobs.
    rated = metrics.rated_of_settled(qs, window)
    trades = _rows(qs, window, "trade", sums)
    campuses = _rows(qs, window, "campus", sums)
    label, previous_label = compared(window, previous)

    findings = [
        _direction(attained, attained_before, months, previous_label, metrics.overdue_raised(qs, window),
                   metrics.overdue_raised(qs, previous)),
        _below_target(trades, metrics.group(qs, window, ["trade", "campus"])),
        _satisfaction(average, count, sums),
        _unrated(rated["rated"], rated["total"]),
    ]
    findings = [f for f in findings if f]
    if current["total"] and not findings:
        findings = [{"kind": "too_few", "text": (f"Too few jobs were resolved to judge the period yet; "
                                                 f"each reading needs {JUDGED_FROM} or more.")}]
    return {
        "period_label": label,
        "previous_label": previous_label,
        "target_pct": metrics.SLA_TARGET_PCT,
        "cards": {
            "requests": current["total"],
            "resolved": current["settled"],
            "open": current["open"],
            "met": attained["met"],
            "measurable": attained["measurable"],
            "within_pct": within,
            "within_pct_before": was,
            "late": current["missed"],
            "late_median_seconds": metrics.lateness(qs, window),
            "overdue": current["overdue"],
            "overdue_oldest_seconds": metrics.oldest_overdue(qs),
            "rating_avg": average,
            "rating_count": count,
            "rated_pct": metrics.whole_share(rated["rated"], rated["total"]),
        },
        "months": [{k: v for k, v in m.items() if k != "month"} for m in months],
        "sections": [_served(r) for r in trades],
        "campuses": [_served(r) for r in campuses],
        "findings": findings,
    }
