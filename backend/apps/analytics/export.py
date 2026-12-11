"""
The downloadable reports: an Excel workbook and a PDF.

Both are drawn from `report_data`, which reads every figure from `metrics` over
`reporting_ticket_qs`, so a download says exactly what the reports page says
for the same role and period. The admin, manager, HOD and HOS get the
quarterly report, in numbered sections laid out as KSG's reports are; a
technician gets a report on their own work in the same style. The workbook has
a sheet per table, named by its section. Times are Kenyan time.
"""

import io
import re
from datetime import timedelta
from pathlib import Path
from xml.sax.saxutils import escape

from django.utils import timezone

from apps.accounts.identity import display_name
from apps.accounts.models import RoleAssignment, TechnicianTrade
from apps.common.roles import DESK_ROLES, EVERY_CAMPUS_ROLES
from apps.tickets.models import ACTIVE_STATUSES, LEVELS, PENDING_REASON_LABELS, STATUSES
from apps.tickets.scope import reporting_ticket_qs
from apps.tickets.sla import q_overdue, sla_outcome

from . import hotspots, overview, quality
from .sections import compared, plural
from .metrics import (
    REPEAT_DAYS, REPORT_TZ, SLA_TARGET_PCT, previous_window, bottlenecks, fy_to_date, group, holds, live, measured,
    movement, raised_in, totals,
)

# KSG brand colours. White on KSG Brown is 5.70:1.
KSG_BROWN = "7F622C"
# Text is dark, never brown; a note or a label is grey.
INK = "222222"
MUTED = "666666"
# The pale olive of a section band and a table's heading row, and the line under it.
KSG_BAND = "F1F3E3"
KSG_HEAD = "EBEFD6"
KSG_HEAD_LINE = "C5CC98"
KSG_LIME = "B9BF1E"

ORGANISATION = "KENYA SCHOOL OF GOVERNMENT"
UNIT = "Administration Department, Maintenance Section"
# Printed at the top left of every PDF when the file is there.
LOGO = Path(__file__).resolve().parent / "assets" / "ksg-logo.png"

# The roles that download a report, in both formats.
REPORT_ROLES = ("admin", "manager", "hod", "hos", "technician")

# Who signs every report, in order: (step, office).
SIGNATORIES = [
    ("Prepared by", "Head of Section (HOS), Maintenance"),
    ("Approved by", "Head of Department (HOD), Administration"),
]

# "On hold", as the app says it, rather than the model's "Pending".
STATUS_LABELS = {**dict(STATUSES), "pending": "On hold"}
LEVEL_LABELS = dict(LEVELS)

# How many rows the waiting, watchlist and jobs tables print; the workbook has every ticket.
WAITING_ROWS = 8
WATCHLIST_ROWS = 12
JOB_ROWS = 40

# The columns of every breakdown sheet and table, in order: (key, heading).
# Each table's headings, written once: the workbook and the PDF print the same columns under the same words.
STATUS_HEADINGS = ["Status", "Tickets"]
PRIORITY_HEADINGS = ["Priority", "Tickets"]
MOVEMENT_HEADINGS = ["In the period", "Times"]
LIVE_HEADINGS = ["Right now", "Tickets"]
HOLD_HEADINGS = ["Reason", "On hold now", "By trade", "Oldest hold since"]
HELD_HEADINGS = ["Reason", "Placed", "Released", "Average hold", "Still held at period end", "By trade"]
WAITING_HEADINGS = ["Ticket", "Campus", "Service", "Facility", "Status", "Waiting on", "Clock started", "Days"]
SETTLED_HEADINGS = ["Trade", "Settled"]
SERVICE_HEADINGS = ["Figure", "Value"]
HEALTH_HEADINGS = ["Building", "Campus", "Type", "Faults", "By trade", "Keeps coming back", "Suggests", "Open now"]
INDICATOR_HEADINGS = ["Code", "Indicator", "Target", "Period", "Financial year to date", "Progress"]
CAMPUS_HEADINGS = ["Campus", "Raised", "Open now", "Overdue", "With HOD", "Resolved on time", "Time to resolve",
                   "Rating", "Technicians", "Jobs per technician"]
TECHNICIAN_HEADINGS = ["Technician", "Jobs", "Open now", "Resolved on time", "Time to resolve", "Rating"]
TRADE_HEADINGS = ["Trade", "Raised", "Settled", "Resolved on time", "Rating"]
ATTENTION_HEADINGS = ["About", "Point"]
WATCHLIST_HEADINGS = ["Ticket", "Campus", "Service", "Facility", "Due", "Days late", "Level", "With"]
JOB_HEADINGS = ["Raised", "Ticket", "Service", "Where", "Status", "Outcome"]
# The technician's jobs by issue: (key, heading, kind).
ISSUE_COLUMNS = [
    ("total", "Raised", "count"), ("settled", "Settled", "count"), ("open", "Open", "count"),
    ("resolution_sla_pct", "Resolved on time", "pct"), ("resolution_seconds_avg", "Time to resolve", "duration"),
    ("escalated", "Escalated", "count"), ("rating_avg", "Rating", "number"),
]
MONTH_HEADINGS = ["Month", "Requests", "Resolved within target", "Resolved late", "Within target"]
FINDING_HEADINGS = ["About", "Finding"]
CASE_HEADINGS = ["Issue", "Facility", "Campus", "Where", "Times", "How often", "Suggested"]


def facility_headings(months):
    """The busiest facilities' headings, each trend month short ("Sep") so the PDF's narrow columns hold it."""
    return ["Facility", "Type", "Campus", "Jobs", "Most frequent issue", "Times", "Repeats", *(m[:3] for m in months)]


def trade_campus_headings(trades):
    """The trades-by-campus grid's headings: a column per trade, then the campus's total."""
    return ["Campus", *trades, "All"]


def kind_headings(types):
    """The kind-of-work grid's headings: a column per facility type."""
    return ["Kind of work", *types]


def status_rows(by_status):
    """(label, count) for each status the period's tickets stand at, open said as nobody has it yet."""
    return [("Not yet assigned" if code == "open" else STATUS_LABELS[code], n) for code, n in by_status.items()]

# The service indicators section 5 reports: (code, indicator, figure, kind, target %).
# Only the on-time share has an agreed target; the others print "Not set".
INDICATORS = [
    ("M1", "Settled work resolved on time", "resolution_sla_pct", "pct", SLA_TARGET_PCT),
    ("M2", "Tickets assigned within the response target", "response_sla_pct", "pct", None),
    ("M3", "Tickets raised that are now settled", "completion_pct", "pct", None),
    ("M4", "Average requester rating, of 5", "rating_avg", "number", None),
    ("M5", "Settled work that missed its deadline", "missed", "count", None),
    ("M6", "Tickets escalated past the technician", "escalated", "count", None),
]

# Section 3's movement table: (key in `metrics.movement`, row label).
MOVEMENT_ROWS = [
    ("assigned", "Handed to a technician"),
    ("reassigned", "Reassigned"),
    ("resolved", "Marked resolved"),
    ("closed", "Closed"),
    ("reopened", "Reopened"),
    ("escalated_hos", "Escalated to the HOS"),
    ("escalated_hod", "Escalated to the HOD"),
]

# Section 3's live table: (key in `metrics.live`, row label). The first three
# add up to the open total; the last two are parts of it.
LIVE_ROWS = [
    ("waiting", "Waiting for a technician"),
    ("with_technician", "With a technician"),
    ("on_hold", "On hold"),
]
LIVE_PARTS = [
    ("overdue", "Of which overdue"),
    ("at_hod", "Of which with the HOD"),
]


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


# Characters Excel refuses in a cell, which would fail the whole download.
_ILLEGAL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f]")
# A cell starting with one of these is read by Excel as a formula.
_FORMULA_LEADS = ("=", "+", "-", "@", "\t", "\r")


def cell_text(value):
    """Text that is safe in a spreadsheet cell, from anything a person typed.

    Strips the control characters Excel rejects, and quotes a leading formula
    character so `=HYPERLINK(...)` in a comment stays text.
    """
    if not isinstance(value, str):
        return value
    value = _ILLEGAL.sub("", value)
    return "'" + value if value.startswith(_FORMULA_LEADS) else value


def local(dt):
    """A naive Kenyan-time datetime for a cell, or None."""
    return timezone.localtime(dt, REPORT_TZ).replace(tzinfo=None) if dt else None


def long_date(dt):
    """1 October 2026."""
    return f"{dt.day} {dt:%B %Y}"


def short_date(dt):
    """1 Oct 2026."""
    return f"{dt.day} {dt:%b %Y}"


# ─── The period ─────────────────────────────────────────────────────────────


def fy_name(fy):
    """2026/27, for the financial year starting in 2026."""
    return f"{fy}/{(fy + 1) % 100:02d}"


def period_words(window, now):
    """How a report names its period, as a dict.

    `kind` is "quarter", "year" or "range"; `title` is the line under the
    report's heading, `short` the footer's, `slug` the file name's, and
    `running` whether a financial period has not ended yet.
    """
    period = window.get("period")
    if period:
        fy, quarter = period["fy"], period["quarter"]
        span = f"({long_date(local(period['from']))} to {long_date(local(period['to']))})"
        running = period["to"] > now
        if quarter:
            return {"kind": "quarter", "title": f"Financial Year {fy_name(fy)}, Quarter {quarter} {span}",
                    "short": f"FY {fy_name(fy)} Q{quarter}", "slug": f"fy{fy}-{(fy + 1) % 100:02d}-q{quarter}",
                    "running": running}
        return {"kind": "year", "title": f"Financial Year {fy_name(fy)} {span}", "short": f"FY {fy_name(fy)}",
                "slug": f"fy{fy}-{(fy + 1) % 100:02d}", "running": running}
    start, end = local(window["from"]), local(window["to"])
    return {"kind": "range", "title": f"{long_date(start)} to {long_date(end)}",
            "short": f"{short_date(start)} to {short_date(end)}",
            "slug": f"{start:%Y-%m-%d}-to-{end:%Y-%m-%d}", "running": False}


REPORT_NAMES = {
    # kind: (heading, footer name)
    "quarter": ("QUARTERLY REPORT ON MAINTENANCE SERVICES", "Quarterly Report"),
    "year": ("ANNUAL REPORT ON MAINTENANCE SERVICES", "Annual Report"),
    "range": ("REPORT ON MAINTENANCE SERVICES", "Maintenance Report"),
}
NEXT_PERIOD = {"quarter": "the next quarter", "year": "the next financial year", "range": "the next period"}


# ─── The data ───────────────────────────────────────────────────────────────


def _ticket_rows(qs, window):
    """One row per ticket raised in the window, oldest first."""
    tickets = (
        measured(raised_in(qs, window))
        .select_related(
            "requester_campus", "trade", "service_item__item", "facility",
            "raised_by", "assigned_to", "priority",
        )
        .order_by("created_at")
    )
    rows = []
    for t in tickets:
        rows.append(
            {
                "ticket_no": t.ticket_no,
                "campus": t.requester_campus.name,
                "trade": t.trade.name,
                "service": t.service_item.label,
                "facility": t.facility.name,
                "where": t.location_detail,
                "raised_by": display_name(t.raised_by),
                "assigned_to": display_name(t.assigned_to) if t.assigned_to else "",
                "priority": t.priority.name,
                "status": STATUS_LABELS.get(t.status, t.status),
                "status_code": t.status,
                "level": LEVEL_LABELS.get(t.current_level, t.current_level),
                "hold_reason": PENDING_REASON_LABELS.get(t.pending_reason, ""),
                "raised": local(t.created_at),
                "assigned": local(t.first_assigned_at),
                "resolved": local(t.resolved_at),
                "due": local(t.resolution_due_at),
                "sla": (sla_outcome(t) or "").capitalize(),
                "rating": t.rating,
                "rating_comment": t.rating_comment,
            }
        )
    return rows


def _live(qs):
    return qs.filter(status__in=ACTIVE_STATUSES).select_related(
        "requester_campus", "service_item__item", "facility", "assigned_to",
    )


def waiting_on(ticket):
    """Who or what a live ticket is waiting on, in words."""
    if ticket.status == "open":
        return "Assignment by the HOS"
    if ticket.status == "pending":
        return f"On hold: {PENDING_REASON_LABELS.get(ticket.pending_reason, ticket.pending_reason)}"
    return display_name(ticket.assigned_to) if ticket.assigned_to else "Nobody"


def _waiting(qs, now):
    """The live tickets whose clock has run longest, and how many are live."""
    live = _live(qs)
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


def _watchlist(qs, now):
    """Overdue work, most overdue first, and how much of it there is."""
    late = _live(qs).filter(q_overdue(now))
    rows = [
        {
            "ticket_no": t.ticket_no, "campus": t.requester_campus.name, "service": t.service_item.label,
            "facility": t.facility.name, "due": local(t.resolution_due_at),
            "days_late": (now - t.resolution_due_at).days, "level": LEVEL_LABELS[t.current_level],
            "level_code": t.current_level,
            "with": display_name(t.assigned_to) if t.assigned_to else "Not assigned",
        }
        for t in late.order_by("resolution_due_at", "pk")[:WATCHLIST_ROWS]
    ]
    return {"rows": rows, "count": late.count()}


def _by_status(qs, window):
    by_status = {row["key"]: row["total"] for row in group(qs, window, ["status"])}
    return {code: by_status.get(code, 0) for code, _ in STATUSES}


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


def overview_summary(data):
    """Section 1's paragraph, written from the figures: the same data says the same thing."""
    ov = data["overview"]
    now, before = ov["current"], ov["previous"]
    where = {"Every campus": "across every campus", "Your campus": "at your campus"}.get(
        data["scope"], f"at {data['scope']}"
    )
    total = now["total"]
    if not total:
        lines = [f"No maintenance tickets were raised {where} in the period."]
    else:
        change = ""
        if before["total"] and before["total"] != total:
            change = (f", {'up' if total > before['total'] else 'down'} from {before['total']} "
                      f"in {data['previous_label']}")
        elif before["total"]:
            change = f", the same as in {data['previous_label']}"
        lines = [
            f"In the period, {plural(total, 'maintenance ticket')} {'was' if total == 1 else 'were'} "
            f"raised {where}{change}.",
            f"{now['settled']} of them ({_cell(now['completion_pct'], 'pct')}) "
            f"{'is' if now['settled'] == 1 else 'are'} resolved or closed.",
        ]
        if now["resolution_sla_pct"] is not None:
            lines.append(f"{_cell(now['resolution_sla_pct'], 'pct')} of settled work finished on time, "
                         f"against a target of {ov['target_pct']}%.")
        if now["resolution_seconds_avg"]:
            lines.append(f"A ticket took {duration(now['resolution_seconds_avg'])} to resolve on average, "
                         f"time on hold left out.")
    held = data["live"]["on_hold"]
    lines.append(f"Right now {plural(now['open_backlog'], 'ticket')} "
                 f"{'is' if now['open_backlog'] == 1 else 'are'} open: "
                 f"{now['overdue']} overdue and {held} on hold.")
    if now["rating_count"]:
        lines.append(f"Requesters rated the work {_cell(now['rating_avg'], 'number')} out of 5 "
                     f"over {plural(now['rating_count'], 'rating')}.")
    flagged = len(ov["insights"])
    lines.append(f"Section 7 lists {plural(flagged, 'point')} the figures flag for attention."
                 if flagged else "Nothing in the figures falls below target.")
    return " ".join(lines)


def technician_summary(data):
    """Section 4's paragraph of a technician's report, written from their figures."""
    t, name = data["totals"], data["name"]
    if not t["total"]:
        lines = [f"No jobs raised in the period were assigned to {name}."]
    else:
        lines = [f"{name} was assigned {plural(t['total'], 'job')} raised in the period and finished {t['settled']}."]
        if t["resolution_sla_pct"] is not None:
            lines.append(f"{_cell(t['resolution_sla_pct'], 'pct')} of finished jobs met their deadline "
                         f"and {t['missed']} missed it, against a target of {SLA_TARGET_PCT}% on time.")
    late = f", {t['overdue']} of them overdue" if t["overdue"] else ""
    lines.append(f"{plural(t['open_backlog'], 'job')} {'is' if t['open_backlog'] == 1 else 'are'} active now{late}.")
    if t["rating_count"]:
        lines.append(f"Requesters rated the work {_cell(t['rating_avg'], 'number')} out of 5 "
                     f"over {plural(t['rating_count'], 'rating')}.")
    return " ".join(lines)


def _heading(user, role, window, campus, now) -> dict:
    """What every report says it covers, and when it was made."""
    return {
        "scope": scope_label(user, role, campus),
        "period": period_words(window, now),
        "from": local(window["from"]),
        "to": local(window["to"]),
        "generated": local(now),
    }


def report_data(user, role, window, campus=None, campus_ids=None):
    """Everything both formats print, for this caller, period and campus.

    `campus_ids` are the campuses an HOS or HOD runs, for their technician rows.
    """
    qs = reporting_ticket_qs(user, role)
    if campus:
        qs = qs.filter(requester_campus=campus)
    now = timezone.now()
    heading = {
        **_heading(user, role, window, campus, now),
        "bucket": window["bucket"],
        "previous_label": compared(window, previous_window(window))[1],
    }
    period = heading["period"]
    # The desk roles get the quarterly report; a technician a report on their own jobs.
    if role in DESK_ROLES:
        ov = overview.build(qs, window, role, campus_ids)
        title, document = REPORT_NAMES[period["kind"]]
        priority_rows = sorted(group(qs, window, ["priority"]), key=lambda r: r["key"], reverse=True)
        data = {
            **heading,
            "title": title,
            "document": document,
            "overview": ov,
            "by_status": _by_status(qs, window),
            "by_priority": [(row["label"], row["total"]) for row in priority_rows],
            "movement": movement(qs, window),
            "held": holds(qs, window),
            "live": live(qs),
            "waiting": _waiting(qs, now),
            "watchlist": _watchlist(qs, now),
            "indicators": indicator_rows(ov["current"], totals(qs, fy_to_date(window))),
            "tickets": _ticket_rows(qs, window),
        }
        data["summary"] = overview_summary(data)
        return data
    links = TechnicianTrade.objects.filter(user=user).select_related("campus", "trade").order_by(
        "campus__name", "trade__name"
    )
    data = {
        **heading,
        "title": "TECHNICIAN WORK REPORT",
        "document": "Work Report",
        "name": display_name(user),
        "areas": [(link.trade.name, link.campus.name) for link in links],
        "totals": totals(qs, window),
        "by_status": _by_status(qs, window),
        "by_issue": group(qs, window, ["service_item"]),
        "holds": bottlenecks(qs),
        "tickets": _ticket_rows(qs, window),
    }
    data["summary"] = technician_summary(data)
    return data


def management_data(user, role, qs, window, campus=None, trade=None):
    """Service quality (M1) and facilities and recurring issues (M2), as both management downloads print them,
    over `qs` already narrowed."""
    heading = _heading(user, role, window, campus, timezone.now())
    figures = quality.build(qs, window)
    return {
        **heading,
        "scope": f"{heading['scope']}, {trade.name}" if trade else heading["scope"],
        "title": "SERVICE QUALITY AND FACILITIES REPORT",
        "document": "Service Quality and Facilities Report",
        "file": "service-quality",
        "quality": figures,
        "hotspots": hotspots.build(qs, window, facility_rows=None, case_rows=None),
        "summary": ("Requests, how many were resolved within target, how late the rest were, what is open past "
                    "target now, and satisfaction; what management should know follows the figures; then the "
                    "facilities with the most jobs and the issues that keep coming back at one place.")
        if figures["findings"] else NOTHING_RAISED,
    }


NOTHING_RAISED = "Nothing was raised in the period."
# What each kind of finding is called in the workbook and the PDF; mirrors FINDING in ServiceQualityPage.tsx.
FINDING_NAMES = {
    "improving": "Improving", "slipping": "Slipping", "steady": "Steady", "below_target": "Below target",
    "on_target": "On target", "satisfaction": "Satisfaction", "unrated": "Unrated", "too_few": "Too early",
    "unsettled": "Not settled",
}
QUALITY_COLUMNS = [
    ("requests", "Requests", "number"), ("resolved", "Resolved", "number"),
    ("within_pct", "Within target", "pct"), ("open_late", "Open past target", "number"),
    ("rating_avg", "Rating", "number"), ("rating_count", "Ratings", "number"),
]


def quality_cards(q):
    """The five headline figures, (label, value, detail), as the page's cards say them."""
    c = q["cards"]
    within = _cell(c["within_pct"], "pct")
    before = "" if c["within_pct_before"] is None else f" · {c['within_pct_before']}% in {q['previous_label']}"
    median = "none past target" if c["late_median_seconds"] is None else f"median {duration(c['late_median_seconds'])} past target"
    oldest = "none right now" if c["overdue_oldest_seconds"] is None else f"oldest {duration(c['overdue_oldest_seconds'])} past target"
    rating = "—" if c["rating_avg"] is None else f"{c['rating_avg']:.1f}"
    rated = "" if c["rated_pct"] is None else f" · {c['rated_pct']}% of resolved"
    return [
        ("Requests", str(c["requests"]), f"{c['resolved']} resolved · {c['open']} still open"),
        ("Resolved within target", within, f"{c['met']} of {c['measurable']}{before}"),
        ("Resolved late", str(c["late"]), median),
        ("Open past target", str(c["overdue"]), oldest),
        ("Satisfaction", rating, f"from {plural(c['rating_count'], 'rating')}{rated}"),
    ]


def hotspot_cards(h):
    """The facilities tab's four headline figures, (label, value, detail), as its cards say them."""
    c = h["cards"]
    busiest, issue = c["busiest"], c["issue"]
    return [
        ("Facilities with repeats", str(c["facilities_with_repeats"]), f"of {c['facilities_with_jobs']} with any job"),
        ("Repeat jobs", "—" if c["repeat_pct"] is None else f"{c['repeat_pct']}%", f"same issue, same place, within {REPEAT_DAYS} days"),
        ("Busiest facility", plural(busiest["jobs"], "job") if busiest else "—", f"{busiest['name']}, {busiest['campus']}" if busiest else ""),
        ("Most frequent issue", plural(issue["jobs"], "job") if issue else "—",
         f"{issue['name']}, at {plural(issue['facilities'], 'facility', 'facilities')}" if issue else ""),
    ]


def summary_rows(data):
    """A technician's headline figures as (label, value, kind), kind naming the format.

    About their own work: how many jobs, how fast, how many on time, and how
    they were rated.
    """
    t = data["totals"]
    s = data["by_status"]
    return [
        ("Jobs assigned to me", t["total"], "count"),
        ("Active now", t["open_backlog"], "count"),
        ("Overdue now", t["overdue"], "count"),
        ("Jobs finished", t["settled"], "count"),
        ("Resolved on time", t["resolution_sla_pct"], "pct"),
        ("Missed deadlines", t["missed"], "count"),
        ("Time to resolve", t["resolution_seconds_avg"], "duration"),
        ("Assigned", s["assigned"], "count"),
        ("In progress", s["in_progress"], "count"),
        ("On hold", s["pending"], "count"),
        ("Resolved", s["resolved"], "count"),
        ("Closed", s["closed"], "count"),
        ("Escalated, now with the HOS", t["escalated_hos"], "count"),
        ("Escalated, now with the HOD", t["escalated_hod"], "count"),
        ("Average rating (of 5)", t["rating_avg"], "number"),
        ("Ratings given", t["rating_count"], "count"),
    ]


def report_headline(ov):
    """The Reports page's stat cards as (label, value, before, kind, note).

    `before` is the period before where the card shows it, else None.
    """
    now, before = ov["current"], ov["previous"]
    return [
        ("Raised", now["total"], before["total"], "count", "Tickets raised in the period"),
        ("Resolved", now["settled"], before["settled"], "count", "Of the tickets raised in the period"),
        ("On hold now", sum(row["total"] for row in ov["bottlenecks"]), None, "count", "Paused right now"),
        ("Resolved on time", now["resolution_sla_pct"], before["resolution_sla_pct"], "pct",
         "Settled work, by its deadline"),
        ("Time to resolve", now["resolution_seconds_avg"], before["resolution_seconds_avg"], "duration",
         "Holds left out"),
        ("Rating", now["rating_avg"], None, "number", f"{now['rating_count']} ratings"),
    ]


def service_rows(now):
    """Section 4's service delivered table as (label, value, kind)."""
    return [
        ("Resolved on time", now["resolution_sla_pct"], "pct"),
        ("Responded on time", now["response_sla_pct"], "pct"),
        ("Missed deadlines", now["missed"], "count"),
        ("Time to respond", now["response_seconds_avg"], "duration"),
        ("Time to resolve", now["resolution_seconds_avg"], "duration"),
        ("Ratings given", now["rating_count"], "count"),
    ]


INSIGHT_KINDS = {
    "campus": "Campus", "trade": "Trade", "technician": "Technician", "staffing": "Staffing",
    "facility": "Facility", "escalated": "Escalated",
}
# Each kind's (text, cell) colours, as the Reports page tints its first column.
INSIGHT_TONES = {
    "campus": ("#991B1B", "#FEF2F2"), "escalated": ("#991B1B", "#FEF2F2"),
    "trade": ("#92400E", "#FFFBEB"), "staffing": ("#92400E", "#FFFBEB"),
    "facility": ("#1E40AF", "#EFF6FF"), "technician": ("#5B21B6", "#F5F3FF"),
}
PLAIN_TONE = ("#374151", "#F9FAFB")

# A status, level or outcome pill's (text, fill) colours.
PILL_TONES = {
    "green": ("#1E6B2E", "#DCEFD9"),
    "amber": ("#8A5A00", "#FCEFC7"),
    "red": ("#A3161B", "#F8D7D7"),
    "blue": ("#1E4E8C", "#DCE8F7"),
    "grey": ("#4A4A4A", "#E9E9E9"),
}
STATUS_TONES = {
    "open": "blue", "assigned": "blue", "in_progress": "blue", "pending": "amber",
    "resolved": "green", "closed": "green",
}
LEVEL_TONES = {"technician": "grey", "hos": "amber", "hod": "red"}


def trades_text(row):
    """A Facility Health row's trades in words: Plumbing 5 · Carpentry 1."""
    return " · ".join(f"{t['label']} {t['total']}" for t in row["trades"])


def duration(seconds):
    """A length of time as the app says every one: "40m", "2h 15m", then "3d 4h" from a day. Mirrors `duration`
    in the frontend's `utils/date.ts`."""
    if seconds is None:
        return "—"
    minutes = max(0, quality.whole(seconds / 60))
    hours, mins = divmod(minutes, 60)
    if hours == 0:
        return f"{mins}m"
    if hours < 24:
        return f"{hours}h {mins}m" if mins else f"{hours}h"
    days, hours = divmod(hours, 24)
    return f"{days}d {hours}h" if hours else f"{days}d"


def facility_pattern(row):
    """What keeps coming back at a building, or its time to resolve when nothing repeats."""
    if row["repeats"]:
        return ", ".join(f"{r['label']} {r['span']}" for r in row["repeats"])
    return f"Time to resolve {duration(row['resolution_seconds_avg'])}" if row["resolution_seconds_avg"] else "—"


def job_outcome(row):
    """A technician's job in a few words: how it finished, or what holds it."""
    if row["sla"] == "Met":
        return "Resolved on time"
    if row["sla"] == "Missed":
        return "Finished late"
    if row["sla"] == "Overdue":
        return "Overdue"
    if row["status_code"] == "pending" and row["hold_reason"]:
        return row["hold_reason"]
    return ""


def trend_buckets(start, end, bucket):
    """The first day of every day, week (from Monday) or month bucket that a period touches."""
    from datetime import date

    first = start.date()
    if bucket == "week":
        first -= timedelta(days=first.weekday())
    elif bucket == "month":
        first = first.replace(day=1)
    out, day = [], first
    while day <= end.date():
        out.append(day)
        if bucket == "month":
            day = date(day.year + day.month // 12, day.month % 12 + 1, 1)
        else:
            day += timedelta(days=7 if bucket == "week" else 1)
    return out


def bucket_label(day, bucket):
    """6 Oct for a day or a week; Oct 2026 for a month."""
    return f"{day:%b %Y}" if bucket == "month" else f"{day.day} {day:%b}"


def filename(data, extension):
    """e.g. helpdesk-report-nairobi-campus-fy2026-27-q2.pdf

    ASCII letters and digits only, so the name sits in a plain header.
    """
    slug = "".join(
        c if c.isascii() and c.isalnum() else "-" for c in data["scope"].lower()
    ).strip("-") or "report"
    while "--" in slug:
        slug = slug.replace("--", "-")
    return f"{data.get('file', 'helpdesk-report')}-{slug}-{data['period']['slug']}.{extension}"


def _cell(value, kind):
    if value is None:
        return "—"
    # Both as the web pages write them: "72.3%", "100%"; "1d 4h".
    if kind == "pct":
        return f"{value:g}%"
    if kind == "duration":
        return duration(value)
    if kind == "number":
        return f"{value:.2f}".rstrip("0").rstrip(".")
    return str(value)


# ─── Excel ──────────────────────────────────────────────────────────────────

PCT_FORMAT = "0.0%"
# Service quality's percentages, whole as its page shows them.
WHOLE_PCT_FORMAT = "0%"
DATE_FORMAT = "yyyy-mm-dd hh:mm"
TICKET_COLUMNS = [
    ("ticket_no", "Ticket"), ("campus", "Campus"), ("trade", "Trade"),
    ("service", "Service"), ("facility", "Facility"), ("where", "Where"),
    ("raised_by", "Raised by"), ("assigned_to", "Assigned to"),
    ("priority", "Priority"), ("status", "Status"), ("level", "Escalation level"),
    ("hold_reason", "Hold reason"), ("raised", "Raised"), ("assigned", "First assigned"),
    ("resolved", "Resolved"), ("due", "Resolution due"), ("sla", "SLA"),
    ("rating", "Rating"), ("rating_comment", "Rating comment"),
]


def _append(ws, values):
    """Add a row, every text value made safe for a cell."""
    ws.append([cell_text(v) for v in values])


def _header(ws, headings):
    """A table's heading row, in the PDF's olive, frozen above the rows."""
    from openpyxl.styles import Alignment, Border, Font, PatternFill, Side

    _append(ws, headings)
    for cell in ws[ws.max_row]:
        cell.font = Font(bold=True, color=INK)
        cell.fill = PatternFill("solid", fgColor=KSG_HEAD)
        cell.border = Border(bottom=Side(style="thin", color=KSG_HEAD_LINE))
        cell.alignment = Alignment(vertical="center")
    # An address, not `ws.cell(...)`: reading a cell creates the row.
    ws.freeze_panes = f"A{ws.max_row + 1}"


def _sheet(wb, name, headings):
    ws = wb.create_sheet(name)
    _header(ws, headings)
    return ws


def _widths(ws, minimum=10, maximum=48, skip=()):
    """Fit each column to its longest value; rows in `skip` hold prose and are left out."""
    from openpyxl.utils import get_column_letter

    for column in ws.columns:
        longest = max(
            (len(str(c.value)) for c in column if c.value is not None and c.row not in skip), default=0
        )
        ws.column_dimensions[get_column_letter(column[0].column)].width = max(
            minimum, min(maximum, longest + 2)
        )


def _put(cell, value, kind):
    if kind == "duration":
        cell.value = None if value is None else duration(value)
    elif kind in ("pct", "whole_pct"):
        # A fraction, so Excel's own percent arithmetic and formatting work.
        cell.value = None if value is None else value / 100
        cell.number_format = PCT_FORMAT if kind == "pct" else WHOLE_PCT_FORMAT
    else:
        cell.value = value


def _row(ws, values):
    """Add a row of (value, kind) pairs, each cell formatted for its kind."""
    r = ws.max_row + 1
    for i, (value, kind) in enumerate(values, start=1):
        _put(ws.cell(row=r, column=i), cell_text(value), kind)


def _total_row(ws, values):
    from openpyxl.styles import Font, PatternFill

    _append(ws, values)
    for cell in ws[ws.max_row]:
        cell.font = Font(bold=True)
        cell.fill = PatternFill("solid", fgColor=KSG_HEAD)


def _cover(ws, data):
    """The letterhead, what the report covers, and its summary paragraph.

    Returns the rows that hold prose, for `_widths` to leave out.
    """
    from openpyxl.styles import Alignment, Font

    _append(ws, [ORGANISATION])
    ws.cell(row=1, column=1).font = Font(bold=True, size=14, color=INK)
    _append(ws, [UNIT])
    ws.cell(row=2, column=1).font = Font(italic=True, color=MUTED)
    _append(ws, [data["title"]])
    ws.cell(row=3, column=1).font = Font(bold=True, size=12, color=INK)
    _append(ws, [data["period"]["title"]])
    _append(ws, [])
    _append(ws, ["Covers", data["scope"]])
    _append(ws, ["Period", f"{data['from']:%d %b %Y} to {data['to']:%d %b %Y}"])
    _append(ws, ["Generated", data["generated"]])
    ws.cell(row=ws.max_row, column=2).number_format = DATE_FORMAT
    _append(ws, ["Times are in Kenyan time (EAT)."])
    _append(ws, [])
    _append(ws, ["Summary"])
    ws.cell(row=ws.max_row, column=1).font = Font(bold=True, color=INK)
    _append(ws, [data["summary"]])
    prose = ws.max_row
    ws.merge_cells(start_row=prose, start_column=1, end_row=prose, end_column=6)
    ws.cell(row=prose, column=1).alignment = Alignment(wrap_text=True, vertical="top")
    ws.row_dimensions[prose].height = 15 * (len(data["summary"]) // 95 + 1)
    _append(ws, [])
    return {1, 2, 3, 4, prose}


def _pairs_sheet(wb, name, headings, rows, total=None, after=()):
    """A sheet of (label, value) rows, then a bold `total` row when given, then the rows `after` it."""
    ws = _sheet(wb, name, headings)
    for row in rows:
        _append(ws, list(row))
    if total:
        _total_row(ws, list(total))
    for row in after:
        _append(ws, list(row))
    _widths(ws)


def _holds_sheet(wb, name, holds):
    ws = _sheet(wb, name, HOLD_HEADINGS)
    for row in holds:
        _append(ws, [row["label"], row["total"], trades_text(row), local(row["since"])])
        ws.cell(row=ws.max_row, column=4).number_format = DATE_FORMAT
    _widths(ws)


def _tickets_sheet(wb, name, tickets):
    ws = _sheet(wb, name, [h for _, h in TICKET_COLUMNS])
    dated = {"raised", "assigned", "resolved", "due"}
    for row in tickets:
        _append(ws, [row[key] for key, _ in TICKET_COLUMNS])
        for i, (key, _) in enumerate(TICKET_COLUMNS, start=1):
            if key in dated:
                ws.cell(row=ws.max_row, column=i).number_format = DATE_FORMAT
    ws.auto_filter.ref = ws.dimensions
    _widths(ws, minimum=12)


def _saved(wb) -> bytes:
    buffer = io.BytesIO()
    wb.save(buffer)
    return buffer.getvalue()


def build_workbook(data) -> bytes:
    """The workbook: the summary first, a sheet per table in section order, then every ticket."""
    if "overview" in data:
        return _overview_workbook(data)
    from openpyxl import Workbook

    wb = Workbook()
    ws = wb.active
    ws.title = "1 Overview"
    prose = _cover(ws, data)
    _header(ws, ["Figure", "Value"])
    for label, value, kind in summary_rows(data):
        _append(ws, [label])
        _put(ws.cell(row=ws.max_row, column=2), value, kind)
    _append(ws, [])
    _append(ws, ["Durations read hours:minutes. Response is raised to first assigned; "
                 "resolution is raised to resolved, with time on hold left out."])
    _widths(ws, skip=prose | {ws.max_row})

    _pairs_sheet(wb, "2 Areas of work", ["Trade", "Campus"], data["areas"])

    ws = _sheet(wb, "3 Jobs", JOB_HEADINGS)
    for j in data["tickets"]:
        _append(ws, [j["raised"], j["ticket_no"], j["service"], f"{j['facility']}, {j['campus']}", j["status"],
                     job_outcome(j)])
        ws.cell(row=ws.max_row, column=1).number_format = DATE_FORMAT
    _widths(ws)

    ws = _sheet(wb, "4 By issue", ["Issue"] + [h for _, h, _ in ISSUE_COLUMNS])
    for row in data["by_issue"]:
        _row(ws, [(row["label"], "text")] + [(row.get(key), kind) for key, _, kind in ISSUE_COLUMNS])
    _widths(ws)

    _holds_sheet(wb, "5 On hold", data["holds"])
    _tickets_sheet(wb, "Tickets", data["tickets"])
    return _saved(wb)


def build_management_workbook(data) -> bytes:
    """Service quality as a workbook: the cards and findings, then a sheet each for months, sections and campuses."""
    from openpyxl import Workbook

    q = data["quality"]
    wb = Workbook()
    ws = wb.active
    ws.title = "1 Summary"
    prose = _cover(ws, data)
    _header(ws, ["Figure", "Value", "Detail"])
    for label, value, detail in quality_cards(q) + hotspot_cards(data["hotspots"]):
        _append(ws, [label, value, detail])
    _append(ws, [])
    _header(ws, FINDING_HEADINGS)
    for finding in q["findings"]:
        _append(ws, [FINDING_NAMES[finding["kind"]], finding["text"]])
    _widths(ws, maximum=90, skip=prose)

    ws = _sheet(wb, "2 By month", MONTH_HEADINGS)
    for m in q["months"]:
        _row(ws, [(m["label"], None), (m["total"], None), (m["met"], None), (m["missed"], None),
                  (m["resolution_sla_pct"], "whole_pct")])
    _widths(ws)

    for name, heading, rows in (("3 By section", "Section", q["sections"]), ("4 By campus", "Campus", q["campuses"])):
        ws = _sheet(wb, name, [heading] + [h for _, h, _ in QUALITY_COLUMNS])
        for row in rows:
            _row(ws, [(row["label"], None)] + [(row[key], "whole_pct" if kind == "pct" else None) for key, _, kind in QUALITY_COLUMNS])
        _widths(ws)

    h = data["hotspots"]
    ws = _sheet(wb, "5 Facilities", facility_headings(h["trend_months"]))
    for f in h["facilities"]:
        issue = f["issue"] or {"name": "", "count": None}
        _append(ws, [f["name"], f["type"], f["campus"], f["jobs"], issue["name"], issue["count"], f["repeats"], *f["trend"]])
    _widths(ws)
    ws = _sheet(wb, "6 Same issue, same place", CASE_HEADINGS)
    for c in h["cases"]:
        _append(ws, [c["issue"], c["facility"], c["campus"], c["location"] or "No place given", c["count"], c["span"], c["note"]])
    _widths(ws)
    ws = _sheet(wb, "7 By kind and type", kind_headings(h["grid"]["types"]))
    for row in h["grid"]["rows"]:
        _append(ws, [row["trade"]] + [row["jobs"].get(t, 0) for t in h["grid"]["types"]])
    _widths(ws)
    return _saved(wb)


def _overview_workbook(data) -> bytes:
    """The quarterly report as a workbook: a sheet per table, named by its section, then every ticket."""
    from openpyxl import Workbook

    ov = data["overview"]
    wb = Workbook()

    ws = wb.active
    ws.title = "1 Summary"
    prose = _cover(ws, data)
    _header(ws, ["Figure", "Value", "Period before", "Note"])
    for label, value, before, kind, note in report_headline(ov):
        _row(ws, [(label, "text"), (value, kind), (before, kind), (note, "text")])
    _widths(ws, maximum=60, skip=prose)

    _pairs_sheet(wb, "2 Status", STATUS_HEADINGS, status_rows(data["by_status"]),
                 total=("Total", sum(data["by_status"].values())))
    _pairs_sheet(wb, "2 Priority", PRIORITY_HEADINGS, data["by_priority"],
                 total=("Total", sum(n for _, n in data["by_priority"])))
    _pairs_sheet(wb, "3 Movement", MOVEMENT_HEADINGS,
                 [(label, data["movement"][key]) for key, label in MOVEMENT_ROWS])
    _pairs_sheet(wb, "3 Live now", LIVE_HEADINGS,
                 [(label, data["live"][key]) for key, label in LIVE_ROWS],
                 total=("Open now", data["live"]["open_now"]),
                 after=[(label, data["live"][key]) for key, label in LIVE_PARTS])

    _holds_sheet(wb, "3 On hold", ov["bottlenecks"])

    ws = _sheet(wb, "3 Holds in the period", HELD_HEADINGS)
    for row in data["held"]:
        _row(ws, [(row["label"], "text"), (row["placed"], "count"), (row["released"], "count"),
                  (row["held_seconds_avg"], "duration"), (row["still_held"], "count"), (trades_text(row), "text")])
    _widths(ws)

    ws = _sheet(wb, "3 Waiting longest", WAITING_HEADINGS)
    for row in data["waiting"]["rows"]:
        _append(ws, [row["ticket_no"], row["campus"], row["service"], row["facility"], row["status"],
                     row["waiting_on"], row["since"], row["days"]])
        ws.cell(row=ws.max_row, column=7).number_format = DATE_FORMAT
    _widths(ws)

    _pairs_sheet(wb, "4 Settled by trade", SETTLED_HEADINGS, [(row["label"], row["settled"]) for row in ov["trades"]],
                 total=("Total settled", sum(row["settled"] for row in ov["trades"])))

    ws = _sheet(wb, "4 Service delivered", SERVICE_HEADINGS)
    for label, value, kind in service_rows(ov["current"]):
        _row(ws, [(label, "text"), (value, kind)])
    _widths(ws)

    ws = _sheet(wb, "4 Tickets raised", ["From", "Raised", "Settled"])
    for point in ov["trend"]:
        _append(ws, [local(point["bucket"]), point["total"], point["settled"]])
        ws.cell(row=ws.max_row, column=1).number_format = "yyyy-mm-dd"
    _widths(ws, minimum=12)

    ws = _sheet(wb, "4 Facility Health", HEALTH_HEADINGS)
    for row in ov["facilities"]:
        _append(ws, [row["label"], row["campus"], row["type"], row["total"], trades_text(row),
                     facility_pattern(row), row["suggestion"], row["open_now"]])
    _widths(ws)

    ws = _sheet(wb, "5 Indicators", INDICATOR_HEADINGS)
    for row in data["indicators"]:
        _row(ws, [(row["code"], "text"), (row["label"], "text"),
                  (row["target"], "pct") if row["target"] is not None else ("Not set", "text"),
                  (row["period"], row["kind"]), (row["fy"], row["kind"]),
                  (None if row["progress"] is None else row["progress"] * 100, "whole_pct")])
    _widths(ws)

    if "campuses" in ov:
        ws = _sheet(wb, "6 Campuses", CAMPUS_HEADINGS)
        for row in ov["campuses"]:
            _row(ws, [(row["label"], "text"), (row["total"], "count"), (row["open_now"], "count"),
                      (row["overdue"], "count"), (row["at_hod"], "count"), (row["resolution_sla_pct"], "pct"),
                      (row["resolution_seconds_avg"], "duration"), (row["rating_avg"], "number"),
                      (row["technicians"], "count"), (row["jobs_each"], "number")])
        _widths(ws)

    if "technicians" in ov:
        ws = _sheet(wb, "6 Technicians", TECHNICIAN_HEADINGS)
        for row in ov["technicians"]:
            _row(ws, [(row["label"], "text"), (row["total"], "count"), (row["open_now"], "count"),
                      (row["resolution_sla_pct"], "pct"), (row["resolution_seconds_avg"], "duration"),
                      (row["rating_avg"], "number")])
        _widths(ws)

    ws = _sheet(wb, "6 Trades", TRADE_HEADINGS)
    for row in ov["trades"]:
        _row(ws, [(row["label"], "text"), (row["total"], "count"), (row["settled"], "count"),
                  (row["resolution_sla_pct"], "pct"), (row["rating_avg"], "number")])
    _widths(ws)

    if "trade_by_campus" in ov:
        grid = ov["trade_by_campus"]
        ws = _sheet(wb, "6 Trades by campus", trade_campus_headings(grid["trades"]))
        for row in grid["rows"]:
            _append(ws, [row["campus"], *(row["counts"].get(t, 0) for t in grid["trades"]), row["total"]])
        _total_row(ws, ["All", *(grid["totals"].get(t, 0) for t in grid["trades"]), grid["total"]])
        _widths(ws)

    ws = _sheet(wb, "7 Attention", ATTENTION_HEADINGS)
    for item in ov["insights"]:
        _append(ws, [INSIGHT_KINDS.get(item["kind"], item["kind"]), item["text"]])
    _widths(ws, maximum=100)

    ws = _sheet(wb, "8 Watchlist", WATCHLIST_HEADINGS)
    for row in data["watchlist"]["rows"]:
        _append(ws, [row["ticket_no"], row["campus"], row["service"], row["facility"], row["due"],
                     row["days_late"], row["level"], row["with"]])
        ws.cell(row=ws.max_row, column=5).number_format = DATE_FORMAT
    _widths(ws)

    _tickets_sheet(wb, "Tickets", data["tickets"])
    return _saved(wb)


# ─── PDF ────────────────────────────────────────────────────────────────────


def build_pdf(data) -> bytes:
    """The report as KSG lays one out: letterhead, numbered sections, sign-off."""
    from reportlab.graphics.charts.barcharts import VerticalBarChart
    from reportlab.graphics.charts.legends import Legend
    from reportlab.graphics.shapes import Drawing
    from reportlab.lib import colors
    from reportlab.lib.enums import TA_CENTER, TA_JUSTIFY, TA_LEFT, TA_RIGHT
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib.units import mm
    from reportlab.pdfbase.pdfmetrics import stringWidth
    from reportlab.pdfgen.canvas import Canvas
    from reportlab.platypus import (
        CondPageBreak, Flowable, Image, KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle,
    )

    hexed = lambda code: colors.HexColor(f"#{code}")  # noqa: E731
    brown, band, head, head_line, lime = (
        hexed(KSG_BROWN), hexed(KSG_BAND), hexed(KSG_HEAD), hexed(KSG_HEAD_LINE), hexed(KSG_LIME),
    )
    ink, muted, grid_line = hexed(INK), hexed(MUTED), colors.HexColor("#D4D4D4")
    green, amber, red = colors.HexColor("#5C9E4E"), colors.HexColor("#E3B023"), colors.HexColor("#C0282D")
    margin = 18 * mm
    # Room a heading needs below it, with a few rows, before it starts a new page instead.
    START_ROOM = 35 * mm
    page_width = A4[0] - 2 * margin

    def style(name, **kw):
        base = {"fontName": "Times-Roman", "fontSize": 10, "leading": 13, "textColor": ink}
        return ParagraphStyle(name, **{**base, **kw})

    body = style("body", alignment=TA_JUSTIFY)
    organisation = style("organisation", fontName="Times-Bold", fontSize=15, leading=18)
    unit = style("unit", fontSize=10.5, textColor=muted)
    title = style("title", fontName="Times-Bold", fontSize=15, leading=19, alignment=TA_CENTER)
    subtitle = style("subtitle", fontName="Times-Italic", fontSize=10.5, leading=14, alignment=TA_CENTER)
    as_at = style("as-at", fontName="Times-Italic", fontSize=8.5, leading=11, alignment=TA_CENTER,
                  textColor=muted)
    section_style = style("section", fontName="Times-Bold", fontSize=11.5, leading=14)
    sub = style("sub", fontName="Times-Bold", fontSize=9.5, leading=12)
    note = style("note", fontName="Times-Italic", fontSize=8.3, leading=10.5, textColor=muted)
    cell_style = style("cell", fontSize=9.3, leading=11.3)
    tile_number = style("tile-number", fontName="Times-Bold", fontSize=17, leading=20, alignment=TA_CENTER)
    tile_label = style("tile-label", fontSize=7.8, leading=9.5, alignment=TA_CENTER, textColor=muted)
    grid_label = style("grid-label", fontSize=7.3, leading=9, textColor=muted)
    grid_value = style("grid-value", fontName="Times-Bold", fontSize=10.5, leading=13)
    grid_note = style("grid-note", fontName="Times-Italic", fontSize=8, leading=10, textColor=muted)
    label_cell = style("label-cell", fontName="Times-Bold", fontSize=9, leading=11)
    heads = {side: style(f"head-{side}", fontName="Times-Bold", fontSize=9.3, leading=11, alignment=align)
             for side, align in (("left", TA_LEFT), ("right", TA_RIGHT))}

    class Pill(Flowable):
        """A status in a rounded tint, as the mockups mark one."""

        def __init__(self, text, tone):
            super().__init__()
            self.text, (self.fg, self.bg) = text, (colors.HexColor(c) for c in PILL_TONES[tone])

        def wrap(self, *_):
            self.width = stringWidth(self.text, "Times-Bold", 8) + 8
            return self.width, 11.5

        def draw(self):
            c = self.canv
            c.setFillColor(self.bg)
            c.roundRect(0, 0, self.width, 11.5, 2, stroke=0, fill=1)
            c.setFillColor(self.fg)
            c.setFont("Times-Bold", 8)
            c.drawString(4, 3.2, self.text)

    class Bar(Flowable):
        """How far an indicator has come towards its target."""

        def __init__(self, share, width):
            super().__init__()
            self.share, self.width = share, width

        def wrap(self, *_):
            return self.width, 4

        def draw(self):
            c = self.canv
            c.setFillColor(colors.HexColor("#E4E4E4"))
            c.roundRect(0, 0.5, self.width, 3, 1.5, stroke=0, fill=1)
            if self.share:
                c.setFillColor(brown)
                c.roundRect(0, 0.5, max(3, self.width * self.share), 3, 1.5, stroke=0, fill=1)

    class Rule(Flowable):
        """The letterhead's band, lime fading into KSG Brown."""

        def wrap(self, *_):
            return page_width, 4

        def draw(self):
            steps = 90
            for i in range(steps):
                self.canv.setFillColor(colors.linearlyInterpolatedColor(lime, brown, 0, steps - 1, i))
                self.canv.rect(page_width * i / steps, 0, page_width / steps + 0.5, 4, stroke=0, fill=1)

    class WriteIn(Flowable):
        """Ruled lines to write on by hand before the report is signed."""

        def __init__(self, width, lines):
            super().__init__()
            self.width, self.lines = width, lines

        def wrap(self, *_):
            return self.width, self.lines * 7 * mm

        def draw(self):
            c = self.canv
            c.setStrokeColor(colors.HexColor("#C9C9C9"))
            c.setLineWidth(0.4)
            for i in range(self.lines):
                y = i * 7 * mm + 1
                c.line(0, y, self.width, y)

    def para(text, st=cell_style):
        return Paragraph(escape(str(text)), st)

    def section(number, words):
        """A numbered section's band: a brown edge on pale olive."""
        band_table = Table([[Paragraph(f"{number}. {words.upper()}", section_style)]], colWidths=[page_width])
        band_table.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, -1), band),
            ("LINEBEFORE", (0, 0), (0, 0), 3.5, brown, 0),
            ("LEFTPADDING", (0, 0), (-1, -1), 9),
            ("TOPPADDING", (0, 0), (-1, -1), 5),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
        ]))
        return band_table

    def opened(number, words, *flowing):
        """A section whose tables run on across pages; the band moves on only when it would sit alone."""
        return [Spacer(1, 5 * mm), CondPageBreak(START_ROOM), section(number, words), Spacer(1, 2.5 * mm), *flowing]

    def opened_whole(number, words, *block):
        """A section kept on one page: a sign-off is never split."""
        return [Spacer(1, 5 * mm), KeepTogether([section(number, words), Spacer(1, 2.5 * mm), *block])]

    def titled(*items):
        """A sub-heading and its table, which runs on across pages; the heading never ends a page."""
        return [Spacer(1, 3 * mm), CondPageBreak(START_ROOM), *items]

    def table(headings, rows, widths, text_columns=(0,), total=False):
        """Headings on olive; text left, numbers right; the last row a bold total when `total`."""
        total_at = len(rows) - 1 if total else None
        commands = [
            ("BACKGROUND", (0, 0), (-1, 0), head),
            ("FONTNAME", (0, 0), (-1, 0), "Times-Bold"),
            ("FONTNAME", (0, 1), (-1, -1), "Times-Roman"),
            ("FONTSIZE", (0, 0), (-1, -1), 9.3),
            ("TEXTCOLOR", (0, 0), (-1, -1), ink),
            ("BOX", (0, 0), (-1, -1), 0.5, grid_line),
            ("INNERGRID", (0, 0), (-1, -1), 0.4, grid_line),
            ("LINEBELOW", (0, 0), (-1, 0), 0.8, head_line),
            ("ALIGN", (0, 0), (-1, -1), "RIGHT"),
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("TOPPADDING", (0, 0), (-1, -1), 4),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 4.5),
            ("LEFTPADDING", (0, 0), (-1, -1), 5),
            ("RIGHTPADDING", (0, 0), (-1, -1), 5),
        ]
        commands += [("ALIGN", (c, 0), (c, -1), "LEFT") for c in text_columns]
        if total_at is not None:
            r = total_at + 1
            commands += [("BACKGROUND", (0, r), (-1, r), head), ("FONTNAME", (0, r), (-1, r), "Times-Bold"),
                         ("LINEABOVE", (0, r), (-1, r), 0.8, head_line)]
        # Names go in as paragraphs, so a long one wraps inside its column and
        # a "<" or "&" in it is text, not markup.
        cells = [
            [para(v, label_cell if r == total_at else cell_style)
             if i in text_columns and isinstance(v, str) else v for i, v in enumerate(row)]
            for r, row in enumerate(rows)
        ]
        heading_cells = [
            Paragraph(escape(h), heads["left" if i in text_columns else "right"])
            for i, h in enumerate(headings)
        ]
        t = Table([heading_cells] + cells, colWidths=[page_width * w for w in widths], repeatRows=1)
        t.setStyle(TableStyle(commands))
        return t

    def pair(left, right):
        """Two label-and-number tables side by side, drawn as one table so it breaks across pages.

        Each side is (headings, rows, total): `total` is True for the last row, or the index of the row that
        totals the ones above it.
        """
        sides = []
        for col, (headings, rows, total) in zip((0, 3), (left, right)):
            total_at = None if total is False else len(rows) - 1 if total is True else total
            sides.append((col, headings, rows, total_at))
        depth = max(len(rows) for _, _, rows, _ in sides)
        grid = [["", "", "", "", ""] for _ in range(depth + 1)]
        commands = [
            ("FONTNAME", (0, 0), (-1, -1), "Times-Roman"),
            ("FONTSIZE", (0, 0), (-1, -1), 9.3),
            ("TEXTCOLOR", (0, 0), (-1, -1), ink),
            ("ALIGN", (0, 0), (-1, -1), "RIGHT"),
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("TOPPADDING", (0, 0), (-1, -1), 4),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 4.5),
            ("LEFTPADDING", (0, 0), (-1, -1), 5),
            ("RIGHTPADDING", (0, 0), (-1, -1), 5),
        ]
        for col, headings, rows, total_at in sides:
            grid[0][col] = Paragraph(escape(headings[0]), heads["left"])
            grid[0][col + 1] = Paragraph(escape(headings[1]), heads["right"])
            for r, (label, value) in enumerate(rows, start=1):
                grid[r][col] = para(label, label_cell if r - 1 == total_at else cell_style)
                grid[r][col + 1] = value
            last = len(rows)
            commands += [
                ("BACKGROUND", (col, 0), (col + 1, 0), head),
                ("BOX", (col, 0), (col + 1, last), 0.5, grid_line),
                ("INNERGRID", (col, 0), (col + 1, last), 0.4, grid_line),
                ("LINEBELOW", (col, 0), (col + 1, 0), 0.8, head_line),
            ]
            if total_at is not None:
                r = total_at + 1
                commands += [("BACKGROUND", (col, r), (col + 1, r), head),
                             ("FONTNAME", (col + 1, r), (col + 1, r), "Times-Bold"),
                             ("LINEABOVE", (col, r), (col + 1, r), 0.8, head_line)]
        t = Table(grid, colWidths=[page_width * w for w in (0.38, 0.11, 0.02, 0.38, 0.11)], repeatRows=1)
        t.setStyle(TableStyle(commands))
        return t

    def tiles(cards):
        """Headline figures as tiles, four to a row, each under a coloured edge."""
        gap = 0.02
        width = (1 - 3 * gap) / 4
        rows, commands = [], [("VALIGN", (0, 0), (-1, -1), "MIDDLE")]
        for r in range(0, len(cards), 4):
            line = []
            for i, (value, label, tone) in enumerate(cards[r:r + 4]):
                col, row_index = i * 2, len(rows)
                line += [[Paragraph(escape(value), tile_number), Paragraph(escape(label), tile_label)], ""]
                commands += [
                    ("BOX", (col, row_index), (col, row_index), 0.5, grid_line),
                    ("LINEABOVE", (col, row_index), (col, row_index), 2.5, tone),
                    ("TOPPADDING", (col, row_index), (col, row_index), 6),
                    ("BOTTOMPADDING", (col, row_index), (col, row_index), 7),
                ]
            rows += [line[:-1], [""] * 7]
        t = Table(rows[:-1], colWidths=[page_width * (width if i % 2 == 0 else gap) for i in range(7)],
                  rowHeights=[None if i % 2 == 0 else 2.5 * mm for i in range(len(rows) - 1)])
        t.setStyle(TableStyle(commands))
        return t

    def write_in(label_rows):
        """Labelled boxes left blank to fill in by hand: (label, lines)."""
        t = Table([[Paragraph(escape(label), label_cell), WriteIn(page_width * 0.72 - 12, lines)]
                   for label, lines in label_rows], colWidths=[page_width * 0.28, page_width * 0.72])
        t.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (0, -1), head),
            ("BOX", (0, 0), (-1, -1), 0.5, grid_line),
            ("INNERGRID", (0, 0), (-1, -1), 0.4, grid_line),
            ("VALIGN", (0, 0), (0, -1), "MIDDLE"),
            ("TOPPADDING", (0, 0), (-1, -1), 5),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
            ("LEFTPADDING", (0, 0), (-1, -1), 6),
        ]))
        return t

    def approval():
        """The sign-off lines: who prepares, checks and notes the report."""
        placeholder = style("placeholder", fontSize=9.3, leading=11.3, textColor=muted)
        rows = [[Paragraph(f"<b>{escape(step)}</b>", cell_style), Paragraph(escape(office), cell_style),
                 Paragraph("Name", placeholder), Paragraph("Signature", placeholder), Paragraph("Date", placeholder)]
                for step, office in SIGNATORIES]
        t = Table(rows, colWidths=[page_width * w for w in (0.15, 0.4, 0.17, 0.16, 0.12)])
        t.setStyle(TableStyle([
            ("LINEBELOW", (1, 0), (-1, -1), 0.6, colors.HexColor("#9A9A9A")),
            ("VALIGN", (0, 0), (-1, -1), "BOTTOM"),
            ("TOPPADDING", (0, 0), (-1, -1), 8),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
        ]))
        return t

    def letterhead(heading, subject):
        words = [Paragraph(ORGANISATION, organisation), Paragraph(escape(UNIT), unit)]
        if LOGO.exists():
            top = Table([[Image(str(LOGO), width=24 * mm, height=17 * mm, kind="proportional"), words]],
                        colWidths=[28 * mm, page_width - 28 * mm])
            top.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "MIDDLE"), ("LEFTPADDING", (0, 0), (-1, -1), 0)]))
        else:
            top = Table([[words]], colWidths=[page_width])
            top.setStyle(TableStyle([("LEFTPADDING", (0, 0), (-1, -1), 0)]))
        period = data["period"]
        if period["running"]:
            stamp = (f"Figures as at {long_date(data['generated'])}, {data['generated']:%H:%M} EAT. "
                     f"The {'quarter' if period['kind'] == 'quarter' else 'financial year'} is still running.")
        else:
            stamp = f"Generated {long_date(data['generated'])}, {data['generated']:%H:%M} EAT."
        return [
            top, Spacer(1, 2.5 * mm), Rule(), Spacer(1, 6 * mm),
            Paragraph(escape(heading), title), Spacer(1, 1.5 * mm),
            Paragraph(escape(f"{subject}. {period['title']}"), subtitle),
            Paragraph(escape(stamp), as_at),
        ]

    def holds_table(holds):
        rows = [[row["label"], str(row["total"]), trades_text(row),
                 short_date(local(row["since"])) if row["since"] else "—"] for row in holds]
        return table(HOLD_HEADINGS, rows or [["Nothing is on hold", "", "", ""]], (0.36, 0.14, 0.32, 0.18),
                     text_columns=(0, 2))

    def bars(points):
        """Raised and settled per bucket, every bucket of the period drawn, empty ones too."""
        buckets = trend_buckets(data["from"], data["to"], data["bucket"])
        counted = {timezone.localtime(p["bucket"], REPORT_TZ).date(): p for p in points}
        d = Drawing(page_width, 62 * mm)
        if not buckets:
            return d
        chart = VerticalBarChart()
        chart.x, chart.y = 25, 12 * mm
        chart.width, chart.height = page_width - 30, 40 * mm
        chart.data = [[counted.get(b, {}).get(key, 0) for b in buckets] for key in ("total", "settled")]
        chart.bars[0].fillColor, chart.bars[1].fillColor = brown, green
        chart.bars.strokeColor = None
        chart.barSpacing, chart.groupSpacing = 1, 6
        chart.categoryAxis.categoryNames = [bucket_label(b, data["bucket"]) for b in buckets]
        crowded = len(buckets) > 14
        chart.categoryAxis.labels.fontName = chart.valueAxis.labels.fontName = "Times-Roman"
        chart.categoryAxis.labels.fontSize = chart.valueAxis.labels.fontSize = 7.5
        chart.categoryAxis.labels.angle = 45 if crowded else 0
        chart.categoryAxis.labels.boxAnchor = "ne" if crowded else "n"
        chart.valueAxis.valueMin = 0
        chart.valueAxis.valueStep = max(1, (max(chart.data[0]) // 5) or 1)
        chart.valueAxis.gridStrokeColor = colors.HexColor("#ECECEC")
        chart.valueAxis.visibleGrid = True
        d.add(chart)
        legend = Legend()
        legend.x, legend.y = chart.x, 60 * mm
        legend.alignment = "right"
        legend.columnMaximum = 1
        legend.deltax = 60
        legend.fontName, legend.fontSize = "Times-Roman", 8.5
        legend.colorNamePairs = [(brown, "Raised"), (green, "Settled")]
        d.add(legend)
        return d

    # ── The quarterly report ──

    def overview_story():
        ov = data["overview"]
        now = ov["current"]
        live = data["live"]
        story = letterhead(data["title"], "All campuses" if data["scope"] == "Every campus" else data["scope"])

        story += opened(1, "Executive summary", Paragraph(escape(data["summary"]), body), Spacer(1, 3 * mm),
                        tiles([
                            (str(now["total"]), "Raised", brown),
                            (str(now["settled"]), "Settled (resolved or closed)", green),
                            (str(now["open_backlog"]), "Open now", lime),
                            (str(now["overdue"]), "Overdue now", red),
                            (str(live["on_hold"]), "On hold now", amber),
                            (_cell(now["resolution_sla_pct"], "pct"), f"Resolved on time (target {ov['target_pct']}%)",
                             green if (now["resolution_sla_pct"] or 0) >= ov["target_pct"] else red),
                            (_cell(now["resolution_seconds_avg"], "duration"), "Time to resolve", brown),
                            (f"{_cell(now['rating_avg'], 'number')} / 5" if now["rating_avg"] is not None else "—",
                             f"Rating ({plural(now['rating_count'], 'rating')})", brown),
                        ]))

        statuses = [[label, str(n)] for label, n in status_rows(data["by_status"])]
        statuses.append(["Total", str(sum(data["by_status"].values()))])
        priorities = [[label, str(n)] for label, n in data["by_priority"]] or [["No tickets", ""]]
        priorities.append(["Total", str(sum(n for _, n in data["by_priority"]))])
        story += opened(2, "Work status", pair(
            (STATUS_HEADINGS, statuses, True),
            (PRIORITY_HEADINGS, priorities, True),
        ), Spacer(1, 1.5 * mm), Paragraph("Of the tickets raised in the period, where each stands now.", note))

        moved = [[label, str(data["movement"][key])] for key, label in MOVEMENT_ROWS]
        right_now = ([[label, str(live[key])] for key, label in LIVE_ROWS] + [["Open now", str(live["open_now"])]]
                     + [[label, str(live[key])] for key, label in LIVE_PARTS])
        story += opened(3, "Backlog and holds", pair(
            (MOVEMENT_HEADINGS, moved, False),
            (LIVE_HEADINGS, right_now, len(LIVE_ROWS)),
        ), Spacer(1, 1.5 * mm), Paragraph(
            "Movement counts what happened in the period, whenever the ticket was raised. "
            "Live work is as of now, whatever the period.", note))
        story += titled(Paragraph("On hold now, by reason", sub), Spacer(1, 1.5 * mm), holds_table(ov["bottlenecks"]))
        held = [[row["label"], str(row["placed"]), str(row["released"]), duration(row["held_seconds_avg"]),
                 str(row["still_held"]), trades_text(row)] for row in data["held"]]
        story += titled(
            Paragraph("Holds placed in the period, by reason", sub), Spacer(1, 1.5 * mm),
            table(HELD_HEADINGS, held or [["No job was put on hold", "", "", "", "", ""]],
                  (0.27, 0.09, 0.1, 0.12, 0.14, 0.28), text_columns=(0, 5)),
            Spacer(1, 1.5 * mm),
            Paragraph("A hold counts in the period it was placed. Its length runs to when work resumed, "
                      "the job was resolved or the hold's reason changed.", note))
        waiting = data["waiting"]
        rows = [[r["ticket_no"], r["campus"], r["service"], r["facility"],
                 Pill(r["status"], STATUS_TONES[r["status_code"]]), r["waiting_on"], short_date(r["since"]),
                 str(r["days"])]
                for r in waiting["rows"]]
        story += titled(
            Paragraph("Waiting longest", sub), Spacer(1, 1.5 * mm),
            table(WAITING_HEADINGS, rows or [["Nothing is open", "", "", "", "", "", "", ""]],
                  (0.17, 0.09, 0.17, 0.15, 0.11, 0.13, 0.11, 0.07), text_columns=(0, 1, 2, 3, 4, 5, 6)),
            Spacer(1, 1.5 * mm),
            Paragraph(f"Showing the {plural(len(waiting['rows']), 'ticket')} waiting longest of "
                      f"{waiting['count']} open. Days count from when the clock last started.", note),
        )

        settled = [[row["label"], str(row["settled"])] for row in ov["trades"]] or [["No tickets", ""]]
        settled.append(["Total settled", str(sum(row["settled"] for row in ov["trades"]))])
        delivered = [[label, _cell(value, kind)] for label, value, kind in service_rows(now)]
        story += opened(4, "Work done", pair(
            (SETTLED_HEADINGS, settled, True),
            (SERVICE_HEADINGS, delivered, False),
        ), Spacer(1, 1.5 * mm), Paragraph(
            "Time to respond runs from raised to first assigned; time to resolve leaves out time on hold.", note))
        story += [Spacer(1, 3 * mm), KeepTogether([
            Paragraph(f"Tickets raised and settled, by {data['bucket']}", sub),
            Paragraph("Of the tickets raised in each, how many are settled now. Weeks start on Monday.", note),
            bars(ov["trend"]),
        ])]
        health = [[row["label"], row["campus"], row["type"], str(row["total"]), trades_text(row),
                   facility_pattern(row).replace("h ", "h\u00a0"), row["suggestion"], str(row["open_now"])]
                  for row in ov["facilities"]]
        story += titled(
            Paragraph("Facility Health", sub),
            Paragraph(f"Buildings where one fault came back at one place {overview.REPEAT_AT} times or more within "
                      f"{REPEAT_DAYS} days, or that are busy or slow to fix, and in which trade.", note),
            Spacer(1, 1.5 * mm),
            table(HEALTH_HEADINGS, health or [["No building shows a pattern.", "", "", "", "", "", "", ""]],
                  (0.17, 0.1, 0.12, 0.08, 0.15, 0.17, 0.14, 0.07), text_columns=(0, 1, 2, 4, 5, 6)),
        )

        indicators = []
        for row in data["indicators"]:
            target = f"{row['target']}%" if row["target"] is not None else "Not set"
            progress = (Bar(row["progress"], page_width * 0.15 - 10) if row["progress"] is not None
                        else Paragraph("<i>No target</i>", note))
            indicators.append([row["code"], row["label"], target, _cell(row["period"], row["kind"]),
                               _cell(row["fy"], row["kind"]), progress])
        story += opened(5, "Indicator performance (service targets)", table(
            INDICATOR_HEADINGS, indicators,
            (0.07, 0.41, 0.1, 0.12, 0.15, 0.15), text_columns=(0, 1),
        ), Spacer(1, 1.5 * mm), Paragraph(
            f"The financial year to date runs from 1 July to the end of the period. Only the on-time share has an agreed "
            f"target ({ov['target_pct']}%); the bar shows how close the period came to it.", note))

        target = ov["target_pct"]
        if "campuses" in ov:
            campuses = [
                [row["label"], str(row["total"]), str(row["open_now"]), str(row["overdue"]), str(row["at_hod"]),
                 _cell(row["resolution_sla_pct"], "pct"), _cell(row["resolution_seconds_avg"], "duration"),
                 _cell(row["rating_avg"], "number"), str(row["technicians"]), _cell(row["jobs_each"], "number")]
                for row in ov["campuses"]
            ]
            story += opened(6, "Campuses and trades", Paragraph("Campuses", sub),
                            Paragraph(f"Target: {target}% on time.", note), Spacer(1, 1.5 * mm),
                            table(CAMPUS_HEADINGS, campuses or [["No tickets"] + [""] * 9],
                                  (0.1, 0.08, 0.08, 0.1, 0.08, 0.1, 0.11, 0.08, 0.12, 0.15)))
        else:
            people = [
                [row["label"], str(row["total"]), str(row["open_now"]), _cell(row["resolution_sla_pct"], "pct"),
                 _cell(row["resolution_seconds_avg"], "duration"), _cell(row["rating_avg"], "number")]
                for row in ov["technicians"]
            ]
            story += opened(6, "Technicians and trades", Paragraph("Technicians", sub),
                            Paragraph(f"Jobs raised this period and assigned to each. Target: {target}% on time.",
                                      note), Spacer(1, 1.5 * mm),
                            table(TECHNICIAN_HEADINGS, people or [["No technicians", "", "", "", "", ""]],
                                  (0.3, 0.1, 0.12, 0.17, 0.17, 0.14)))
        trades = [[row["label"], str(row["total"]), str(row["settled"]), _cell(row["resolution_sla_pct"], "pct"),
                   _cell(row["rating_avg"], "number")] for row in ov["trades"]]
        story += titled(
            Paragraph("Trades", sub), Spacer(1, 1.5 * mm),
            table(TRADE_HEADINGS, trades or [["No tickets", "", "", "", ""]], (0.36, 0.16, 0.16, 0.16, 0.16)),
        )
        if "trade_by_campus" in ov:
            grid = ov["trade_by_campus"]
            cells = [[row["campus"], *(str(row["counts"].get(t, 0)) for t in grid["trades"]), str(row["total"])]
                     for row in grid["rows"]]
            cells.append(["All", *(str(grid["totals"].get(t, 0)) for t in grid["trades"]), str(grid["total"])])
            share = 0.8 / (len(grid["trades"]) + 1)
            story += titled(
                Paragraph("Trades by campus", sub),
                Paragraph("Tickets raised in each trade at each campus.", note), Spacer(1, 1.5 * mm),
                table(trade_campus_headings(grid["trades"]), cells, [0.2] + [share] * (len(grid["trades"]) + 1),
                      total=True),
            )

        if ov["insights"]:
            attention = Table(
                [[Paragraph(f"<font color='{INSIGHT_TONES.get(i['kind'], PLAIN_TONE)[0]}'><b>"
                            f"{INSIGHT_KINDS.get(i['kind'], i['kind'])}</b></font>", cell_style),
                  Paragraph(escape(i["text"]), cell_style)] for i in ov["insights"]],
                colWidths=[page_width * 0.16, page_width * 0.84],
            )
            attention.setStyle(TableStyle([
                ("BOX", (0, 0), (-1, -1), 0.5, grid_line),
                ("INNERGRID", (0, 0), (-1, -1), 0.4, grid_line),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                *(("BACKGROUND", (0, n), (0, n), colors.HexColor(INSIGHT_TONES.get(i["kind"], PLAIN_TONE)[1]))
                  for n, i in enumerate(ov["insights"])),
            ]))
        else:
            attention = Paragraph("Nothing is below target this period.", body)
        next_period = NEXT_PERIOD[data["period"]["kind"]]
        story += opened(7, "Attention, challenges and recommendations", Paragraph("Needs your attention", sub),
                        Paragraph("Flagged by the figures.", note), Spacer(1, 1.5 * mm), attention)
        story += [Spacer(1, 3 * mm), KeepTogether([
            Paragraph("For the section to complete", sub),
            Paragraph("Written by hand before the report is signed.", note), Spacer(1, 1.5 * mm),
            write_in([("Challenges", 2), ("Recommendations", 2), (f"Priorities for {next_period}", 2)]),
        ])]

        watch = data["watchlist"]
        late = [[r["ticket_no"], r["campus"], r["service"], r["facility"], short_date(r["due"]),
                 str(r["days_late"]), Pill(r["level"], LEVEL_TONES[r["level_code"]]), r["with"]]
                for r in watch["rows"]]
        story += opened(8, "Overdue and escalation watchlist", table(
            WATCHLIST_HEADINGS, late or [["Nothing is overdue right now.", "", "", "", "", "", "", ""]],
            (0.17, 0.09, 0.17, 0.15, 0.11, 0.07, 0.09, 0.15), text_columns=(0, 1, 2, 3, 4, 6, 7),
        ), Spacer(1, 1.5 * mm), Paragraph(
            f"The {plural(len(watch['rows']), 'ticket')} furthest past {'its' if len(watch['rows']) == 1 else 'their'}"
            f" deadline, of {watch['count']} overdue now. On-hold work is never overdue.", note))

        story += opened_whole(9, "Approval", approval())
        return story

    # ── The technician's report ──

    def technician_story():
        t = data["totals"]
        campuses = sorted({campus for _, campus in data["areas"]})
        trades = sorted({trade for trade, _ in data["areas"]})
        story = letterhead(data["title"], f"{data['name']}, {', '.join(campuses) or 'no campus'}")

        def box(label, value, extra=""):
            return [Paragraph(escape(label.upper()), grid_label), Paragraph(escape(value), grid_value),
                    *([Paragraph(escape(extra), grid_note)] if extra else [])]

        on_time = _cell(t["resolution_sla_pct"], "pct")
        overview_grid = Table([
            [box("Technician", data["name"]), box("Campus", ", ".join(campuses) or "—"),
             box("Trades", ", ".join(trades) or "—")],
            [box("Jobs assigned", str(t["total"]), "Raised in the period"),
             box("Active now", str(t["open_backlog"]), f"{t['overdue']} overdue"),
             box("Jobs finished", str(t["settled"]), f"{t['missed']} missed a deadline")],
            [box("Resolved on time", on_time, f"Target {SLA_TARGET_PCT}%"),
             box("Time to resolve", _cell(t["resolution_seconds_avg"], "duration"), "Time on hold left out"),
             box("Rating", f"{_cell(t['rating_avg'], 'number')} / 5" if t["rating_avg"] is not None else "—",
                 plural(t["rating_count"], "rating"))],
        ], colWidths=[page_width / 3] * 3)
        overview_grid.setStyle(TableStyle([
            ("BOX", (0, 0), (-1, -1), 0.5, grid_line),
            ("INNERGRID", (0, 0), (-1, -1), 0.4, grid_line),
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("TOPPADDING", (0, 0), (-1, -1), 5),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
            ("LEFTPADDING", (0, 0), (-1, -1), 7),
        ]))
        story += opened(1, "Overview", overview_grid)

        areas = [[Paragraph(f"{n}. {escape(trade)} at {escape(campus)} campus.", body)]
                 for n, (trade, campus) in enumerate(data["areas"], start=1)] or [[Paragraph(
                     "No trade is linked to this account.", body)]]
        area_box = Table(areas, colWidths=[page_width])
        area_box.setStyle(TableStyle([("BOX", (0, 0), (-1, -1), 0.5, grid_line), ("LEFTPADDING", (0, 0), (-1, -1), 8),
                                      ("TOPPADDING", (0, 0), (-1, -1), 2), ("BOTTOMPADDING", (0, 0), (-1, -1), 2),
                                      ("TOPPADDING", (0, 0), (0, 0), 6), ("BOTTOMPADDING", (0, -1), (0, -1), 6)]))
        story += opened(2, "Areas of work", area_box)

        jobs = data["tickets"]
        rows = [[short_date(j["raised"]), j["ticket_no"], j["service"], f"{j['facility']}, {j['campus']}",
                 Pill(j["status"], STATUS_TONES[j["status_code"]]), job_outcome(j)] for j in jobs[:JOB_ROWS]]
        s = data["by_status"]
        finished = s["resolved"] + s["closed"]
        counts = (f"Jobs raised in the period: {len(jobs)}. Finished: {finished}. "
                  f"Still open: {len(jobs) - finished}, of them {s['pending']} on hold.")
        if len(jobs) > JOB_ROWS:
            counts += f" The first {JOB_ROWS} are shown; the workbook lists all {len(jobs)}."
        story += opened(3, "Jobs in the period", table(
            JOB_HEADINGS, rows or [["No jobs this period", "", "", "", "", ""]],
            (0.12, 0.17, 0.24, 0.2, 0.12, 0.15), text_columns=(0, 1, 2, 3, 4, 5),
        ), Spacer(1, 1.5 * mm), Paragraph(escape(counts), note))

        story += opened(4, "Achievements and outcomes", Paragraph(escape(data["summary"]), body))
        # An issue with no jobs in the period is no row.
        if data["by_issue"]:
            columns = ISSUE_COLUMNS
            story += titled(
                Paragraph("By issue", sub), Spacer(1, 1.5 * mm),
                table(["Issue"] + [h for _, h, _ in columns],
                      [[row["label"]] + [_cell(row.get(k), kind) for k, _, kind in columns]
                       for row in data["by_issue"]], [0.28] + [0.72 / len(columns)] * len(columns)),
            )

        story += opened(5, "Challenges encountered", Paragraph("On hold now, by reason", sub), Spacer(1, 1.5 * mm),
                        holds_table(data["holds"]))
        story += [Spacer(1, 3 * mm), write_in([("Other challenges", 2)])]
        next_period = NEXT_PERIOD[data["period"]["kind"]]
        story += opened(6, "Recommendations and way forward",
                        write_in([("Recommendations", 2), (f"Priorities for {next_period}", 2)]))
        story += opened_whole(7, "Verification", approval())
        return story

    # ── Service quality, for management ──

    def management_story():
        q = data["quality"]
        story = letterhead(data["title"], data["scope"])
        c = q["cards"]
        within_tone = brown if c["within_pct"] is None else green if c["within_pct"] >= q["target_pct"] else red
        tones = (brown, within_tone, red if c["late"] else green, red if c["overdue"] else green, amber)
        cards = [(value, f"{label}: {detail}" if detail else label, tone)
                 for (label, value, detail), tone in zip(quality_cards(q), tones)]
        story += opened(1, "Headline figures", tiles(cards))
        findings = [[FINDING_NAMES[f["kind"]], f["text"]] for f in q["findings"]]
        story += opened(2, "What management should know", table(
            FINDING_HEADINGS, findings or [["", NOTHING_RAISED]], (0.18, 0.82), text_columns=(0, 1)))
        months = [[m["label"], str(m["total"]), str(m["met"]), str(m["missed"]),
                   _cell(m["resolution_sla_pct"], "pct")] for m in q["months"]]
        story += opened(3, "Month by month", table(
            MONTH_HEADINGS,
            months or [["Nothing raised", "", "", "", ""]], (0.32, 0.17, 0.17, 0.17, 0.17)))
        for number, words, heading, rows in ((4, "By section", "Section", q["sections"]),
                                             (5, "By campus", "Campus", q["campuses"])):
            body = [[r["label"]] + ["—" if r[key] is None else f"{r[key]:.1f}" if key == "rating_avg"
                                    else _cell(r[key], kind) for key, _, kind in QUALITY_COLUMNS]
                    for r in rows]
            story += opened(number, words, table(
                [heading] + [h for _, h, _ in QUALITY_COLUMNS],
                body or [["Nothing raised", "", "", "", "", "", ""]], (0.28, 0.12, 0.12, 0.12, 0.14, 0.11, 0.11)))
        h = data["hotspots"]
        story += opened(6, "Facilities at a glance", tiles([(value, f"{label}: {detail}" if detail else label, tone)
                                                             for (label, value, detail), tone in
                                                             zip(hotspot_cards(h), (red, amber, brown, brown))]))
        busiest = [[f["name"], f["type"], f["campus"], str(f["jobs"]),
                    f["issue"]["name"] if f["issue"] else "—", str(f["issue"]["count"]) if f["issue"] else "",
                    str(f["repeats"]), *(str(n) for n in f["trend"])]
                   for f in h["facilities"]]
        months = len(h["trend_months"])
        story += opened(7, "Facilities with the most jobs", table(
            facility_headings(h["trend_months"]),
            busiest or [["Nothing raised", *("" for _ in range(6 + months))]],
            (0.15, 0.11, 0.1, 0.06, 0.19, 0.07, 0.09, *(0.23 / months for _ in range(months))),
            text_columns=(0, 1, 2, 4)))
        cases = [[c["issue"], c["facility"], c["campus"], c["location"] or "No place given", str(c["count"]), c["span"],
                  c["note"]] for c in h["cases"]]
        story += opened(8, "Same issue, same place", table(
            CASE_HEADINGS,
            cases or [[f"No issue came back {overview.REPEAT_AT} times at one place", "", "", "", "", "", ""]],
            (0.2, 0.13, 0.09, 0.13, 0.07, 0.15, 0.23), text_columns=(0, 1, 2, 3, 5, 6)))
        types = h["grid"]["types"]
        width = 0.7 / max(1, len(types))
        story += opened(9, "Jobs by kind of work and facility type", table(
            kind_headings(types), [[r["trade"], *(str(r["jobs"].get(t, 0)) for t in types)] for r in h["grid"]["rows"]]
            or [["Nothing raised", *("" for _ in types)]], (0.3, *(width for _ in types))))
        story += [Spacer(1, 4 * mm), Paragraph(escape(
            f"Within target is resolved jobs that finished by their target, of those with one; the target is "
            f"{SLA_TARGET_PCT}%. A section is judged on {quality.JUDGED_FROM} resolved jobs or more. Jobs open past target are late with no outcome yet and are in no share until they close."), note)]
        return story

    story = (management_story() if "quality" in data else overview_story() if "overview" in data
             else technician_story())
    footer_left = "Kenya School of Government, Maintenance Section"
    footer_mid = (f"{data['document']}, {data['name']}, {data['period']['short']}" if "name" in data
                  else f"{data['document']}, {data['period']['short']}")

    class Numbered(Canvas):
        """Holds each page back until the last, so the footer can say 'of N'."""

        def __init__(self, *args, **kwargs):
            super().__init__(*args, **kwargs)
            self._pages = []

        def showPage(self):
            self._pages.append(dict(self.__dict__))
            self._startPage()

        def save(self):
            for page in self._pages:
                self.__dict__.update(page)
                self.setFont("Times-Roman", 7.5)
                self.setFillColor(muted)
                self.drawString(margin, 11 * mm, footer_left)
                self.drawCentredString(A4[0] * 0.56, 11 * mm, footer_mid)
                self.drawRightString(A4[0] - margin, 11 * mm, f"Page {self._pageNumber} of {len(self._pages)}")
                super().showPage()
            super().save()

    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        # The frame pads 6pt inside each margin; taking it off puts the content on the margin.
        buffer, pagesize=A4, leftMargin=margin - 6, rightMargin=margin - 6,
        topMargin=16 * mm, bottomMargin=20 * mm,
        title=f"{data['document']}, {data['period']['short']}", author="Resolver", subject=data["scope"],
    )
    doc.build(story, canvasmaker=Numbered)
    return buffer.getvalue()
