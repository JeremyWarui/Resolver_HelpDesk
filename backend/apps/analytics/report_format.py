"""
What the Excel and PDF reports share: brand colours, table columns, labels,
and how a figure is written. Times are Kenyan time.
"""

import math

from django.utils import timezone

from apps.tickets.models import LEVELS, STATUSES

from .metrics import REPORT_TZ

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


# ─── Table columns ──────────────────────────────────────────────────────────

# `came_back` counts the facilities where a fault came back.
CAMPUS_COLUMNS = [
    ("label", "Campus", "text"), ("raised", "Raised", "count"), ("on_time", "Resolved on time", "count"),
    ("verdict", "Verdict", "text"), ("overdue", "Overdue", "count"), ("rating", "Rating", "rating"),
    ("came_back", "Repeat faults", "count"),
]
SECTION_COLUMNS = [
    ("label", "Section", "text"), ("raised", "Raised", "count"), ("open", "Open now", "count"),
    ("on_time", "Resolved on time", "count"), ("overdue", "Overdue", "count"), ("rating", "Rating", "rating"),
]
TECHNICIAN_COLUMNS = [("label", "Technician", "text"), ("raised", "Given", "count"), *SECTION_COLUMNS[2:]]
POINT_COLUMNS = [("where", "Where", "text"), ("what", "What", "text"), ("why", "Why", "text")]
ISSUE_COLUMNS = [
    ("label", "Issue", "text"), ("total", "Raised", "count"), ("settled", "Settled", "count"),
    ("open", "Open", "count"), ("resolution_sla_pct", "Resolved on time", "pct"),
    ("resolution_seconds_avg", "Time to resolve", "duration"), ("escalated", "Escalated", "count"),
    ("rating_avg", "Rating", "number"),
]
HOLD_HEADINGS = ["Reason", "On hold now", "By section", "Oldest hold since"]
JOB_HEADINGS = ["Raised", "Ticket", "Service", "Where", "Status", "Outcome"]


def headings(columns):
    """The heading of each (key, heading, kind) column."""
    return [heading for _, heading, _ in columns]


# ─── How a value is written ─────────────────────────────────────────────────


def format_value(value, kind):
    """A figure as the web pages write it: "72.3%", "1d 4h", "4.25"; a dash for none."""
    if value is None:
        return "—"
    if kind == "pct":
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


def as_at(data):
    """When the report was made, and whether its period is still running."""
    made = f"{long_date(data['generated'])}, {data['generated']:%H:%M} EAT."
    if not data["period"]["running"]:
        return f"Generated {made}"
    period = "quarter" if data["period"]["kind"] == "quarter" else "financial year"
    return f"Figures as at {made} The {period} is still running."


def trades_text(row):
    """A row's trades in words: Plumbing 5 · Carpentry 1."""
    return " · ".join(f"{t['label']} {t['total']}" for t in row["trades"])


def job_outcome(row):
    """A technician's job in a few words: how it finished, or what holds it."""
    outcomes = {"Met": "Resolved on time", "Missed": "Finished late", "Overdue": "Overdue"}
    return outcomes.get(row["sla"]) or row["hold_reason"]
