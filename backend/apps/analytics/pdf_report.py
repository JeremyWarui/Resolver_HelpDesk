"""The reports as PDFs, and a technician's, laid out as KSG's are: letterhead, numbered sections, sign-off."""

import io

from . import pdf_snapshot
from .metrics import SLA_TARGET_PCT
from .pdf_parts import (
    BOX_LABEL, BOX_NOTE, BOX_VALUE, SUBHEADING, Pill, approval, boxes, letterhead, note_below, section, space, subsection,
    table, text, whole_section, write_document, write_in,
)
from .report_format import (
    HOLD_HEADINGS, ISSUE_COLUMNS, JOB_HEADINGS, as_at, format_value, headings, job_outcome, local, short_date, trades_text,
)
from .words import plural

# How many jobs a technician's report prints; the workbook has every one.
JOB_ROWS = 40

# The pill colour of each status.
STATUS_TONES = {
    "open": "blue", "assigned": "blue", "in_progress": "blue", "pending": "amber",
    "resolved": "green", "closed": "green",
}
NEXT_PERIOD = {"quarter": "the next quarter", "year": "the next financial year", "range": "the next period"}


def build_pdf(data) -> bytes:
    """The report in `data` as a PDF file."""
    layout = pdf_snapshot.layout if data["report"] == "snapshot" else _technician
    name = f", {data['name']}" if "name" in data else ""
    buffer = io.BytesIO()
    write_document(
        buffer, layout(data), title=f"{data['document']}, {data['period']['short']}", subject=data["scope"],
        footer=f"{data['document']}{name}, {data['period']['short']}",
    )
    return buffer.getvalue()


def _letterhead(data, subject):
    return letterhead(data["title"], f"{subject}. {data['period']['title']}", as_at(data))


def _column_rows(columns, rows):
    """Each row, a dict, as the text of its (key, heading, kind) columns."""
    return [[format_value(row[key], kind) for key, _, kind in columns] for row in rows]


def _rating_out_of_5(figures):
    average = figures["rating_avg"]
    return "—" if average is None else f"{format_value(average, 'number')} / 5"


def _holds_now(holds):
    rows = [[row["label"], str(row["total"]), trades_text(row), short_date(local(row["since"]))] for row in holds]
    return table(HOLD_HEADINGS, rows, (0.36, 0.14, 0.32, 0.18), text_columns=(0, 2), empty="Nothing is on hold")


# ─── A technician's report ──────────────────────────────────────────────────


def _technician(data):
    campuses = ", ".join(sorted({campus for _, campus in data["areas"]}))
    next_period = NEXT_PERIOD[data["period"]["kind"]]
    return [
        *_letterhead(data, f"{data['name']}, {campuses or 'no campus'}"),
        *section(1, "Overview", _technician_overview(data, campuses)),
        *section(2, "Areas of work", _areas(data["areas"])),
        *_jobs(data["tickets"], data["by_status"]),
        *section(4, "Achievements and outcomes", text(data["summary"])),
        *_by_issue(data["by_issue"]),
        *section(5, "Challenges encountered", text("On hold now, by reason", SUBHEADING), space(1.5),
                 _holds_now(data["holds"])),
        space(3), write_in([("Other challenges", 2)]),
        *section(6, "Recommendations and way forward",
                 write_in([("Recommendations", 2), (f"Priorities for {next_period}", 2)])),
        *whole_section(7, "Verification", approval()),
    ]


def _technician_overview(data, campuses):
    """Who the technician is and their headline figures, three boxes to a row."""
    t = data["totals"]
    trades = ", ".join(sorted({trade for trade, _ in data["areas"]}))
    return boxes([
        [_box("Technician", data["name"]), _box("Campus", campuses or "—"), _box("Sections", trades or "—")],
        [_box("Jobs assigned", t["total"], "Raised in the period"),
         _box("Active now", t["open_backlog"], f"{t['overdue']} overdue"),
         _box("Jobs finished", t["settled"], f"{t['missed']} missed a deadline")],
        [_box("Resolved on time", format_value(t["resolution_sla_pct"], "pct"), f"Target {SLA_TARGET_PCT}%"),
         _box("Time to resolve", format_value(t["resolution_seconds_avg"], "duration"), "Time on hold left out"),
         _box("Rating", _rating_out_of_5(t), plural(t["rating_count"], "rating"))],
    ], (1 / 3, 1 / 3, 1 / 3), ("BOTTOMPADDING", (0, 0), (-1, -1), 7), ("LEFTPADDING", (0, 0), (-1, -1), 7))


def _box(label, value, note=""):
    return [text(label.upper(), BOX_LABEL), text(value, BOX_VALUE), *([text(note, BOX_NOTE)] if note else [])]


def _areas(areas):
    """The trades the technician covers and where, as a numbered list."""
    lines = [f"{n}. {trade} at {campus} campus." for n, (trade, campus) in enumerate(areas, start=1)]
    return boxes([[[text(line) for line in lines or ["No section is linked to this account."]]]], (1,),
                 ("LEFTPADDING", (0, 0), (-1, -1), 8), ("TOPPADDING", (0, 0), (-1, -1), 6),
                 ("BOTTOMPADDING", (0, 0), (-1, -1), 6))


def _jobs(jobs, by_status):
    rows = [
        [short_date(job["raised"]), job["ticket_no"], job["service"], f"{job['facility']}, {job['campus']}",
         Pill(job["status"], STATUS_TONES[job["status_code"]]), job_outcome(job)]
        for job in jobs[:JOB_ROWS]
    ]
    finished = by_status["resolved"] + by_status["closed"]
    counts = (f"Jobs raised in the period: {len(jobs)}. Finished: {finished}. "
              f"Still open: {len(jobs) - finished}, of them {by_status['pending']} on hold.")
    if len(jobs) > JOB_ROWS:
        counts += f" The first {JOB_ROWS} are shown; the workbook lists all {len(jobs)}."
    return section(
        3, "Jobs in the period",
        table(JOB_HEADINGS, rows, (0.12, 0.17, 0.24, 0.2, 0.12, 0.15), text_columns=(0, 1, 2, 3, 4, 5),
              empty="No jobs this period"),
        *note_below(counts),
    )


def _by_issue(issues):
    if not issues:
        return []
    return subsection("By issue", table(headings(ISSUE_COLUMNS), _column_rows(ISSUE_COLUMNS, issues),
                                        (0.28, 0.09, 0.1, 0.08, 0.12, 0.1, 0.13, 0.1)))
