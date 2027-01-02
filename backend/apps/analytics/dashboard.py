"""The dashboard of the admin, the manager, the HOD and the HOS: live work now, and the last seven days."""

from apps.common.roles import EVERY_CAMPUS_ROLES

from . import metrics, notes, standing, upkeep

WEEK = 7
TREND_DAYS = 14

_WEEK = ("total", "settled", "resolution_sla_pct", "rating_avg", "rating_count")
_BEFORE = ("total", "settled", "resolution_sla_pct")


def build(qs, role: str, campus_ids) -> dict:
    """Every section of the dashboard over `qs`, already scoped to `campus_ids`.

    `table` is a row per campus for the admin and manager, per section for an HOS or HOD. Only the admin reads `upkeep`.
    """
    every_campus = role in EVERY_CAMPUS_ROLES
    week = metrics.last_days(WEEK)
    now, before, live = metrics.totals(qs, week), metrics.totals(qs, metrics.previous_window(week)), metrics.live(qs)
    return {
        "live": {k: live[k] for k in ("waiting", "overdue")},
        "this_week": {k: now[k] for k in _WEEK},
        "last_week": {k: before[k] for k in _BEFORE},
        "trend": metrics.raised_and_resolved(qs, metrics.last_days(TREND_DAYS))["rows"],
        "target_pct": metrics.SLA_TARGET_PCT,
        "table": standing.rows(qs, metrics.last_days(standing.DAYS), "campus" if every_campus else "trade"),
        "notes": notes.build(qs, campus_ids, every_campus),
        "upkeep": upkeep.build(qs, campus_ids) if role == "admin" else None,
    }
