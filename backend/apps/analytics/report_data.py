"""
What each report says, before it is drawn as Excel or PDF.

Every figure comes from `metrics`, so a download says what the web page says
for the same role and period.
"""

import re

from django.utils import timezone

from apps.accounts.identity import display_name
from apps.accounts.models import RoleAssignment, TechnicianTrade
from apps.common.roles import DESK_ROLES, EVERY_CAMPUS_ROLES
from apps.tickets.models import ACTIVE_STATUSES, PENDING_REASON_LABELS, STATUSES
from apps.tickets.scope import reporting_ticket_qs
from apps.tickets.sla import q_overdue, sla_outcome

from . import hotspots, metrics, overview, quality
from .report_format import (
    LEVEL_LABELS, NOTHING_RAISED, STATUS_LABELS, duration, format_value, local, long_date, short_date,
)
from .words import compared, is_are, plural

# The roles that download a report, in both formats.
REPORT_ROLES = ("admin", "manager", "hod", "hos", "technician")

# How many rows the waiting and watchlist tables print.
WAITING_ROWS = 8
WATCHLIST_ROWS = 12

# The service indicators section 5 reports: (code, indicator, figure, kind, target %).
# Only the on-time share has an agreed target; the others print "Not set".
INDICATORS = [
    ("M1", "Settled work resolved on time", "resolution_sla_pct", "pct", metrics.SLA_TARGET_PCT),
    ("M2", "Tickets assigned within the response target", "response_sla_pct", "pct", None),
    ("M3", "Tickets raised that are now settled", "completion_pct", "pct", None),
    ("M4", "Average requester rating, of 5", "rating_avg", "number", None),
    ("M5", "Settled work that missed its deadline", "missed", "count", None),
    ("M6", "Tickets escalated past the technician", "escalated", "count", None),
]

# kind of period: (heading, footer name)
REPORT_NAMES = {
    "quarter": ("QUARTERLY REPORT ON MAINTENANCE SERVICES", "Quarterly Report"),
    "year": ("ANNUAL REPORT ON MAINTENANCE SERVICES", "Annual Report"),
    "range": ("REPORT ON MAINTENANCE SERVICES", "Maintenance Report"),
}


# ─── The three reports ──────────────────────────────────────────────────────


def report_data(user, role, window, campus=None, campus_ids=None):
    """The quarterly report for a desk role, or a technician's report on their own jobs.

    `campus_ids` are the campuses an HOS or HOD runs, for their technician rows.
    """
    qs = reporting_ticket_qs(user, role)
    if campus:
        qs = qs.filter(requester_campus=campus)
    now = timezone.now()
    data = {
        **_heading(user, role, window, campus, now),
        "by_status": _by_status(qs, window),
        "tickets": ticket_rows(qs, window),
    }
    if role in DESK_ROLES:
        data |= _quarterly_data(qs, window, role, campus_ids, now)
        data["title"], data["document"] = REPORT_NAMES[data["period"]["kind"]]
        data["summary"] = quarterly_summary(data)
    else:
        data |= _technician_data(user, qs, window)
        data["summary"] = technician_summary(data)
    return data


def _quarterly_data(qs, window, role, campus_ids, now):
    figures = overview.build(qs, window, role, campus_ids)
    priorities = sorted(metrics.group(qs, window, ["priority"]), key=lambda r: r["key"], reverse=True)
    return {
        "report": "quarterly",
        "bucket": window["bucket"],
        "previous_label": compared(window, metrics.previous_window(window))[1],
        "overview": figures,
        "by_priority": [(row["label"], row["total"]) for row in priorities],
        "movement": metrics.movement(qs, window),
        "held": metrics.holds(qs, window),
        "live": metrics.live(qs),
        "waiting": _waiting(qs, now),
        "watchlist": _watchlist(qs, now),
        "indicators": indicator_rows(figures["current"], metrics.totals(qs, metrics.fy_to_date(window))),
    }


def _technician_data(user, qs, window):
    links = TechnicianTrade.objects.filter(user=user).select_related("campus", "trade").order_by(
        "campus__name", "trade__name"
    )
    return {
        "report": "technician",
        "title": "TECHNICIAN WORK REPORT",
        "document": "Work Report",
        "name": display_name(user),
        "areas": [(link.trade.name, link.campus.name) for link in links],
        "totals": metrics.totals(qs, window),
        "by_issue": metrics.group(qs, window, ["service_item"]),
        "holds": metrics.bottlenecks(qs),
    }


def management_data(user, role, qs, window, campus=None, trade=None):
    """Service quality, and facilities and recurring issues, over `qs` already narrowed."""
    data = {
        **_heading(user, role, window, campus, timezone.now()),
        "report": "management",
        "title": "SERVICE QUALITY AND FACILITIES REPORT",
        "document": "Service Quality and Facilities Report",
        "file": "service-quality",
        "quality": quality.build(qs, window),
        "hotspots": hotspots.build(qs, window, facility_rows=None, case_rows=None),
    }
    if trade:
        data["scope"] += f", {trade.name}"
    data["summary"] = MANAGEMENT_SUMMARY if data["quality"]["findings"] else NOTHING_RAISED
    return data


MANAGEMENT_SUMMARY = (
    "Requests, how many were resolved within target, how late the rest were, what is open past "
    "target now, and satisfaction; what management should know follows the figures; then the "
    "facilities with the most jobs and the issues that keep coming back at one place."
)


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
        return "Every campus"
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
    return {
        "kind": "range",
        "title": f"{long_date(start)} to {long_date(end)}",
        "short": f"{short_date(start)} to {short_date(end)}",
        "slug": f"{start:%Y-%m-%d}-to-{end:%Y-%m-%d}",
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
    """e.g. helpdesk-report-nairobi-campus-fy2026-27-q2.pdf, in plain ASCII so it sits in a header."""
    scope = re.sub(r"[^a-z0-9]+", "-", data["scope"].lower()).strip("-") or "report"
    return f"{data.get('file', 'helpdesk-report')}-{scope}-{data['period']['slug']}.{extension}"


# ─── The rows ───────────────────────────────────────────────────────────────


def ticket_rows(qs, window):
    """One row per ticket raised in the window, oldest first."""
    tickets = (
        metrics.measured(metrics.raised_in(qs, window))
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


def _live_tickets(qs):
    return qs.filter(status__in=ACTIVE_STATUSES).select_related(
        "requester_campus", "service_item__item", "facility", "assigned_to",
    )


def _waiting(qs, now):
    """The live tickets whose clock has run longest, and how many are live."""
    live = _live_tickets(qs)
    rows = [
        {
            "ticket_no": t.ticket_no, "campus": t.requester_campus.name, "service": t.service_item.label,
            "facility": t.facility.name, "status": STATUS_LABELS[t.status], "status_code": t.status,
            "waiting_on": waiting_on(t), "since": local(t.clock_started_at),
            "days": (now - t.clock_started_at).days,
        }
        for t in live.order_by("clock_started_at", "pk")[:WAITING_ROWS]
    ]
    return {"rows": rows, "count": live.count()}


def waiting_on(ticket):
    """Who or what a live ticket is waiting on, in words."""
    if ticket.status == "open":
        return "Assignment by the HOS"
    if ticket.status == "pending":
        return f"On hold: {PENDING_REASON_LABELS[ticket.pending_reason]}"
    return display_name(ticket.assigned_to) or "Nobody"


def _watchlist(qs, now):
    """Overdue work, most overdue first, and how much of it there is."""
    late = _live_tickets(qs).filter(q_overdue(now))
    rows = [
        {
            "ticket_no": t.ticket_no, "campus": t.requester_campus.name, "service": t.service_item.label,
            "facility": t.facility.name, "due": local(t.resolution_due_at),
            "days_late": (now - t.resolution_due_at).days, "level": LEVEL_LABELS[t.current_level],
            "level_code": t.current_level, "with": display_name(t.assigned_to) or "Not assigned",
        }
        for t in late.order_by("resolution_due_at", "pk")[:WATCHLIST_ROWS]
    ]
    return {"rows": rows, "count": late.count()}


def _by_status(qs, window):
    """{status code: tickets raised in the window that stand at it}, a zero for a status with none."""
    counts = {row["key"]: row["total"] for row in metrics.group(qs, window, ["status"])}
    return {code: counts.get(code, 0) for code, _ in STATUSES}


def indicator_rows(period, year):
    """Section 5: each indicator over the period and the financial year to date."""
    rows = []
    for code, label, key, kind, target in INDICATORS:
        value = period[key]
        rows.append({
            "code": code, "label": label, "kind": kind, "target": target,
            "period": value, "fy": year[key],
            "progress": None if target is None or value is None else min(1.0, value / target),
        })
    return rows


# ─── The summary paragraph ──────────────────────────────────────────────────


def quarterly_summary(data):
    """Section 1's paragraph, written from the figures: the same data says the same thing."""
    now, flagged = data["overview"]["current"], len(data["overview"]["insights"])
    lines = _raised_lines(data)
    lines.append(f"Right now {plural(now['open_backlog'], 'ticket')} {is_are(now['open_backlog'])} open: "
                 f"{now['overdue']} overdue and {data['live']['on_hold']} on hold.")
    lines += _rating_lines(now)
    lines.append(f"Section 7 lists {plural(flagged, 'point')} the figures flag for attention."
                 if flagged else "Nothing in the figures falls below target.")
    return " ".join(lines)


def _raised_lines(data):
    """What was raised in the period, and how the settled part of it went."""
    now = data["overview"]["current"]
    where = {"Every campus": "across every campus", "Your campus": "at your campus"}.get(
        data["scope"], f"at {data['scope']}"
    )
    if not now["total"]:
        return [f"No maintenance tickets were raised {where} in the period."]
    lines = [
        f"In the period, {plural(now['total'], 'maintenance ticket')} {'was' if now['total'] == 1 else 'were'} "
        f"raised {where}{_change(data)}.",
        f"{now['settled']} of them ({format_value(now['completion_pct'], 'pct')}) "
        f"{is_are(now['settled'])} resolved or closed.",
    ]
    if now["resolution_sla_pct"] is not None:
        lines.append(f"{format_value(now['resolution_sla_pct'], 'pct')} of settled work finished on time, "
                     f"against a target of {metrics.SLA_TARGET_PCT}%.")
    if now["resolution_seconds_avg"]:
        lines.append(f"A ticket took {duration(now['resolution_seconds_avg'])} to resolve on average, "
                     f"time on hold left out.")
    return lines


def _change(data):
    """How the number raised compares with the period before; nothing when that had none."""
    total, before = data["overview"]["current"]["total"], data["overview"]["previous"]["total"]
    if not before:
        return ""
    if total == before:
        return f", the same as in {data['previous_label']}"
    return f", {'up' if total > before else 'down'} from {before} in {data['previous_label']}"


def technician_summary(data):
    """Section 4's paragraph of a technician's report, written from their figures."""
    t, name = data["totals"], data["name"]
    if not t["total"]:
        lines = [f"No jobs raised in the period were assigned to {name}."]
    else:
        lines = [f"{name} was assigned {plural(t['total'], 'job')} raised in the period and finished {t['settled']}."]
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
