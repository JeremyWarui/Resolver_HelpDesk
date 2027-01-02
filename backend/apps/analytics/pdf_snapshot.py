"""The maintenance snapshot as a page: request totals, three verdicts, tables of performance, and the key points."""

from .metrics import SLA_TARGET_PCT
from .pdf_parts import (
    BROWN, LIME, MUTED, NOTE, PAGE_WIDTH, WHITE, Bars, Dots, Pill, columns, headline, rule, space,
    style, subsection, table, text,
)
from .report_format import CAMPUS_COLUMNS, POINT_COLUMNS, SECTION_COLUMNS, TECHNICIAN_COLUMNS, as_at, format_value, headings
from .snapshot import ACT, ON_TRACK, TOO_FEW, WATCH

VERDICT_TONES = {ON_TRACK: "green", WATCH: "amber", ACT: "red", TOO_FEW: "grey"}

TITLE = style("snapshot-title", 17, 20, bold=True)
PLACE = style("snapshot-place", 8.7, 12, colour=MUTED)
QUESTION = style("snapshot-question", 10.5, 13, bold=True)
FIGURE = style("snapshot-figure", 24, 28, bold=True)
SMALL = style("snapshot-small", 8.5, 11)
BAND_FIGURE = style("band-figure", 19, 22, bold=True, colour=WHITE)
BAND_LABEL = style("band-label", 9, 11, colour=WHITE)
KEY_FIGURE = style("key-figure", 19, 22, bold=True)
KEY_LABEL = style("key-label", 9, 11)

# The width of one of the three verdicts, less the gap to the next.
VERDICT_WIDTH = PAGE_WIDTH / 3 - 14
PICTURE_HEIGHT = 62


def layout(data):
    return [
        text(data["title"], TITLE),
        text(f"Kenya School of Government. {data['scope']}. {data['period']['title']}.", PLACE),
        text(f"{as_at(data)} Resolved counts every job finished in the period, whenever it was raised.", NOTE),
        space(1.5), rule(), space(2.5),
        headline(data["headline"]), space(2.5),
        _request_band(data), space(3.5),
        columns([_facilities(data["facilities"]), _service(data), _satisfaction(data)]),
        *_performance(data),
        *subsection("Key points to note", table(
            headings(POINT_COLUMNS), _rows(POINT_COLUMNS, data["points"]), (0.25, 0.35, 0.4), text_columns=(0, 1, 2),
            empty="Nothing to note in the period.")),
    ]


def _request_band(data):
    """How many requests were raised, resolved, resolved on time and are open, side by side."""
    late = f", {data['overdue']} overdue" if data["overdue"] else ""
    figures = [
        (data["raised"], "requests raised"), (data["resolved"], "resolved"),
        (data["on_time"], "resolved in agreed time"), (data["open"], f"still open{late}"),
    ]
    cells = [[text(value, BAND_FIGURE), text(label, BAND_LABEL)] for value, label in figures]
    cells[2] = [text(data["on_time"], KEY_FIGURE), text("resolved in agreed time", KEY_LABEL)]
    return columns(cells, fills=(BROWN, BROWN, LIME, BROWN))


# ─── The verdicts ───────────────────────────────────────────────────────────


def _verdict(question, figure, unit, reading, picture):
    """One of the three: the question, its figure, the verdict, a picture and a note."""
    return [
        text(question, QUESTION), _figure(figure, unit), Pill(reading["verdict"], VERDICT_TONES[reading["verdict"]]),
        space(3), picture, space(1.5), text(reading["note"], SMALL),
    ]


def _figure(value, unit):
    return text(value, FIGURE, after=f" {unit}")


def _facilities(reading):
    sound = reading["total"] - reading["came_back"]
    return _verdict("Facilities health", sound, f"of {reading['total']} with no repeat", reading,
                    Dots(sound, reading["came_back"], VERDICT_WIDTH, PICTURE_HEIGHT))


def _service(data):
    bars = []
    for month in data["months"]:
        resolved, pct = month["met"] + month["missed"], month["resolution_sla_pct"]
        bars.append((month["label"], (pct or 0) / 100, "none" if pct is None else f"{pct}% of {resolved}"))
    reading = data["service"]
    pct = reading["pct"]
    return _verdict("Service quality", "—" if pct is None else f"{pct}%", "on time",
                    {**reading, "note": f"The red line is the {SLA_TARGET_PCT}% target. {reading['note']}"},
                    Bars(bars, VERDICT_WIDTH, PICTURE_HEIGHT, goal=SLA_TARGET_PCT / 100))


def _satisfaction(data):
    most = max(row["count"] for row in data["stars"]) or 1
    bars = [(f"{row['stars']} star{'' if row['stars'] == 1 else 's'}", row["count"] / most, str(row["count"]))
            for row in data["stars"]]
    average = data["satisfaction"]["average"]
    return _verdict("Customer satisfaction", format_value(average, "rating"), "of 5", data["satisfaction"],
                    Bars(bars, VERDICT_WIDTH, PICTURE_HEIGHT))


# ─── The tables ─────────────────────────────────────────────────────────────


def _performance(data):
    if "campuses" in data:
        rows = [{**row, "verdict": Pill(row["verdict"], VERDICT_TONES[row["verdict"]])} for row in data["campuses"]]
        return subsection("Performance by campus", table(
            headings(CAMPUS_COLUMNS), _rows(CAMPUS_COLUMNS, rows), (0.15, 0.1, 0.18, 0.2, 0.11, 0.1, 0.16),
            text_columns=(0, 3), empty="No campus"))
    parts = subsection("Performance by section", table(
        headings(SECTION_COLUMNS), _rows(SECTION_COLUMNS, data["sections"]), (0.36, 0.1, 0.12, 0.18, 0.13, 0.11),
        empty="Nothing was raised"))
    if "technicians" in data:
        rows = [{**row, "label": f"{row['label']}, {row['trades']}" if row["trades"] else row["label"]}
                for row in data["technicians"]]
        parts += subsection("Performance by technician", table(
            headings(TECHNICIAN_COLUMNS), _rows(TECHNICIAN_COLUMNS, rows), (0.36, 0.1, 0.12, 0.18, 0.13, 0.11),
            empty="No technicians"))
    return parts


def _rows(columns, rows):
    """Each row, a dict, as the text of its (key, heading, kind) columns."""
    return [[_cell(row, key, kind) for key, _, kind in columns] for row in rows]


def _cell(row, key, kind):
    if key == "on_time":
        return f"{row['on_time']} of {row['resolved']}" if row["resolved"] else "—"
    return row[key] if isinstance(row[key], Pill) else format_value(row[key], kind)
