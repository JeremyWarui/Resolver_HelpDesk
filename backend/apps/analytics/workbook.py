"""The reports as Excel workbooks: a summary sheet, then a sheet per table, named by its section."""

import io
import re

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

from .report_format import (
    ATTENTION_HEADINGS, CAMPUS_COLUMNS, CASE_HEADINGS, FINDING_HEADINGS, FINDING_NAMES, HEALTH_HEADINGS,
    HELD_HEADINGS, HOLD_HEADINGS, INDICATOR_HEADINGS, INK, INSIGHT_KINDS, ISSUE_COLUMNS, JOB_HEADINGS, KSG_HEAD,
    KSG_HEAD_LINE, LIVE_HEADINGS, LIVE_PARTS, LIVE_ROWS, MONTH_COLUMNS, MOVEMENT_HEADINGS, MOVEMENT_ROWS, MUTED,
    NO_PLACE, ORGANISATION, PRIORITY_HEADINGS, SERVICE_HEADINGS, SETTLED_HEADINGS, STATUS_HEADINGS,
    TECHNICIAN_COLUMNS, TRADE_COLUMNS, UNIT, WAITING_COLUMNS, WATCHLIST_COLUMNS, duration, facility_headings,
    facility_pattern, headings, hotspot_cards, job_outcome, kind_headings, labelled, local, quality_cards,
    quality_columns, service_rows, status_rows, trade_campus_headings, trades_text,
)

DATETIME_FORMAT = "yyyy-mm-dd hh:mm"
# The number format of each kind of value that needs one.
FORMATS = {"pct": "0.0%", "whole_pct": "0%", "datetime": DATETIME_FORMAT, "date": "yyyy-mm-dd"}

TICKET_COLUMNS = [
    ("ticket_no", "Ticket", "text"), ("campus", "Campus", "text"), ("trade", "Trade", "text"),
    ("service", "Service", "text"), ("facility", "Facility", "text"), ("where", "Where", "text"),
    ("raised_by", "Raised by", "text"), ("assigned_to", "Assigned to", "text"),
    ("priority", "Priority", "text"), ("status", "Status", "text"), ("level", "Escalation level", "text"),
    ("hold_reason", "Hold reason", "text"), ("raised", "Raised", "datetime"),
    ("assigned", "First assigned", "datetime"), ("resolved", "Resolved", "datetime"),
    ("due", "Resolution due", "datetime"), ("sla", "SLA", "text"),
    ("rating", "Rating", "count"), ("rating_comment", "Rating comment", "text"),
]


def build_workbook(data) -> bytes:
    """The report in `data` as an .xlsx file."""
    wb = Workbook()
    fill = {"quarterly": _quarterly, "technician": _technician, "management": _management}[data["report"]]
    fill(wb, data)
    buffer = io.BytesIO()
    wb.save(buffer)
    return buffer.getvalue()


# ─── The quarterly report ───────────────────────────────────────────────────


def _quarterly(wb, data):
    _summary_sheet(wb.active, data)
    _status_sheets(wb, data)
    _backlog_sheets(wb, data)
    _work_done_sheets(wb, data["overview"])
    _indicators_sheet(wb, data["indicators"])
    _breakdown_sheets(wb, data["overview"])
    _table_sheet(wb, "7 Attention", ATTENTION_HEADINGS,
                 [_texts(INSIGHT_KINDS[item["kind"]], item["text"]) for item in data["overview"]["insights"]],
                 widest=100)
    _columns_sheet(wb, "8 Watchlist", WATCHLIST_COLUMNS, data["watchlist"]["rows"])
    _tickets_sheet(wb, data["tickets"])


def _summary_sheet(ws, data):
    """The cover, then the Reports page's figures beside the period before's."""
    now, before = data["overview"]["current"], data["overview"]["previous"]
    on_hold = sum(row["total"] for row in data["overview"]["bottlenecks"])
    figures = [
        ("Raised", now["total"], before["total"], "count", "Tickets raised in the period"),
        ("Resolved", now["settled"], before["settled"], "count", "Of the tickets raised in the period"),
        ("On hold now", on_hold, None, "count", "Paused right now"),
        ("Resolved on time", now["resolution_sla_pct"], before["resolution_sla_pct"], "pct",
         "Settled work, by its deadline"),
        ("Time to resolve", now["resolution_seconds_avg"], before["resolution_seconds_avg"], "duration",
         "Holds left out"),
        ("Rating", now["rating_avg"], None, "number", f"{now['rating_count']} ratings"),
    ]
    ws.title = "1 Summary"
    prose = _cover(ws, data)
    _header(ws, ["Figure", "Value", "Period before", "Note"])
    for label, value, previous, kind, note in figures:
        _row(ws, [(label, "text"), (value, kind), (previous, kind), (note, "text")])
    _fit_columns(ws, widest=60, skip=prose)


def _status_sheets(wb, data):
    _pairs_sheet(wb, "2 Status", STATUS_HEADINGS, status_rows(data["by_status"]), total="Total")
    _pairs_sheet(wb, "2 Priority", PRIORITY_HEADINGS, data["by_priority"], total="Total")


def _backlog_sheets(wb, data):
    _pairs_sheet(wb, "3 Movement", MOVEMENT_HEADINGS, labelled(MOVEMENT_ROWS, data["movement"]))
    _pairs_sheet(wb, "3 Live now", LIVE_HEADINGS, labelled(LIVE_ROWS, data["live"]), total="Open now",
                 after=labelled(LIVE_PARTS, data["live"]))
    _holds_sheet(wb, "3 On hold", data["overview"]["bottlenecks"])
    _table_sheet(wb, "3 Holds in the period", HELD_HEADINGS, [
        [(row["label"], "text"), (row["placed"], "count"), (row["released"], "count"),
         (row["held_seconds_avg"], "duration"), (row["still_held"], "count"), (trades_text(row), "text")]
        for row in data["held"]
    ])
    _columns_sheet(wb, "3 Waiting longest", WAITING_COLUMNS, data["waiting"]["rows"])


def _work_done_sheets(wb, overview):
    _pairs_sheet(wb, "4 Settled by trade", SETTLED_HEADINGS,
                 [(row["label"], row["settled"]) for row in overview["trades"]], total="Total settled")
    _table_sheet(wb, "4 Service delivered", SERVICE_HEADINGS,
                 [[(label, "text"), (value, kind)] for label, value, kind in service_rows(overview["current"])])
    _table_sheet(wb, "4 Tickets raised", ["From", "Raised", "Settled"], [
        [(local(point["bucket"]), "date"), (point["total"], "count"), (point["settled"], "count")]
        for point in overview["trend"]
    ], narrowest=12)
    _table_sheet(wb, "4 Facility Health", HEALTH_HEADINGS, [
        [*_texts(row["label"], row["campus"], row["type"]), (row["total"], "count"),
         *_texts(trades_text(row), facility_pattern(row), row["suggestion"]), (row["open_now"], "count")]
        for row in overview["facilities"]
    ])


def _indicators_sheet(wb, indicators):
    _table_sheet(wb, "5 Indicators", INDICATOR_HEADINGS, [
        [*_texts(row["code"], row["label"]),
         ("Not set", "text") if row["target"] is None else (row["target"], "pct"),
         (row["period"], row["kind"]), (row["fy"], row["kind"]),
         (None if row["progress"] is None else row["progress"] * 100, "whole_pct")]
        for row in indicators
    ])


def _breakdown_sheets(wb, overview):
    """Section 6: campuses for a report over every campus, technicians for one campus's, then trades."""
    if "campuses" in overview:
        _columns_sheet(wb, "6 Campuses", CAMPUS_COLUMNS, overview["campuses"])
    if "technicians" in overview:
        _columns_sheet(wb, "6 Technicians", TECHNICIAN_COLUMNS, overview["technicians"])
    _columns_sheet(wb, "6 Trades", TRADE_COLUMNS, overview["trades"])
    if "trade_by_campus" in overview:
        _trades_by_campus_sheet(wb, overview["trade_by_campus"])


def _trades_by_campus_sheet(wb, grid):
    trades = grid["trades"]
    ws = _sheet(wb, "6 Trades by campus", trade_campus_headings(trades))
    for row in grid["rows"]:
        _append(ws, [row["campus"], *(row["counts"].get(t, 0) for t in trades), row["total"]])
    _total_row(ws, ["All", *(grid["totals"][t] for t in trades), grid["total"]])
    _fit_columns(ws)


# ─── A technician's report ──────────────────────────────────────────────────


def _technician(wb, data):
    _technician_overview_sheet(wb.active, data)
    _pairs_sheet(wb, "2 Areas of work", ["Trade", "Campus"], data["areas"])
    _table_sheet(wb, "3 Jobs", JOB_HEADINGS, [
        [(job["raised"], "datetime"), *_texts(job["ticket_no"], job["service"], f"{job['facility']}, {job['campus']}",
                                              job["status"], job_outcome(job))]
        for job in data["tickets"]
    ])
    _columns_sheet(wb, "4 By issue", ISSUE_COLUMNS, data["by_issue"])
    _holds_sheet(wb, "5 On hold", data["holds"])
    _tickets_sheet(wb, data["tickets"])


def _technician_overview_sheet(ws, data):
    ws.title = "1 Overview"
    prose = _cover(ws, data)
    _header(ws, ["Figure", "Value"])
    for label, value, kind in _technician_figures(data):
        _row(ws, [(label, "text"), (value, kind)])
    _append(ws, [])
    _append(ws, ["Durations read hours:minutes. Response is raised to first assigned; "
                 "resolution is raised to resolved, with time on hold left out."])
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
        ("Assigned", status["assigned"], "count"),
        ("In progress", status["in_progress"], "count"),
        ("On hold", status["pending"], "count"),
        ("Resolved", status["resolved"], "count"),
        ("Closed", status["closed"], "count"),
        ("Escalated, now with the HOS", t["escalated_hos"], "count"),
        ("Escalated, now with the HOD", t["escalated_hod"], "count"),
        ("Average rating (of 5)", t["rating_avg"], "number"),
        ("Ratings given", t["rating_count"], "count"),
    ]


# ─── The management report ──────────────────────────────────────────────────


def _management(wb, data):
    quality, hotspots = data["quality"], data["hotspots"]
    _management_summary_sheet(wb.active, data)
    _columns_sheet(wb, "2 By month", MONTH_COLUMNS, quality["months"])
    _columns_sheet(wb, "3 By section", quality_columns("Section"), quality["sections"])
    _columns_sheet(wb, "4 By campus", quality_columns("Campus"), quality["campuses"])
    _facilities_sheet(wb, hotspots)
    _table_sheet(wb, "6 Same issue, same place", CASE_HEADINGS, [
        [*_texts(c["issue"], c["facility"], c["campus"], c["location"] or NO_PLACE), (c["count"], "count"),
         *_texts(c["span"], c["note"])]
        for c in hotspots["cases"]
    ])
    types = hotspots["grid"]["types"]
    _table_sheet(wb, "7 By kind and type", kind_headings(types), [
        [(row["trade"], "text"), *_counts(row["jobs"].get(t, 0) for t in types)] for row in hotspots["grid"]["rows"]
    ])


def _management_summary_sheet(ws, data):
    ws.title = "1 Summary"
    prose = _cover(ws, data)
    _header(ws, ["Figure", "Value", "Detail"])
    for card in quality_cards(data["quality"]) + hotspot_cards(data["hotspots"]):
        _append(ws, card)
    _append(ws, [])
    _header(ws, FINDING_HEADINGS)
    for finding in data["quality"]["findings"]:
        _append(ws, [FINDING_NAMES[finding["kind"]], finding["text"]])
    _fit_columns(ws, widest=90, skip=prose)


def _facilities_sheet(wb, hotspots):
    rows = []
    for f in hotspots["facilities"]:
        issue = f["issue"] or {"name": "", "count": None}
        rows.append([*_texts(f["name"], f["type"], f["campus"]), (f["jobs"], "count"), (issue["name"], "text"),
                     *_counts([issue["count"], f["repeats"], *f["trend"]])])
    _table_sheet(wb, "5 Facilities", facility_headings(hotspots["trend_months"]), rows)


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


def _pairs_sheet(wb, name, heads, rows, total="", after=()):
    """A sheet of (label, value) rows, then their sum in bold when `total` names it, then the rows `after`."""
    ws = _sheet(wb, name, heads)
    for row in rows:
        _append(ws, row)
    if total:
        _total_row(ws, [total, sum(value for _, value in rows)])
    for row in after:
        _append(ws, row)
    _fit_columns(ws)


def _holds_sheet(wb, name, holds):
    """What is on hold now, by reason."""
    _table_sheet(wb, name, HOLD_HEADINGS, [
        [(row["label"], "text"), (row["total"], "count"), (trades_text(row), "text"), (local(row["since"]), "datetime")]
        for row in holds
    ])


def _tickets_sheet(wb, tickets):
    """The last sheet: every ticket raised in the period."""
    ws = _columns_sheet(wb, "Tickets", TICKET_COLUMNS, tickets, narrowest=12)
    ws.auto_filter.ref = ws.dimensions


def _cover(ws, data):
    """The letterhead, what the report covers, and its summary paragraph.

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
    _append(ws, [data["summary"]])
    summary = ws.max_row
    ws.merge_cells(start_row=summary, start_column=1, end_row=summary, end_column=6)
    ws.cell(row=summary, column=1).alignment = Alignment(wrap_text=True, vertical="top")
    ws.row_dimensions[summary].height = 15 * (len(data["summary"]) // 95 + 1)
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


def _counts(values):
    return [(value, "count") for value in values]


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


def _total_row(ws, values):
    _append(ws, values)
    for cell in ws[ws.max_row]:
        cell.font = Font(bold=True)
        cell.fill = PatternFill("solid", fgColor=KSG_HEAD)


def _fit_columns(ws, narrowest=10, widest=48, skip=()):
    """Fit each column to its longest value; rows in `skip` hold prose and are left out."""
    for column in ws.columns:
        longest = max(
            (len(str(c.value)) for c in column if c.value is not None and c.row not in skip), default=0
        )
        width = max(narrowest, min(widest, longest + 2))
        ws.column_dimensions[get_column_letter(column[0].column)].width = width
