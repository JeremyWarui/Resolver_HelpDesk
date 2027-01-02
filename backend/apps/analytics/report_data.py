"""
What each report says, before it is drawn as Excel or PDF.

Every figure comes from `metrics`, so a download says what the web page says
for the same role and period.
"""

import re

from django.utils import timezone

from apps.accounts.identity import display_name
from apps.accounts.models import RoleAssignment, TechnicianTrade
from apps.accounts.scope import visible_campuses
from apps.common.roles import DESK_ROLES, EVERY_CAMPUS_ROLES
from apps.tickets.models import PENDING_REASON_LABELS, STATUSES
from apps.tickets.scope import reporting_ticket_qs
from apps.tickets.sla import sla_outcome

from . import metrics, snapshot
from .report_format import LEVEL_LABELS, STATUS_LABELS, format_value, local, long_date, short_date
from .words import is_are, plural

# The roles that download a report, in both formats.
REPORT_ROLES = ("admin", "manager", "hod", "hos", "technician")


# ─── The two reports ────────────────────────────────────────────────────────


def report_data(user, role, window, campus=None):
    """The maintenance snapshot for a desk role, or a technician's report on their own jobs."""
    qs = reporting_ticket_qs(user, role)
    if campus:
        qs = qs.filter(requester_campus=campus)
    if role in DESK_ROLES:
        report = _snapshot_data(user, role, qs, window, campus)
    else:
        report = _technician_data(user, qs, window)
    return {**_heading(user, role, window, campus, timezone.now()), **report}


def _snapshot_data(user, role, qs, window, campus):
    """The snapshot: a row per campus for the whole school, a row per section for one campus.

    Only an HOS or HOD, who run the technicians, reads them by name.
    """
    every_campus = role in EVERY_CAMPUS_ROLES
    campuses = [campus] if campus else visible_campuses(user, role)
    return {
        "report": "snapshot",
        "title": "Maintenance snapshot",
        "document": "Maintenance snapshot",
        "file": "maintenance-snapshot",
        **snapshot.build(
            qs, window, [c.pk for c in campuses],
            by_campus=every_campus and not campus, by_technician=not every_campus,
        ),
    }


def _technician_data(user, qs, window):
    links = TechnicianTrade.objects.filter(user=user).select_related("campus", "trade").order_by(
        "campus__name", "trade__name"
    )
    data = {
        "report": "technician",
        "title": "TECHNICIAN WORK REPORT",
        "document": "Work Report",
        "file": "helpdesk-report",
        "name": display_name(user),
        "areas": [(link.trade.name, link.campus.name) for link in links],
        "totals": metrics.totals(qs, window),
        "by_status": _by_status(qs, window),
        "tickets": ticket_rows(qs, window),
        "by_issue": metrics.group(qs, window, ["service_item"]),
        "holds": metrics.bottlenecks(qs),
    }
    data["summary"] = technician_summary(data)
    return data


# ─── What a report covers ───────────────────────────────────────────────────


def _heading(user, role, window, campus, now) -> dict:
    """What every report says it covers, and when it was made."""
    return {
        "scope": scope_label(user, role, campus),
        "period": period_words(window, now),
        "from": local(window["from"]),
        "to": local(window["to"]),
        "generated": local(now),
    }


def scope_label(user, role, campus=None):
    """Who and what a report covers, said in words."""
    if campus:
        return f"{campus.name} campus"
    if role in EVERY_CAMPUS_ROLES:
        return "Whole school"
    if role == "technician":
        return f"Jobs assigned to {display_name(user)}"
    assignment = RoleAssignment.objects.filter(user=user).select_related("campus").first()
    if assignment and assignment.campus:
        return f"{assignment.campus.name} campus"
    return "Your campus"


def period_words(window, now):
    """How a report names its period, as a dict.

    `kind` is "quarter", "year" or "range"; `title` is the line under the
    report's heading, `short` the footer's, `slug` the file name's, and
    `running` whether a financial period has not ended yet.
    """
    if "period" in window:
        return _financial_period_words(window["period"], now)
    start, end = local(window["from"]), local(window["to"])
    # Today alone is one date.
    days = [start] if start.date() == end.date() else [start, end]
    return {
        "kind": "range",
        "title": " to ".join(long_date(d) for d in days),
        "short": " to ".join(short_date(d) for d in days),
        "slug": "-to-".join(f"{d:%Y-%m-%d}" for d in days),
        "running": False,
    }


def _financial_period_words(period, now):
    fy, quarter = period["fy"], period["quarter"]
    next_year = f"{(fy + 1) % 100:02d}"
    span = f"({long_date(local(period['from']))} to {long_date(local(period['to']))})"
    return {
        "kind": "quarter" if quarter else "year",
        "title": f"Financial Year {fy}/{next_year}{f', Quarter {quarter}' if quarter else ''} {span}",
        "short": f"FY {fy}/{next_year}{f' Q{quarter}' if quarter else ''}",
        "slug": f"fy{fy}-{next_year}{f'-q{quarter}' if quarter else ''}",
        "running": period["to"] > now,
    }


def filename(data, extension):
    """e.g. maintenance-snapshot-nairobi-campus-fy2026-27-q2.pdf, in plain ASCII so it sits in a header."""
    scope = re.sub(r"[^a-z0-9]+", "-", data["scope"].lower()).strip("-") or "report"
    return f"{data['file']}-{scope}-{data['period']['slug']}.{extension}"


# ─── The rows ───────────────────────────────────────────────────────────────


def ticket_rows(qs, window):
    """One row per ticket raised or resolved in the window, oldest first."""
    tickets = (
        metrics.measured(metrics.raised_or_resolved_in(qs, window))
        .select_related(
            "requester_campus", "trade", "service_item__item", "facility",
            "raised_by", "assigned_to", "priority",
        )
        .order_by("created_at")
    )
    return [_ticket_row(t) for t in tickets]


def _ticket_row(t):
    return {
        "ticket_no": t.ticket_no,
        "campus": t.requester_campus.name,
        "trade": t.trade.name,
        "service": t.service_item.label,
        "facility": t.facility.name,
        "where": t.location_detail,
        "raised_by": display_name(t.raised_by),
        "assigned_to": display_name(t.assigned_to),
        "priority": t.priority.name,
        "status": STATUS_LABELS[t.status],
        "status_code": t.status,
        "level": LEVEL_LABELS[t.current_level],
        "hold_reason": PENDING_REASON_LABELS.get(t.pending_reason, ""),
        "raised": local(t.created_at),
        "assigned": local(t.first_assigned_at),
        "resolved": local(t.resolved_at),
        "due": local(t.resolution_due_at),
        "sla": (sla_outcome(t) or "").capitalize(),
        "rating": t.rating,
        "rating_comment": t.rating_comment,
    }


def _by_status(qs, window):
    """{status code: tickets raised in the window that stand at it}, a zero for a status with none."""
    counts = {row["key"]: row["total"] for row in metrics.group(qs, window, ["status"])}
    return {code: counts.get(code, 0) for code, _ in STATUSES}


# ─── The summary paragraph ──────────────────────────────────────────────────


def technician_summary(data):
    """Section 4's paragraph of a technician's report, written from their figures."""
    t, name = data["totals"], data["name"]
    if not t["total"]:
        lines = [f"No jobs raised in the period were assigned to {name}{f', who finished {t['settled']} raised earlier' if t['settled'] else ''}."]
    else:
        lines = [f"{name} was assigned {plural(t['total'], 'job')} raised in the period, and finished {t['settled']} in it."]
    if t["resolution_sla_pct"] is not None:
        lines.append(f"{format_value(t['resolution_sla_pct'], 'pct')} of finished jobs met their deadline "
                     f"and {t['missed']} missed it, against a target of {metrics.SLA_TARGET_PCT}% on time.")
    late = f", {t['overdue']} of them overdue" if t["overdue"] else ""
    lines.append(f"{plural(t['open_backlog'], 'job')} {is_are(t['open_backlog'])} active now{late}.")
    return " ".join(lines + _rating_lines(t))


def _rating_lines(figures):
    if not figures["rating_count"]:
        return []
    return [f"Requesters rated the work {format_value(figures['rating_avg'], 'number')} out of 5 "
            f"over {plural(figures['rating_count'], 'rating')}."]
