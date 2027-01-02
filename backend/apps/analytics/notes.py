"""Things to Note: the few facts worth acting on now, each with what it is about, so the page can link to it."""

from apps.org.models import Facility

from . import metrics, standing
from .cover import gaps
from .words import plural

# The same section needed at one building this many times in the period is a pattern.
REPEAT_AT = 3


def build(qs, campus_ids, every_campus: bool) -> list:
    """Up to four notes over `qs` (already scoped), each {kind, title, line} with the ids it is about.

    The admin and manager read about campuses; an HOS or HOD about their sections and technicians.
    """
    window = metrics.last_days(standing.DAYS)
    repeat = _repeat(qs, window, every_campus)
    if every_campus:
        campuses = standing.rows(qs, window, "campus")
        found = [_most_overdue(campuses, "campus"), _finishes_late(campuses), _nobody(qs, campus_ids), repeat]
    else:
        found = [
            _unassigned(metrics.live(qs)["waiting"]),
            _most_overdue(standing.rows(qs, window, "trade"), "trade"),
            _behind(standing.rows(qs, window, "technician")),
            repeat,
        ]
    return [note for note in found if note]


def _note(kind, title, line, **about) -> dict:
    return {"kind": kind, "title": title, "line": line, **about}


def _unassigned(waiting):
    if not waiting:
        return None
    return _note("unassigned", f"{plural(waiting, 'ticket')} {'has' if waiting == 1 else 'have'} nobody yet",
                 "Assign them in Tickets")


def _worst(rows):
    """The row with the most overdue; None when nothing is."""
    row = max(rows, key=lambda r: r["overdue"], default=None)
    return row if row and row["overdue"] else None


def _most_overdue(rows, dimension):
    row = _worst(rows)
    return row and _note(f"overdue_{dimension}", f"{row['label']} has the most overdue",
                         f"{plural(row['overdue'], 'job')} past their time", **{dimension: row["key"]})


def _finishes_late(campuses):
    """The campus with the lowest share on time, of those under target on enough resolved jobs."""
    late = [c for c in campuses if c["settled"] >= metrics.JUDGED_FROM
            and c["resolution_sla_pct"] is not None and c["resolution_sla_pct"] < metrics.SLA_TARGET_PCT]
    row = min(late, key=lambda c: c["resolution_sla_pct"], default=None)
    return row and _note("late_campus", f"{row['label']} finishes late most often",
                         f"{round(row['resolution_sla_pct'])}% on time in {standing.DAYS} days", campus=row["key"])


def _nobody(qs, campus_ids):
    """The section with the most open work and no technician."""
    gap = next((g for g in gaps(qs, campus_ids) if g["open"]), None)
    return gap and _note("gap", f"No {gap['trade'].lower()} technician at {gap['campus']}",
                         f"{plural(gap['open'], 'job')} waiting", campus=gap["campus_id"])


def _behind(technicians):
    row = _worst(technicians)
    return row and _note("behind", f"{row['label']} is behind", f"{row['overdue']} of {plural(row['open_now'], 'job')} overdue")


def _repeat(qs, window, every_campus):
    """The building that needed one section most often, at REPEAT_AT times or more."""
    row = next(iter(repeats(qs, window)), None)
    return row and _note("repeat", f"{row['building']} keeps needing {row['trade'].lower()}",
                         f"{row['count']} jobs in {standing.DAYS} days{f', {row['campus']}' if every_campus else ''}",
                         facility=row["facility"])


def repeats(qs, window: dict) -> list:
    """The buildings that needed one section REPEAT_AT times or more in the window, the most first."""
    found = [r for r in metrics.group(qs, window, ["facility", "trade"]) if r["total"] >= REPEAT_AT]
    places = Facility.objects.select_related("campus").in_bulk({r["key"] for r in found})
    rows = [
        {
            "facility": r["key"], "building": r["label"], "campus": places[r["key"]].campus.name,
            "trade_id": r["key_2"], "trade": r["label_2"], "count": r["total"],
        }
        for r in found
    ]
    return sorted(rows, key=lambda r: (-r["count"], r["building"], r["trade"]))
