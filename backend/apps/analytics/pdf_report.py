"""The reports as PDFs, laid out as KSG's are: letterhead, numbered sections, sign-off."""

import io
from datetime import timedelta

from django.utils import timezone

from . import quality
from .metrics import REPEAT_DAYS, REPORT_TZ, SLA_TARGET_PCT
from .overview import REPEAT_AT
from .pdf_parts import (
    AMBER, BOX_LABEL, BOX_NOTE, BOX_VALUE, BROWN, CELL, GREEN, LIME, NOTE, PAGE_WIDTH, RED, SUBHEADING, Pill,
    ProgressBar, approval, bar_chart, boxes, captioned, letterhead, note_below, pair, section, space, subsection,
    table, text, tiles, whole_section, whole_subsection, write_document, write_in,
)
from .report_format import (
    CAMPUS_COLUMNS, CASE_HEADINGS, FINDING_HEADINGS, FINDING_NAMES, HEALTH_HEADINGS, HELD_HEADINGS, HOLD_HEADINGS,
    INDICATOR_HEADINGS, INSIGHT_KINDS, ISSUE_COLUMNS, JOB_HEADINGS, LIVE_HEADINGS, LIVE_PARTS, LIVE_ROWS,
    MONTH_COLUMNS, MOVEMENT_HEADINGS, MOVEMENT_ROWS, NO_PLACE, NOTHING_RAISED, PRIORITY_HEADINGS, SERVICE_HEADINGS,
    SETTLED_HEADINGS, STATUS_HEADINGS, TECHNICIAN_COLUMNS, TRADE_COLUMNS, WAITING_COLUMNS, WATCHLIST_COLUMNS,
    duration, facility_headings, facility_pattern, format_value, headings, hotspot_cards, job_outcome, kind_headings,
    labelled, local, long_date, quality_cards, quality_columns, service_rows, short_date, status_rows,
    trade_campus_headings, trades_text,
)
from .words import plural

# How many jobs a technician's report prints; the workbook has every one.
JOB_ROWS = 40

# The pill colour of each status and escalation level.
STATUS_TONES = {
    "open": "blue", "assigned": "blue", "in_progress": "blue", "pending": "amber",
    "resolved": "green", "closed": "green",
}
LEVEL_TONES = {"technician": "grey", "hos": "amber", "hod": "red"}
# Each kind of insight's (text, cell) colours, as the Reports page tints its first column.
INSIGHT_TONES = {
    "campus": ("#991B1B", "#FEF2F2"), "escalated": ("#991B1B", "#FEF2F2"),
    "trade": ("#92400E", "#FFFBEB"), "staffing": ("#92400E", "#FFFBEB"),
    "facility": ("#1E40AF", "#EFF6FF"), "technician": ("#5B21B6", "#F5F3FF"),
}
NEXT_PERIOD = {"quarter": "the next quarter", "year": "the next financial year", "range": "the next period"}


def build_pdf(data) -> bytes:
    """The report in `data` as a PDF file."""
    layout = {"quarterly": _quarterly, "technician": _technician, "management": _management}[data["report"]]
    name = f", {data['name']}" if "name" in data else ""
    buffer = io.BytesIO()
    write_document(
        buffer, layout(data), title=f"{data['document']}, {data['period']['short']}", subject=data["scope"],
        footer=f"{data['document']}{name}, {data['period']['short']}",
    )
    return buffer.getvalue()


def _letterhead(data, subject):
    return letterhead(data["title"], f"{subject}. {data['period']['title']}", _as_at(data))


def _as_at(data):
    """When the report was made, and whether its period is still running."""
    made = f"{long_date(data['generated'])}, {data['generated']:%H:%M} EAT."
    if not data["period"]["running"]:
        return f"Generated {made}"
    period = "quarter" if data["period"]["kind"] == "quarter" else "financial year"
    return f"Figures as at {made} The {period} is still running."


def _column_rows(columns, rows):
    """Each row, a dict, as the text of its (key, heading, kind) columns."""
    return [[format_value(row[key], kind) for key, _, kind in columns] for row in rows]


def _rating_out_of_5(figures):
    average = figures["rating_avg"]
    return "—" if average is None else f"{format_value(average, 'number')} / 5"


# ─── The quarterly report ───────────────────────────────────────────────────


def _quarterly(data):
    scope = "All campuses" if data["scope"] == "Every campus" else data["scope"]
    return [
        *_letterhead(data, scope),
        *_executive_summary(data),
        *_work_status(data),
        *_backlog(data),
        *_work_done(data),
        *_indicators(data["indicators"]),
        *_breakdowns(data["overview"]),
        *_attention(data),
        *_watchlist(data["watchlist"]),
        *whole_section(9, "Approval", approval()),
    ]


def _executive_summary(data):
    now = data["overview"]["current"]
    on_time = now["resolution_sla_pct"]
    return section(1, "Executive summary", text(data["summary"]), space(3), tiles([
        (now["total"], "Raised", BROWN),
        (now["settled"], "Settled (resolved or closed)", GREEN),
        (now["open_backlog"], "Open now", LIME),
        (now["overdue"], "Overdue now", RED),
        (data["live"]["on_hold"], "On hold now", AMBER),
        (format_value(on_time, "pct"), f"Resolved on time (target {SLA_TARGET_PCT}%)",
         GREEN if (on_time or 0) >= SLA_TARGET_PCT else RED),
        (format_value(now["resolution_seconds_avg"], "duration"), "Time to resolve", BROWN),
        (_rating_out_of_5(now), f"Rating ({plural(now['rating_count'], 'rating')})", BROWN),
    ]))


def _work_status(data):
    statuses = [*status_rows(data["by_status"]), ("Total", sum(data["by_status"].values()))]
    priorities = [*(data["by_priority"] or [("No tickets", "")]), ("Total", sum(n for _, n in data["by_priority"]))]
    return section(
        2, "Work status",
        pair((STATUS_HEADINGS, statuses, "Total"), (PRIORITY_HEADINGS, priorities, "Total")),
        *note_below("Of the tickets raised in the period, where each stands now."),
    )


def _backlog(data):
    live = data["live"]
    right_now = [*labelled(LIVE_ROWS, live), ("Open now", live["open_now"]), *labelled(LIVE_PARTS, live)]
    return [
        *section(
            3, "Backlog and holds",
            pair((MOVEMENT_HEADINGS, labelled(MOVEMENT_ROWS, data["movement"]), None),
                 (LIVE_HEADINGS, right_now, "Open now")),
            *note_below("Movement counts what happened in the period, whenever the ticket was raised. "
                        "Live work is as of now, whatever the period."),
        ),
        *subsection("On hold now, by reason", _holds_now(data["overview"]["bottlenecks"])),
        *_holds_in_period(data["held"]),
        *_waiting_longest(data["waiting"]),
    ]


def _holds_now(holds):
    rows = [[row["label"], str(row["total"]), trades_text(row), short_date(local(row["since"]))] for row in holds]
    return table(HOLD_HEADINGS, rows, (0.36, 0.14, 0.32, 0.18), text_columns=(0, 2), empty="Nothing is on hold")


def _holds_in_period(held):
    rows = [
        [row["label"], str(row["placed"]), str(row["released"]), duration(row["held_seconds_avg"]),
         str(row["still_held"]), trades_text(row)]
        for row in held
    ]
    return subsection(
        "Holds placed in the period, by reason",
        table(HELD_HEADINGS, rows, (0.27, 0.09, 0.1, 0.12, 0.14, 0.28), text_columns=(0, 5),
              empty="No job was put on hold"),
        note="A hold counts in the period it was placed. Its length runs to when work resumed, "
             "the job was resolved or the hold's reason changed.",
    )


def _waiting_longest(waiting):
    rows = [
        [r["ticket_no"], r["campus"], r["service"], r["facility"], Pill(r["status"], STATUS_TONES[r["status_code"]]),
         r["waiting_on"], short_date(r["since"]), str(r["days"])]
        for r in waiting["rows"]
    ]
    return subsection(
        "Waiting longest",
        table(headings(WAITING_COLUMNS), rows, (0.17, 0.09, 0.17, 0.15, 0.11, 0.13, 0.11, 0.07),
              text_columns=(0, 1, 2, 3, 4, 5, 6), empty="Nothing is open"),
        note=f"Showing the {plural(len(rows), 'ticket')} waiting longest of {waiting['count']} open. "
             f"Days count from when the clock last started.",
    )


def _work_done(data):
    overview = data["overview"]
    settled = [(row["label"], row["settled"]) for row in overview["trades"]]
    total = sum(count for _, count in settled)
    delivered = [(label, format_value(value, kind)) for label, value, kind in service_rows(overview["current"])]
    return [
        *section(
            4, "Work done",
            pair((SETTLED_HEADINGS, [*(settled or [("No tickets", "")]), ("Total settled", total)], "Total settled"),
                 (SERVICE_HEADINGS, delivered, None)),
            *note_below("Time to respond runs from raised to first assigned; "
                        "time to resolve leaves out time on hold."),
        ),
        *whole_subsection(
            f"Tickets raised and settled, by {data['bucket']}", [_trend_chart(data)],
            intro="Of the tickets raised in each, how many are settled now. Weeks start on Monday.",
        ),
        *_facility_health(overview["facilities"]),
    ]


def _trend_chart(data):
    """Raised and settled per bucket, every bucket of the period drawn, empty ones too."""
    counted = {timezone.localtime(p["bucket"], REPORT_TZ).date(): p for p in data["overview"]["trend"]}
    days = trend_buckets(data["from"], data["to"], data["bucket"])
    points = [counted.get(day, {"total": 0, "settled": 0}) for day in days]
    names = [bucket_label(day, data["bucket"]) for day in days]
    return bar_chart(names, [
        ("Raised", [p["total"] for p in points], BROWN),
        ("Settled", [p["settled"] for p in points], GREEN),
    ])


def trend_buckets(start, end, bucket):
    """The first day of every day, week (from Monday) or month bucket that a period touches."""
    day = start.date()
    if bucket == "week":
        day -= timedelta(days=day.weekday())
    elif bucket == "month":
        day = day.replace(day=1)
    days = []
    while day <= end.date():
        days.append(day)
        if bucket == "month":
            # 32 days on from the 1st always lands in the next month.
            day = (day + timedelta(days=32)).replace(day=1)
        else:
            day += timedelta(days=7 if bucket == "week" else 1)
    return days


def bucket_label(day, bucket):
    """6 Oct for a day or a week; Oct 2026 for a month."""
    return f"{day:%b %Y}" if bucket == "month" else f"{day.day} {day:%b}"


def _facility_health(facilities):
    rows = [
        # A non-breaking space keeps "4h 15m" on one line.
        [row["label"], row["campus"], row["type"], str(row["total"]), trades_text(row),
         facility_pattern(row).replace("h ", "h\u00a0"), row["suggestion"], str(row["open_now"])]
        for row in facilities
    ]
    return subsection(
        "Facility Health",
        table(HEALTH_HEADINGS, rows, (0.17, 0.1, 0.12, 0.08, 0.15, 0.17, 0.14, 0.07), text_columns=(0, 1, 2, 4, 5, 6),
              empty="No building shows a pattern."),
        intro=f"Buildings where one fault came back at one place {REPEAT_AT} times or more within "
              f"{REPEAT_DAYS} days, or that are busy or slow to fix, and in which trade.",
    )


def _indicators(indicators):
    rows = [
        [row["code"], row["label"], "Not set" if row["target"] is None else f"{row['target']}%",
         format_value(row["period"], row["kind"]), format_value(row["fy"], row["kind"]),
         text("No target", NOTE) if row["progress"] is None else ProgressBar(row["progress"], PAGE_WIDTH * 0.15 - 10)]
        for row in indicators
    ]
    return section(
        5, "Indicator performance (service targets)",
        table(INDICATOR_HEADINGS, rows, (0.07, 0.41, 0.1, 0.12, 0.15, 0.15), text_columns=(0, 1)),
        *note_below(f"The financial year to date runs from 1 July to the end of the period. Only the on-time share "
                    f"has an agreed target ({SLA_TARGET_PCT}%); the bar shows how close the period came to it."),
    )


def _breakdowns(overview):
    """Section 6: campuses for a report over every campus, technicians for one campus's, then trades."""
    if "campuses" in overview:
        title, first = "Campuses and trades", _campuses(overview["campuses"])
    else:
        title, first = "Technicians and trades", _technicians(overview["technicians"])
    trades = table(headings(TRADE_COLUMNS), _column_rows(TRADE_COLUMNS, overview["trades"]),
                   (0.36, 0.16, 0.16, 0.16, 0.16), empty="No tickets")
    return [
        *section(6, title, *first),
        *subsection("Trades", trades),
        *(_trades_by_campus(overview["trade_by_campus"]) if "trade_by_campus" in overview else []),
    ]


def _campuses(campuses):
    return captioned(
        "Campuses",
        table(headings(CAMPUS_COLUMNS), _column_rows(CAMPUS_COLUMNS, campuses),
              (0.1, 0.08, 0.08, 0.1, 0.08, 0.1, 0.11, 0.08, 0.12, 0.15), empty="No tickets"),
        intro=f"Target: {SLA_TARGET_PCT}% on time.",
    )


def _technicians(technicians):
    return captioned(
        "Technicians",
        table(headings(TECHNICIAN_COLUMNS), _column_rows(TECHNICIAN_COLUMNS, technicians),
              (0.3, 0.1, 0.12, 0.17, 0.17, 0.14), empty="No technicians"),
        intro=f"Jobs raised this period and assigned to each. Target: {SLA_TARGET_PCT}% on time.",
    )


def _trades_by_campus(grid):
    trades = grid["trades"]
    rows = [[row["campus"], *(str(row["counts"].get(t, 0)) for t in trades), str(row["total"])] for row in grid["rows"]]
    rows.append(["All", *(str(grid["totals"][t]) for t in trades), str(grid["total"])])
    columns = len(trades) + 1
    return subsection(
        "Trades by campus",
        table(trade_campus_headings(trades), rows, [0.2] + [0.8 / columns] * columns, total=True),
        intro="Tickets raised in each trade at each campus.",
    )


def _attention(data):
    insights = data["overview"]["insights"]
    flagged = _insights_table(insights) if insights else text("Nothing is below target this period.")
    next_period = NEXT_PERIOD[data["period"]["kind"]]
    return [
        *section(7, "Attention, challenges and recommendations",
                 *captioned("Needs your attention", flagged, intro="Flagged by the figures.")),
        *whole_subsection(
            "For the section to complete",
            [space(1.5), write_in([("Challenges", 2), ("Recommendations", 2), (f"Priorities for {next_period}", 2)])],
            intro="Written by hand before the report is signed.",
        ),
    ]


def _insights_table(insights):
    """A row per insight: its kind in that kind's colours, then the sentence."""
    rows, tints = [], []
    for number, insight in enumerate(insights):
        ink, tint = INSIGHT_TONES[insight["kind"]]
        rows.append([text(INSIGHT_KINDS[insight["kind"]], CELL, bold=True, colour=ink), text(insight["text"], CELL)])
        tints.append(("BACKGROUND", (0, number), (0, number), tint))
    return boxes(rows, (0.16, 0.84), ("TOPPADDING", (0, 0), (-1, -1), 4), *tints)


def _watchlist(watchlist):
    rows = [
        [r["ticket_no"], r["campus"], r["service"], r["facility"], short_date(r["due"]), str(r["days_late"]),
         Pill(r["level"], LEVEL_TONES[r["level_code"]]), r["with"]]
        for r in watchlist["rows"]
    ]
    return section(
        8, "Overdue and escalation watchlist",
        table(headings(WATCHLIST_COLUMNS), rows, (0.17, 0.09, 0.17, 0.15, 0.11, 0.07, 0.09, 0.15),
              text_columns=(0, 1, 2, 3, 4, 6, 7), empty="Nothing is overdue right now."),
        *note_below(f"The {plural(len(rows), 'ticket')} furthest past {'its' if len(rows) == 1 else 'their'} deadline, "
                    f"of {watchlist['count']} overdue now. On-hold work is never overdue."),
    )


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
        [_box("Technician", data["name"]), _box("Campus", campuses or "—"), _box("Trades", trades or "—")],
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
    return boxes([[[text(line) for line in lines or ["No trade is linked to this account."]]]], (1,),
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
    figures = len(ISSUE_COLUMNS) - 1
    return subsection("By issue", table(headings(ISSUE_COLUMNS), _column_rows(ISSUE_COLUMNS, issues),
                                        [0.28] + [0.72 / figures] * figures))


# ─── The management report ──────────────────────────────────────────────────


def _management(data):
    figures, hotspots = data["quality"], data["hotspots"]
    return [
        *_letterhead(data, data["scope"]),
        *section(1, "Headline figures", _card_tiles(quality_cards(figures), _quality_tones(figures))),
        *section(2, "What management should know", _findings(figures["findings"])),
        *section(3, "Month by month", table(
            headings(MONTH_COLUMNS), _column_rows(MONTH_COLUMNS, figures["months"]),
            (0.32, 0.17, 0.17, 0.17, 0.17), empty="Nothing raised")),
        *section(4, "By section", _quality_table("Section", figures["sections"])),
        *section(5, "By campus", _quality_table("Campus", figures["campuses"])),
        *section(6, "Facilities at a glance", _card_tiles(hotspot_cards(hotspots), (RED, AMBER, BROWN, BROWN))),
        *section(7, "Facilities with the most jobs", _busiest_facilities(hotspots)),
        *section(8, "Same issue, same place", _repeat_cases(hotspots["cases"])),
        *section(9, "Jobs by kind of work and facility type", _kinds_by_type(hotspots["grid"])),
        space(4), text(
            f"Within target is resolved jobs that finished by their target, of those with one; the target is "
            f"{SLA_TARGET_PCT}%. A section is judged on {quality.JUDGED_FROM} resolved jobs or more. Jobs open past "
            f"target are late with no outcome yet and are in no share until they close.", NOTE),
    ]


def _card_tiles(cards, colours):
    """The web page's cards, (label, value, detail) each, as tiles."""
    return tiles([(value, f"{label}: {detail}" if detail else label, colour)
                  for (label, value, detail), colour in zip(cards, colours)])


def _quality_tones(figures):
    """The colour of each of `quality_cards`: red where the figure is a problem."""
    c = figures["cards"]
    within = BROWN if c["within_pct"] is None else GREEN if c["within_pct"] >= figures["target_pct"] else RED
    return BROWN, within, RED if c["late"] else GREEN, RED if c["overdue"] else GREEN, AMBER


def _findings(findings):
    rows = [[FINDING_NAMES[f["kind"]], f["text"]] for f in findings] or [["", NOTHING_RAISED]]
    return table(FINDING_HEADINGS, rows, (0.18, 0.82), text_columns=(0, 1))


def _quality_table(place, rows):
    columns = quality_columns(place)
    return table(headings(columns), _column_rows(columns, rows), (0.28, 0.12, 0.12, 0.12, 0.14, 0.11, 0.11),
                 empty="Nothing raised")


def _busiest_facilities(hotspots):
    rows = []
    for f in hotspots["facilities"]:
        issue = f["issue"] or {"name": "—", "count": ""}
        rows.append([f["name"], f["type"], f["campus"], str(f["jobs"]), issue["name"], str(issue["count"]),
                     str(f["repeats"]), *(str(n) for n in f["trend"])])
    months = hotspots["trend_months"]
    return table(facility_headings(months), rows,
                 (0.15, 0.11, 0.1, 0.06, 0.19, 0.07, 0.09, *([0.23 / len(months)] * len(months))),
                 text_columns=(0, 1, 2, 4), empty="Nothing raised")


def _repeat_cases(cases):
    rows = [[c["issue"], c["facility"], c["campus"], c["location"] or NO_PLACE, str(c["count"]), c["span"], c["note"]]
            for c in cases]
    return table(CASE_HEADINGS, rows, (0.2, 0.13, 0.09, 0.13, 0.07, 0.15, 0.23), text_columns=(0, 1, 2, 3, 5, 6),
                 empty=f"No issue came back {REPEAT_AT} times at one place")


def _kinds_by_type(grid):
    types = grid["types"]
    rows = [[row["trade"], *(str(row["jobs"].get(t, 0)) for t in types)] for row in grid["rows"]]
    return table(kind_headings(types), rows, (0.3, *([0.7 / max(1, len(types))] * len(types))), empty="Nothing raised")
