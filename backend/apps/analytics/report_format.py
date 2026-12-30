"""
What the Excel and PDF reports share: brand colours, table columns, labels,
and how a figure is written. Times are Kenyan time.
"""

import math

from django.utils import timezone

from apps.tickets.models import LEVELS, STATUSES

from .metrics import REPEAT_DAYS, REPORT_TZ
from .words import plural

# KSG brand colours. White on KSG Brown is 5.70:1.
KSG_BROWN = "7F622C"
KSG_LIME = "B9BF1E"
# A section's band, a table's heading row, and the line under that row.
KSG_BAND = "F1F3E3"
KSG_HEAD = "EBEFD6"
KSG_HEAD_LINE = "C5CC98"
# Text is dark, never brown; a note or a label is grey.
INK = "222222"
MUTED = "666666"

ORGANISATION = "KENYA SCHOOL OF GOVERNMENT"
UNIT = "Administration Department, Maintenance Section"

# "On hold", as the app says it, rather than the model's "Pending".
STATUS_LABELS = {**dict(STATUSES), "pending": "On hold"}
LEVEL_LABELS = dict(LEVELS)

NOTHING_RAISED = "Nothing was raised in the period."
NO_PLACE = "No place given"


# ─── Table columns ──────────────────────────────────────────────────────────

# A table that prints its rows as they are lists its columns as (key, heading, kind); `kind` says how
# `format_value` writes the figure. The rest have headings only.
CAMPUS_COLUMNS = [
    ("label", "Campus", "text"), ("total", "Raised", "count"), ("open_now", "Open now", "count"),
    ("overdue", "Overdue", "count"), ("at_hod", "With HOD", "count"), ("resolution_sla_pct", "Resolved on time", "pct"),
    ("resolution_seconds_avg", "Time to resolve", "duration"), ("rating_avg", "Rating", "number"),
    ("technicians", "Technicians", "count"), ("jobs_each", "Jobs per technician", "number"),
]
TECHNICIAN_COLUMNS = [
    ("label", "Technician", "text"), ("total", "Jobs", "count"), ("open_now", "Open now", "count"),
    ("resolution_sla_pct", "Resolved on time", "pct"), ("resolution_seconds_avg", "Time to resolve", "duration"),
    ("rating_avg", "Rating", "number"),
]
TRADE_COLUMNS = [
    ("label", "Trade", "text"), ("total", "Raised", "count"), ("settled", "Settled", "count"),
    ("resolution_sla_pct", "Resolved on time", "pct"), ("rating_avg", "Rating", "number"),
]
ISSUE_COLUMNS = [
    ("label", "Issue", "text"), ("total", "Raised", "count"), ("settled", "Settled", "count"),
    ("open", "Open", "count"), ("resolution_sla_pct", "Resolved on time", "pct"),
    ("resolution_seconds_avg", "Time to resolve", "duration"), ("escalated", "Escalated", "count"),
    ("rating_avg", "Rating", "number"),
]
MONTH_COLUMNS = [
    ("label", "Month", "text"), ("total", "Requests", "count"), ("met", "Resolved within target", "count"),
    ("missed", "Resolved late", "count"), ("resolution_sla_pct", "Within target", "whole_pct"),
]
WAITING_COLUMNS = [
    ("ticket_no", "Ticket", "text"), ("campus", "Campus", "text"), ("service", "Service", "text"),
    ("facility", "Facility", "text"), ("status", "Status", "text"), ("waiting_on", "Waiting on", "text"),
    ("since", "Clock started", "datetime"), ("days", "Days", "count"),
]
WATCHLIST_COLUMNS = [
    ("ticket_no", "Ticket", "text"), ("campus", "Campus", "text"), ("service", "Service", "text"),
    ("facility", "Facility", "text"), ("due", "Due", "datetime"), ("days_late", "Days late", "count"),
    ("level", "Level", "text"), ("with", "With", "text"),
]


def quality_columns(place):
    """The columns of service quality by section or by campus; `place` heads the first."""
    return [
        ("label", place, "text"), ("requests", "Requests", "count"), ("resolved", "Resolved", "count"),
        ("within_pct", "Within target", "whole_pct"), ("open_late", "Open past target", "count"),
        ("rating_avg", "Rating", "rating"), ("rating_count", "Ratings", "count"),
    ]


STATUS_HEADINGS = ["Status", "Tickets"]
PRIORITY_HEADINGS = ["Priority", "Tickets"]
MOVEMENT_HEADINGS = ["In the period", "Times"]
LIVE_HEADINGS = ["Right now", "Tickets"]
HOLD_HEADINGS = ["Reason", "On hold now", "By trade", "Oldest hold since"]
HELD_HEADINGS = ["Reason", "Placed", "Released", "Average hold", "Still held at period end", "By trade"]
SETTLED_HEADINGS = ["Trade", "Settled"]
SERVICE_HEADINGS = ["Figure", "Value"]
HEALTH_HEADINGS = ["Building", "Campus", "Type", "Faults", "By trade", "Keeps coming back", "Suggests", "Open now"]
INDICATOR_HEADINGS = ["Code", "Indicator", "Target", "Period", "Financial year to date", "Progress"]
ATTENTION_HEADINGS = ["About", "Point"]
JOB_HEADINGS = ["Raised", "Ticket", "Service", "Where", "Status", "Outcome"]
FINDING_HEADINGS = ["About", "Finding"]
CASE_HEADINGS = ["Issue", "Facility", "Campus", "Where", "Times", "How often", "Suggested"]


def headings(columns):
    """The heading of each (key, heading, kind) column."""
    return [heading for _, heading, _ in columns]


def facility_headings(months):
    """The busiest facilities' headings, each trend month short ("Sep") to fit the PDF's narrow columns."""
    return ["Facility", "Type", "Campus", "Jobs", "Most frequent issue", "Times", "Repeats", *(m[:3] for m in months)]


def trade_campus_headings(trades):
    """The trades-by-campus grid's headings: a column per trade, then the campus's total."""
    return ["Campus", *trades, "All"]


def kind_headings(types):
    """The kind-of-work grid's headings: a column per facility type."""
    return ["Kind of work", *types]


# ─── Rows by label ──────────────────────────────────────────────────────────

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
# Section 3's live table: (key in `metrics.live`, row label). LIVE_ROWS add up to the open total;
# LIVE_PARTS are parts of it.
LIVE_ROWS = [
    ("waiting", "Waiting for a technician"),
    ("with_technician", "With a technician"),
    ("on_hold", "On hold"),
]
LIVE_PARTS = [
    ("overdue", "Of which overdue"),
    ("at_hod", "Of which with the HOD"),
]
INSIGHT_KINDS = {
    "campus": "Campus", "trade": "Trade", "technician": "Technician", "staffing": "Staffing",
    "facility": "Facility", "escalated": "Escalated",
}
# Mirrors FINDING in ServiceQualityPage.tsx.
FINDING_NAMES = {
    "improving": "Improving", "slipping": "Slipping", "steady": "Steady", "below_target": "Below target",
    "on_target": "On target", "satisfaction": "Satisfaction", "unrated": "Unrated", "too_few": "Too early",
    "unsettled": "Not settled",
}


def labelled(rows, figures):
    """(label, figure) for each (key, label) in `rows`."""
    return [(label, figures[key]) for key, label in rows]


def status_rows(by_status):
    """(label, count) for each status the period's tickets stand at."""
    return [("Not yet assigned" if code == "open" else STATUS_LABELS[code], n) for code, n in by_status.items()]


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


# ─── How a value is written ─────────────────────────────────────────────────


def format_value(value, kind):
    """A figure as the web pages write it: "72.3%", "1d 4h", "4.25"; a dash for none."""
    if value is None:
        return "—"
    if kind in ("pct", "whole_pct"):
        return f"{value:g}%"
    if kind == "duration":
        return duration(value)
    if kind == "number":
        return f"{value:.2f}".rstrip("0").rstrip(".")
    if kind == "rating":
        return f"{value:.1f}"
    return str(value)


def duration(seconds):
    """A length of time: "40m", "2h 15m", then "3d 4h" from a day. Mirrors `duration` in `utils/date.ts`."""
    if seconds is None:
        return "—"
    hours, minutes = divmod(max(0, math.floor(seconds / 60 + 0.5)), 60)
    if hours == 0:
        return f"{minutes}m"
    if hours < 24:
        return f"{hours}h {minutes}m" if minutes else f"{hours}h"
    days, hours = divmod(hours, 24)
    return f"{days}d {hours}h" if hours else f"{days}d"


def local(dt):
    """A naive Kenyan-time datetime, or None."""
    return timezone.localtime(dt, REPORT_TZ).replace(tzinfo=None) if dt else None


def long_date(dt):
    """1 October 2026."""
    return f"{dt.day} {dt:%B %Y}"


def short_date(dt):
    """1 Oct 2026."""
    return f"{dt.day} {dt:%b %Y}"


def trades_text(row):
    """A row's trades in words: Plumbing 5 · Carpentry 1."""
    return " · ".join(f"{t['label']} {t['total']}" for t in row["trades"])


def facility_pattern(row):
    """What keeps coming back at a building, or its time to resolve when nothing repeats."""
    if row["repeats"]:
        return ", ".join(f"{r['label']} {r['span']}" for r in row["repeats"])
    if row["resolution_seconds_avg"]:
        return f"Time to resolve {duration(row['resolution_seconds_avg'])}"
    return "—"


def job_outcome(row):
    """A technician's job in a few words: how it finished, or what holds it."""
    outcomes = {"Met": "Resolved on time", "Missed": "Finished late", "Overdue": "Overdue"}
    return outcomes.get(row["sla"]) or row["hold_reason"]


# ─── The management report's cards ──────────────────────────────────────────


def quality_cards(quality):
    """Service quality's five headline figures, (label, value, detail), as the page's cards say them."""
    c = quality["cards"]
    within_before = c["within_pct_before"]
    before = "" if within_before is None else f" · {within_before}% in {quality['previous_label']}"
    rated = "" if c["rated_pct"] is None else f" · {c['rated_pct']}% of resolved"
    return [
        ("Requests", str(c["requests"]), f"{c['resolved']} resolved · {c['open']} still open"),
        ("Resolved within target", format_value(c["within_pct"], "whole_pct"), f"{c['met']} of {c['measurable']}{before}"),
        ("Resolved late", str(c["late"]), _past_target("median", c["late_median_seconds"], "none past target")),
        ("Open past target", str(c["overdue"]), _past_target("oldest", c["overdue_oldest_seconds"], "none right now")),
        ("Satisfaction", format_value(c["rating_avg"], "rating"), f"from {plural(c['rating_count'], 'rating')}{rated}"),
    ]


def _past_target(which, seconds, none):
    return none if seconds is None else f"{which} {duration(seconds)} past target"


def hotspot_cards(hotspots):
    """The facilities tab's four headline figures, (label, value, detail), as its cards say them."""
    c = hotspots["cards"]
    return [
        ("Facilities with repeats", str(c["facilities_with_repeats"]), f"of {c['facilities_with_jobs']} with any job"),
        ("Repeat jobs", format_value(c["repeat_pct"], "whole_pct"), f"same issue, same place, within {REPEAT_DAYS} days"),
        ("Busiest facility", *_busiest_facility(c["busiest"])),
        ("Most frequent issue", *_frequent_issue(c["issue"])),
    ]


def _busiest_facility(busiest):
    if not busiest:
        return "—", ""
    return plural(busiest["jobs"], "job"), f"{busiest['name']}, {busiest['campus']}"


def _frequent_issue(issue):
    if not issue:
        return "—", ""
    return plural(issue["jobs"], "job"), f"{issue['name']}, at {plural(issue['facilities'], 'facility', 'facilities')}"
