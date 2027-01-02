"""The reports as Excel workbooks: a summary sheet, then a sheet per table."""

import io
import re

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

from .report_format import (
    HOLD_HEADINGS, INK, ISSUE_COLUMNS, JOB_HEADINGS, KSG_HEAD, KSG_HEAD_LINE, MUTED, ORGANISATION, POINT_COLUMNS, UNIT,
    duration, headings, job_outcome, local, trades_text,
)

DATETIME_FORMAT = "yyyy-mm-dd hh:mm"
# The number format of each kind of value that needs one.
FORMATS = {"pct": "0.0%", "whole_pct": "0%", "datetime": DATETIME_FORMAT, "rating": "0.0"}

TICKET_COLUMNS = [
    ("ticket_no", "Ticket", "text"), ("campus", "Campus", "text"), ("trade", "Section", "text"),
    ("service", "Service", "text"), ("facility", "Facility", "text"), ("where", "Where", "text"),
    ("raised_by", "Raised by", "text"), ("assigned_to", "Assigned to", "text"),
    ("priority", "Priority", "text"), ("status", "Status", "text"), ("level", "Escalation level", "text"),
    ("hold_reason", "Hold reason", "text"), ("raised", "Raised", "datetime"),
    ("assigned", "First assigned", "datetime"), ("resolved", "Resolved", "datetime"),
    ("due", "Resolution due", "datetime"), ("sla", "SLA", "text"),
    ("rating", "Rating", "count"), ("rating_comment", "Rating comment", "text"),
]


MONTH_COLUMNS = [
    ("label", "Month", "text"), ("total", "Raised", "count"), ("met", "Resolved on time", "count"),
    ("missed", "Resolved late", "count"), ("resolution_sla_pct", "On time", "whole_pct"),
]


def build_workbook(data) -> bytes:
    """The report in `data` as an .xlsx file."""
    wb = Workbook()
    fill = _snapshot if data["report"] == "snapshot" else _technician
    fill(wb, data)
    buffer = io.BytesIO()
    wb.save(buffer)
    return buffer.getvalue()


# ─── The maintenance snapshot ───────────────────────────────────────────────

# On time is two columns here, so Excel can work with the numbers.
RESOLVED_COLUMNS = [
    ("resolved", "Resolved", "count"), ("on_time", "Resolved on time", "count"), ("on_time_pct", "On time", "whole_pct"),
]
WORK_COLUMNS = [
    ("raised", "Raised", "count"), ("open", "Open now", "count"), *RESOLVED_COLUMNS, ("overdue", "Overdue", "count"),
    ("rating", "Rating", "rating"),
]


def _snapshot(wb, data):
    """What the PDF's page says, a sheet to each part of it."""
    _snapshot_sheet(wb.active, data)
    _columns_sheet(wb, "Key points", POINT_COLUMNS, data["points"], widest=70)
    if "campuses" in data:
        _columns_sheet(wb, "Campuses", [("label", "Campus", "text"), *WORK_COLUMNS, ("verdict", "Verdict", "text"),
                                        ("came_back", "Repeat faults", "count")], data["campuses"])
    if "sections" in data:
        _columns_sheet(wb, "Sections", [("label", "Section", "text"), *WORK_COLUMNS], data["sections"])
    if "technicians" in data:
        _columns_sheet(wb, "Technicians", [("label", "Technician", "text"), ("trades", "Sections", "text"), *WORK_COLUMNS],
                       data["technicians"])
    _columns_sheet(wb, "Months", MONTH_COLUMNS, data["months"])
    _columns_sheet(wb, "Ratings", [("stars", "Stars", "count"), ("count", "Ratings", "count")], data["stars"])


def _snapshot_sheet(ws, data):
    ws.title = "Snapshot"
    prose = _cover(ws, data, data["headline"])
    _header(ws, ["Requests", "Number"])
    for label, key in [("Raised", "raised"), ("Resolved", "resolved"), ("Resolved in agreed time", "on_time"),
                       ("Still open", "open"), ("Overdue", "overdue")]:
        _append(ws, [label, data[key]])
    _append(ws, [])
    _header(ws, ["Question", "Figure", "Verdict", "Note"])
    facilities, service, satisfaction = data["facilities"], data["service"], data["satisfaction"]
    for question, value, kind, reading in [
        ("Facilities health: with no repeat", facilities["total"] - facilities["came_back"], "count", facilities),
        ("Service quality: resolved on time", service["pct"], "whole_pct", service),
        ("Customer satisfaction: rating of 5", satisfaction["average"], "rating", satisfaction),
    ]:
        _row(ws, [(question, "text"), (value, kind), *_texts(reading["verdict"], reading["note"])])
    ws.freeze_panes = None
    _fit_columns(ws, widest=60, skip=prose)


# ─── A technician's report ──────────────────────────────────────────────────


def _technician(wb, data):
    _technician_overview_sheet(wb.active, data)
    _table_sheet(wb, "2 Areas of work", ["Section", "Campus"], [_texts(*area) for area in data["areas"]])
    _table_sheet(wb, "3 Jobs", JOB_HEADINGS, [
        [(job["raised"], "datetime"), *_texts(job["ticket_no"], job["service"], f"{job['facility']}, {job['campus']}",
                                              job["status"], job_outcome(job))]
        for job in data["tickets"]
    ])
    _columns_sheet(wb, "4 By issue", ISSUE_COLUMNS, data["by_issue"])
    _table_sheet(wb, "5 On hold", HOLD_HEADINGS, [
        [(row["label"], "text"), (row["total"], "count"), (trades_text(row), "text"), (local(row["since"]), "datetime")]
        for row in data["holds"]
    ])
    _tickets_sheet(wb, data["tickets"])


def _technician_overview_sheet(ws, data):
    ws.title = "1 Overview"
    prose = _cover(ws, data, data["summary"])
    _header(ws, ["Figure", "Value"])
    for label, value, kind in _technician_figures(data):
        _row(ws, [(label, "text"), (value, kind)])
    _append(ws, [])
    _append(ws, ["Time to resolve runs from raised to resolved, with time on hold left out."])
    _fit_columns(ws, skip=prose | {ws.max_row})


def _technician_figures(data):
    """A technician's headline figures as (label, value, kind)."""
    t, status = data["totals"], data["by_status"]
    return [
        ("Jobs assigned to me", t["total"], "count"),
        ("Active now", t["open_backlog"], "count"),
        ("Overdue now", t["overdue"], "count"),
        ("Jobs finished", t["settled"], "count"),
        ("Resolved on time", t["resolution_sla_pct"], "pct"),
        ("Missed deadlines", t["missed"], "count"),
        ("Time to resolve", t["resolution_seconds_avg"], "duration"),
        ("Raised in the period, now assigned", status["assigned"], "count"),
        ("Raised in the period, now in progress", status["in_progress"], "count"),
        ("Raised in the period, now on hold", status["pending"], "count"),
        ("Raised in the period, now resolved", status["resolved"], "count"),
        ("Raised in the period, now closed", status["closed"], "count"),
        ("Escalated, now with the HOS", t["escalated_hos"], "count"),
        ("Escalated, now with the HOD", t["escalated_hod"], "count"),
        ("Average rating (of 5)", t["rating_avg"], "number"),
        ("Ratings given", t["rating_count"], "count"),
    ]


# ─── Sheets ─────────────────────────────────────────────────────────────────


def _sheet(wb, name, heads):
    ws = wb.create_sheet(name)
    _header(ws, heads)
    return ws


def _table_sheet(wb, name, heads, rows, **widths):
    """A sheet of `rows`, each a list of (value, kind)."""
    ws = _sheet(wb, name, heads)
    for row in rows:
        _row(ws, row)
    _fit_columns(ws, **widths)
    return ws


def _columns_sheet(wb, name, columns, rows, **widths):
    """A sheet that prints `rows`, each a dict, as `columns` of (key, heading, kind)."""
    return _table_sheet(wb, name, headings(columns),
                        [[(row[key], kind) for key, _, kind in columns] for row in rows], **widths)


def _tickets_sheet(wb, tickets):
    """The last sheet: every ticket raised or resolved in the period."""
    ws = _columns_sheet(wb, "Tickets", TICKET_COLUMNS, tickets, narrowest=12)
    ws.auto_filter.ref = ws.dimensions


def _cover(ws, data, words):
    """The letterhead, what the report covers, and its summary, `words`.

    Returns the rows that hold prose, for `_fit_columns` to skip.
    """
    _append(ws, [ORGANISATION])
    ws["A1"].font = Font(bold=True, size=14, color=INK)
    _append(ws, [UNIT])
    ws["A2"].font = Font(italic=True, color=MUTED)
    _append(ws, [data["title"]])
    ws["A3"].font = Font(bold=True, size=12, color=INK)
    _append(ws, [data["period"]["title"]])
    _append(ws, [])
    _append(ws, ["Covers", data["scope"]])
    _append(ws, ["Period", f"{data['from']:%d %b %Y} to {data['to']:%d %b %Y}"])
    _row(ws, [("Generated", "text"), (data["generated"], "datetime")])
    _append(ws, ["Times are in Kenyan time (EAT)."])
    _append(ws, [])
    _append(ws, ["Summary"])
    ws.cell(row=ws.max_row, column=1).font = Font(bold=True, color=INK)
    _append(ws, [words])
    summary = ws.max_row
    ws.merge_cells(start_row=summary, start_column=1, end_row=summary, end_column=6)
    ws.cell(row=summary, column=1).alignment = Alignment(wrap_text=True, vertical="top")
    ws.row_dimensions[summary].height = 15 * (len(words) // 95 + 1)
    _append(ws, [])
    return {1, 2, 3, 4, summary}


# ─── Rows and cells ─────────────────────────────────────────────────────────


def _append(ws, values):
    """Add a row, every text value made safe for a cell."""
    ws.append([cell_text(v) for v in values])


def _row(ws, values):
    """Add a row of (value, kind) pairs, each cell formatted for its kind."""
    row = ws.max_row + 1
    for column, (value, kind) in enumerate(values, start=1):
        cell = ws.cell(row=row, column=column, value=_cell_value(value, kind))
        if kind in FORMATS:
            cell.number_format = FORMATS[kind]


def _cell_value(value, kind):
    if value is None:
        return None
    if kind == "duration":
        return duration(value)
    if kind in ("pct", "whole_pct"):
        # A fraction, so Excel's own percent arithmetic and formatting work.
        return value / 100
    return cell_text(value)


# Characters Excel refuses in a cell, which would fail the whole download.
_ILLEGAL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f]")
# A cell starting with one of these is read by Excel as a formula.
_FORMULA_LEADS = ("=", "+", "-", "@", "\t", "\r")


def cell_text(value):
    """Anything a person typed, made safe for a cell: Excel must not refuse it or run it as a formula."""
    if not isinstance(value, str):
        return value
    value = _ILLEGAL.sub("", value)
    return "'" + value if value.startswith(_FORMULA_LEADS) else value


def _texts(*values):
    return [(value, "text") for value in values]


def _header(ws, heads):
    """A table's heading row, in the PDF's olive, frozen above the rows."""
    _append(ws, heads)
    for cell in ws[ws.max_row]:
        cell.font = Font(bold=True, color=INK)
        cell.fill = PatternFill("solid", fgColor=KSG_HEAD)
        cell.border = Border(bottom=Side(style="thin", color=KSG_HEAD_LINE))
        cell.alignment = Alignment(vertical="center")
    # An address, not `ws.cell(...)`: reading a cell creates the row.
    ws.freeze_panes = f"A{ws.max_row + 1}"


def _fit_columns(ws, narrowest=10, widest=48, skip=()):
    """Fit each column to its longest value; rows in `skip` hold prose and are left out."""
    for column in ws.columns:
        longest = max(
            (len(str(c.value)) for c in column if c.value is not None and c.row not in skip), default=0
        )
        width = max(narrowest, min(widest, longest + 2))
        ws.column_dimensions[get_column_letter(column[0].column)].width = width
