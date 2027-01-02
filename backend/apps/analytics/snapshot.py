"""
The maintenance snapshot: how many requests were raised and resolved on time, a verdict on
facilities, service and satisfaction, a table of performance, and the key points to note.

Raised, open and overdue are of the jobs raised in the period; resolved and on time, of the jobs resolved in it.
Every figure comes from `metrics`.
"""

from datetime import timedelta

from apps.accounts.identity import display_name
from apps.org.models import Campus, Facility, ServiceItem
from apps.tickets.models import LEVELS
from apps.tickets.sla import q_overdue

from . import cover, metrics, sections
from .words import compared, is_are, names, period_label, plural

ON_TRACK, WATCH, ACT, TOO_FEW = "On track", "Watch", "Act now", "Too few to judge"

# The lowest whole percentage on time that is a watch, and the lowest average rating that is one.
WATCH_PCT = 65
WATCH_RATING = 3.5
# Facilities are "Act now" when a fault came back at more than one in this many.
ACT_ONE_IN = 4
# The most recurring faults, and the most overdue jobs, the key points list.
FAULT_ROWS = 5
OVERDUE_ROWS = 5
# The most months the chart draws.
MONTH_ROWS = 12


def build(qs, window: dict, campus_ids, *, by_campus: bool, by_technician: bool) -> dict:
    """The snapshot over `qs`, already scoped to `campus_ids`.

    `by_campus` gives a row per campus, otherwise a row per section. `by_technician` adds a row per
    technician and lets the key points name them.
    """
    now, previous = metrics.totals(qs, window), metrics.previous_window(window)
    before, before_label = metrics.totals(qs, previous), compared(window, previous)[1]
    came_back = metrics.repeats(qs, window, at_least=2)
    places = Facility.objects.select_related("campus").in_bulk(came_back["by_facility"])
    raised = metrics.raised_in(qs, window)

    verdicts = {
        "facilities": _facilities(places, campus_ids, now["total"], by_campus),
        "service": _service(now, before, before_label),
        "satisfaction": _satisfaction(now, before, before_label),
    }
    data = {
        "raised": now["total"], "resolved": now["settled"], "on_time": now["met"],
        "open": now["open"], "overdue": now["overdue_raised"],
        "headline": _headline(verdicts, raised),
        **verdicts,
        "months": _months(qs, window)[-MONTH_ROWS:],
        "stars": metrics.ratings(metrics.rated_in(qs, window))["stars"],
        "points": _key_points(qs, window, came_back["cases"], campus_ids, by_campus, by_technician),
    }
    if by_campus:
        data["campuses"] = _campuses(qs, window, campus_ids, places)
    else:
        data["sections"] = _sections(qs, window)
    if by_technician:
        data["technicians"] = _technicians(qs, window, campus_ids)
    return data


# ─── The verdicts ───────────────────────────────────────────────────────────


def _facilities(places, campus_ids, raised, by_campus) -> dict:
    """How many facilities had no fault come back; `places` are the ones that did."""
    total, back = Facility.objects.filter(campus_id__in=campus_ids).count(), len(places)
    if not raised:
        verdict = TOO_FEW
    elif back * ACT_ONE_IN > total:
        verdict = ACT
    else:
        verdict = WATCH if back else ON_TRACK
    if not back:
        note = "No fault came back at any facility."
    else:
        note = f"A fault came back at {plural(back, 'facility', 'facilities')}"
        note += f": {_count_by_campus(places)}." if by_campus else "."
    return {"total": total, "came_back": back, "verdict": verdict, "note": note}


def _count_by_campus(places) -> str:
    """ "Mombasa 3, Matuga 2", the most first."""
    campuses = [place.campus.name for place in places.values()]
    counts = sorted((-campuses.count(name), name) for name in set(campuses))
    return ", ".join(f"{name} {-count}" for count, name in counts)


def _service(now, before, before_label) -> dict:
    """The share of resolved jobs that met their target."""
    pct, was = _on_time(now), _on_time(before)
    return {"pct": pct, "verdict": _verdict(pct, metrics.SLA_TARGET_PCT, WATCH_PCT),
            "note": "" if was is None else f"It was {was}% in {before_label}."}


def _on_time(figures):
    """Whole percentage on time, or None on too few resolved jobs to judge."""
    if figures["measurable"] < metrics.JUDGED_FROM:
        return None
    return metrics.whole_share(figures["met"], figures["measurable"])


def _satisfaction(now, before, before_label) -> dict:
    """The average rating, and how many of the resolved jobs were rated."""
    average, was = _judged_rating(now), _judged_rating(before)
    note = "No job has been rated yet."
    if now["rating_count"]:
        rated = metrics.whole_share(now["settled_rated"], now["settled"])
        note = f"{plural(now['rating_count'], 'rating')}; {rated or 0}% of resolved jobs rated."
    if was is not None:
        note += f" It was {was:.1f} in {before_label}."
    return {"average": average, "verdict": _verdict(average, sections.BELOW, WATCH_RATING), "note": note}


def _judged_rating(figures):
    """The average rating to one place, or None on too few ratings to judge."""
    return _rating(figures) if figures["rating_count"] >= sections.ENOUGH else None


def _rating(figures):
    return metrics.tenths(figures["stars"], figures["rating_count"])


def _verdict(value, on_track, watch) -> str:
    if value is None:
        return TOO_FEW
    if value >= on_track:
        return ON_TRACK
    return WATCH if value >= watch else ACT


def _headline(verdicts, raised) -> str:
    """The page in two sentences: the verdicts, then the overdue work."""
    if not raised.exists():
        return "No requests were raised in the period."
    titles = {"facilities": "facilities health", "service": "service quality", "satisfaction": "customer satisfaction"}
    # Said of one, then of several.
    ends = {
        ON_TRACK: ("is on track", "are on track"), WATCH: ("needs watching", "need watching"),
        ACT: ("needs action now", "need action now"), TOO_FEW: ("is too early to judge", "are too early to judge"),
    }
    lines = []
    for verdict, (one, several) in ends.items():
        found = [title for key, title in titles.items() if verdicts[key]["verdict"] == verdict]
        if len(found) == len(titles):
            lines.append(f"All three {several}.")
        elif found:
            said = names(found)
            lines.append(f"{said[0].upper()}{said[1:]} {one if len(found) == 1 else several}.")
    overdue = raised.filter(q_overdue()).order_by()
    if count := overdue.count():
        at_hod = overdue.filter(current_level="hod").count()
        which = f"{at_hod} of them " if at_hod < count else ""
        lines.append(f"{plural(count, 'job')} {is_are(count)} overdue{f', {which}with the HOD' if at_hod else ''}.")
    return " ".join(lines)


# ─── The tables ─────────────────────────────────────────────────────────────


def _row(label, figures) -> dict:
    """One row of performance; `figures` is a row of `metrics.group`, or {} for no work."""
    met, resolved = figures.get("met", 0), figures.get("measurable", 0)
    return {
        "label": label,
        "raised": figures.get("total", 0),
        "open": figures.get("open", 0),
        "resolved": resolved,
        "on_time": met,
        "on_time_pct": metrics.whole_share(met, resolved),
        "overdue": figures.get("overdue_raised", 0),
        "rating": _rating(figures) if figures.get("rating_count") else None,
    }


def _months(qs, window) -> list:
    """A row per month of the window, with its label: "July", "July 2026" when the period spans two years,
    or its dates when the window covers only part of it: "31 October"."""
    found = metrics.outcomes_by_month(qs, window)
    two_years = bool(found) and found[0]["month"].year != found[-1]["month"].year
    rows = []
    for month in found:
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


def _most_raised(rows) -> list:
    return sorted(rows, key=lambda row: (-row["raised"], row["label"]))


def _campuses(qs, window, campus_ids, places) -> list:
    """A row per campus, its verdict on time, and how many of its facilities had a fault come back."""
    figures = {row["key"]: row for row in metrics.group(qs, window, ["campus"])}
    came_back = [place.campus_id for place in places.values()]
    rows = []
    for campus in Campus.objects.filter(pk__in=campus_ids):
        found = figures.get(campus.pk, {})
        pct = _on_time(found) if found else None
        rows.append({
            **_row(campus.name, found),
            "verdict": _verdict(pct, metrics.SLA_TARGET_PCT, WATCH_PCT),
            "came_back": came_back.count(campus.pk),
        })
    return _most_raised(rows)


def _sections(qs, window) -> list:
    return _most_raised(_row(row["label"], row) for row in metrics.group(qs, window, ["trade"]))


def _technicians(qs, window, campus_ids) -> list:
    """A row per technician by name: everyone covering `campus_ids`, and anyone else given a job there."""
    figures = {row["key"]: row for row in metrics.group(qs, window, ["technician"])}
    covering = {link.user_id: link.user for link in metrics.working_links(campus_ids).select_related("user")}
    trades = sections.technician_labels({*figures, *covering})
    rows = []
    for key in {*figures, *covering}:
        name = figures[key]["label"] if key in figures else display_name(covering[key])
        rows.append({**_row(name, figures.get(key, {})), "trades": trades.get(key, ("", ""))[0]})
    return sorted(rows, key=lambda row: row["label"])


# ─── The key points ─────────────────────────────────────────────────────────


def _key_points(qs, window, cases, campus_ids, by_campus, by_technician) -> list:
    """What came back, what is late, where nobody can be sent, and what is slow. Single jobs are only for one campus."""
    raised = metrics.raised_in(qs, window)
    return [
        *_recurring_faults(cases, by_campus),
        *([] if by_campus else _overdue_jobs(raised, by_technician)),
        *_staffing_gaps(raised, campus_ids, by_campus),
        *_slow_sections(qs, window, by_campus),
        *([] if by_campus else _waiting_jobs(raised)),
    ]


def _point(where, what, why) -> dict:
    return {"where": where, "what": what, "why": why}


def _recurring_faults(cases, by_campus) -> list:
    """The same fault at the same place again, the most repeated first."""
    shown = cases[:FAULT_ROWS]
    places = Facility.objects.select_related("campus").in_bulk({case["facility_id"] for case in shown})
    issues = ServiceItem.objects.select_related("item").in_bulk({case["service_item_id"] for case in shown})
    points = []
    for case in shown:
        place = places[case["facility_id"]]
        where = f"{place.name}, {place.campus.name}" if by_campus else place.name
        spot = f" ({case['location']})" if case["location"] else ""
        points.append(_point(where, issues[case["service_item_id"]].label,
                             f"Came back: {metrics.span_words(case['count'], case['days'])}{spot}"))
    return points + _and_more(len(cases) - len(shown), "fault that came back", "faults that came back")


def _overdue_jobs(raised, by_technician) -> list:
    """The jobs furthest past target, and who has each."""
    late = raised.filter(q_overdue()).select_related("facility", "service_item__item", "trade", "assigned_to")
    shown = late.order_by("resolution_due_at", "pk")[:OVERDUE_ROWS]
    points = []
    for job in shown:
        technician = display_name(job.assigned_to) if job.assigned_to else "nobody assigned"
        who = f"{job.trade.name}, {technician}" if by_technician else job.trade.name
        level = "" if job.current_level == "technician" else f", escalated to the {dict(LEVELS)[job.current_level]}"
        points.append(_point(job.facility.name, job.service_item.label, f"Overdue{level}. {who}"))
    return points + _and_more(late.count() - len(points), "overdue job", "overdue jobs")


def _and_more(count, one, many) -> list:
    return [_point("Also", f"{count} more {one if count == 1 else many}", "Not listed here")] if count > 0 else []


def _staffing_gaps(raised, campus_ids, by_campus) -> list:
    """Sections with open work and no technician."""
    return [
        _point(gap["campus"] if by_campus else gap["trade"],
               f"No {gap['trade'].lower()} technician", f"{plural(gap['open'], 'open job')} and nobody to send")
        for gap in cover.gaps(raised, campus_ids) if gap["open"]
    ]


def _slow_sections(qs, window, by_campus) -> list:
    """Sections at a campus under the on-time target, the lowest first."""
    cells = metrics.group(qs, window, ["campus", "trade"])
    slow = sorted(
        (c for c in cells if c["measurable"] and c["settled"] >= metrics.JUDGED_FROM
         and c["resolution_sla_pct"] < metrics.SLA_TARGET_PCT),
        key=lambda c: c["resolution_sla_pct"],
    )
    return [
        _point(cell["label"] if by_campus else cell["label_2"],
               f"{cell['label_2']} is under the {metrics.SLA_TARGET_PCT}% target",
               f"{cell['met']} of {cell['measurable']} resolved on time")
        for cell in slow
    ]


def _waiting_jobs(raised) -> list:
    """The jobs on hold, by reason, and the jobs nobody has."""
    points = []
    if held := metrics.bottlenecks(raised):
        total = sum(row["total"] for row in held)
        points.append(_point("On hold", f"{plural(total, 'job')} {is_are(total)} on hold",
                             "; ".join(f"{row['label']}: {row['total']}" for row in held)))
    if waiting := [row for row in metrics.snapshot(raised, ["trade"]) if row["waiting"]]:
        total = sum(row["waiting"] for row in waiting)
        points.append(_point("Not assigned", f"{plural(total, 'job')} waiting for a technician",
                             "; ".join(f"{row['label']}: {row['waiting']}" for row in waiting)))
    return points
