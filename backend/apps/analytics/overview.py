"""The Reports page: a period's figures, its chart and its tables, over what the reader covers."""

from apps.common.roles import EVERY_CAMPUS_ROLES

from . import metrics, standing
from .words import period_label

_TOTALS = ("total", "settled", "met", "measurable", "missed", "overdue", "resolution_sla_pct",
           "resolution_seconds_avg", "rating_avg", "rating_count")

# What each role's report is cut by. Only an HOS or HOD, who run the technicians, reads them by name.
TABLES = {
    "admin": ("trade", "campus"), "manager": ("trade", "campus"),
    "hod": ("trade", "technician"), "hos": ("trade", "technician"),
    "technician": ("service_item",),
}


def build(qs, window: dict, role: str, one_campus: bool = False) -> dict:
    """The report over `qs`, already scoped; `one_campus` when an every-campus report is narrowed to one."""
    figures = metrics.totals(qs, window)
    tables = ("trade",) if one_campus and role in EVERY_CAMPUS_ROLES else TABLES[role]
    return {
        "period_label": period_label(window),
        "target_pct": metrics.SLA_TARGET_PCT,
        "totals": {**{k: figures[k] for k in _TOTALS}, "on_hold": metrics.live(qs)["on_hold"]},
        "trend": metrics.raised_and_resolved(qs, window),
        "tables": {dimension: _worked(standing.rows(qs, window, dimension), dimension) for dimension in tables},
    }


def _worked(rows, dimension) -> list:
    """The technicians and issues with work in the period; every section and campus keeps its row."""
    return [r for r in rows if r["total"] or r["settled"]] if dimension in ("technician", "service_item") else rows
