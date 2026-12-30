"""
The quarterly report's figures from `metrics`, arranged by section, and the
buildings that need attention. The Reports page shows part of it.
"""

from apps.accounts.identity import display_name
from apps.common.roles import EVERY_CAMPUS_ROLES
from apps.org.models import Campus, Facility, ServiceItem, Trade

from . import insights, metrics

# What a building's repeated fault suggests, by trade code. A trade the admin
# adds later falls back to a plain "inspect" line.
SUGGESTIONS = {
    "ELEC": "Electrical survey",
    "PLUMB": "Plumbing overhaul",
    "MAS": "Masonry and drainage works",
    "CARP": "Carpentry repairs or replacement",
    "PAINT": "Repaint",
}
# The same fault this many times at one place within `metrics.REPEAT_DAYS` is a pattern.
REPEAT_AT = 3
# How many buildings Facility Health lists.
FACILITY_ROWS = 7
# The sections only the Excel and PDF reports print.
PRINTED_ONLY = {"facilities", "campuses", "trade_by_campus", "technicians"}


def build(qs, window: dict, role: str, campus_ids) -> dict:
    """Every section of the overview, over `qs` (already scoped and narrowed).

    `campus_ids` are the campuses an HOS or HOD runs, so a technician with no
    work there this period still has a row.
    """
    trades = metrics.group(qs, window, ["trade"])
    cells = metrics.group(qs, window, ["campus", "trade"])
    all_campuses = set(Campus.objects.values_list("id", flat=True))
    campuses = figure_table(qs, window, "campus", staffed_at=all_campuses)
    buildings = facilities(qs, window)
    # The admin and manager read a row per campus; an HOS or HOD a row per technician.
    every_campus = role in EVERY_CAMPUS_ROLES
    technicians = [] if every_campus else technician_table(qs, window, campus_ids)

    data = {
        "target_pct": metrics.SLA_TARGET_PCT,
        "current": metrics.public(metrics.totals(qs, window)),
        "previous": metrics.before(qs, window),
        "insights": insights.build(
            qs, window, campuses=campuses, trades=trades, cells=cells, gaps=_staffing_gaps(qs, all_campuses),
            facilities=buildings, technicians=technicians,
        ),
        "facilities": buildings,
        "trades": [
            {k: row[k] for k in ("key", "label", "total", "settled", "resolution_sla_pct", "rating_avg")}
            for row in trades
        ],
        "trend": metrics.trend(qs, window, window["bucket"]),
        "bottlenecks": metrics.bottlenecks(qs),
    }
    if every_campus:
        data["campuses"] = campuses
        data["trade_by_campus"] = _trade_by_campus(cells)
    else:
        data["technicians"] = technicians
    return data


def page(qs, window: dict, role: str, campus_ids) -> dict:
    """The part of the overview the Reports page shows."""
    data = build(qs, window, role, campus_ids)
    return {name: section for name, section in data.items() if name not in PRINTED_ONLY}


def figure_table(qs, window: dict, dimension: str, *, staffed_at=None) -> list:
    """A row per campus or per trade over `qs` and `window`.

    Given `staffed_at` (campus ids), each row also counts the working technicians there
    (`technicians`) and the live jobs each holds (`jobs_each`), which the report prints.
    """
    technicians = None if staffed_at is None else metrics.technicians_by(staffed_at, f"{dimension}_id")
    return _table_rows(metrics.group(qs, window, [dimension]), metrics.snapshot(qs, [dimension]), technicians)


# The columns of a technician's row.
TECHNICIAN_KEYS = ("key", "label", "total", "open_now", "overdue", "resolution_sla_pct", "resolution_seconds_avg",
                   "rating_avg")


def technician_table(qs, window: dict, campus_ids) -> list:
    """One row per technician: jobs raised in the window and assigned to them,
    how those went, and what they hold right now.

    Everyone covering `campus_ids` has a row, work or none; so does anyone
    else holding work in `qs`. Unassigned work belongs to nobody and is left out.
    """
    live = [row for row in metrics.snapshot(qs, ["technician"]) if row["key"] is not None]
    links = metrics.working_links(campus_ids).select_related("user")
    covering = {link.user_id: display_name(link.user) for link in links}
    rows = _table_rows(metrics.group(qs, window, ["technician"]), live, None, covering)
    return [{k: row[k] for k in TECHNICIAN_KEYS} for row in rows]


def _table_rows(rows, live_rows, technicians, labels=None) -> list:
    """One row per key with work raised in the period or live now, and per key in `labels`.

    `technicians`, when given, is everyone covering each key, so a technician who works two
    campuses counts at both.
    """
    period = {row["key"]: row for row in rows}
    live = {row["key"]: row for row in live_rows}
    named = {**{k: r["label"] for k, r in live.items()}, **{k: r["label"] for k, r in period.items()}}
    for key, label in (labels or {}).items():
        named.setdefault(key, label)
    out = []
    for key, label in named.items():
        row = period.get(key, {})
        now = live.get(key, {})
        entry = {
            "key": key,
            "label": label,
            "total": row.get("total", 0),
            "open_now": now.get("open_now", 0),
            "overdue": now.get("overdue", 0),
            "at_hod": now.get("at_hod", 0),
            "resolution_sla_pct": row.get("resolution_sla_pct"),
            "resolution_seconds_avg": row.get("resolution_seconds_avg"),
            "rating_avg": row.get("rating_avg"),
        }
        if technicians is not None:
            staff = technicians.get(key, 0)
            entry["technicians"] = staff
            entry["jobs_each"] = round(now.get("live_assigned", 0) / staff, 1) if staff else None
        out.append(entry)
    return sorted(out, key=lambda c: c["label"])


def _trade_by_campus(cells) -> dict:
    """Tickets raised per trade at each campus, as a grid with totals."""
    trades = sorted({c["label_2"] for c in cells})
    by_campus = {}
    for cell in cells:
        row = by_campus.setdefault(cell["label"], {"campus": cell["label"], "counts": {}, "total": 0})
        row["counts"][cell["label_2"]] = cell["total"]
        row["total"] += cell["total"]
    rows = sorted(by_campus.values(), key=lambda r: r["campus"])
    return {
        "trades": trades,
        "rows": rows,
        "totals": {t: sum(r["counts"].get(t, 0) for r in rows) for t in trades},
        "total": sum(r["total"] for r in rows),
    }


def _staffing_gaps(qs, campus_ids) -> list:
    """Campus and trade pairs with live work and no technician to send, most open work first."""
    staffed = metrics.technicians_by(campus_ids, "campus_id", "trade_id")
    gaps = [
        {"campus": row["label"], "trade": row["label_2"], "open": row["open_now"]}
        for row in metrics.snapshot(qs, ["campus", "trade"])
        if (row["key"], row["key_2"]) not in staffed
    ]
    return sorted(gaps, key=lambda g: (-g["open"], g["campus"], g["trade"]))


def facilities(qs, window) -> list:
    """Buildings with a pattern worth acting on, most urgent first.

    One with a repeat case from `metrics.repeats` is flagged "act", with a suggestion from that fault's trade.
    Without one, a building is flagged "watch" when it has twice the typical building's faults, or takes half
    as long again as the average to fix.
    """
    by_building = {row["key"]: row for row in metrics.group(qs, window, ["facility"])}
    if not by_building:
        return []
    trades = _trades_at_buildings(qs, window)
    repeats = _repeats_at_buildings(qs, window)
    live = {row["key"]: row["open_now"] for row in metrics.snapshot(qs, ["facility"])}
    places = Facility.objects.select_related("campus", "facility_type").in_bulk(by_building)
    judge = _building_judge(by_building.values())

    rows = []
    for key, row in by_building.items():
        found = repeats.get(key, [])
        flag, suggestion = ("act", _suggestion(found)) if found else judge(row)
        if not flag:
            continue
        rows.append({
            "key": key,
            "label": row["label"],
            "campus": places[key].campus.name,
            "type": places[key].facility_type.name,
            "total": row["total"],
            "trades": trades[key],
            "repeats": [{k: repeat[k] for k in ("label", "total", "span")} for repeat in found],
            "open_now": live.get(key, 0),
            "resolution_seconds_avg": row["resolution_seconds_avg"],
            "flag": flag,
            "suggestion": suggestion,
        })
    rows.sort(key=lambda r: (r["flag"] != "act", -r["total"], r["label"]))
    return rows[:FACILITY_ROWS]


def _trades_at_buildings(qs, window) -> dict:
    """{facility id: its trades, the one with most tickets first}."""
    codes = dict(Trade.objects.values_list("name", "code"))
    trades = {}
    for row in metrics.group(qs, window, ["facility", "trade"]):
        trades.setdefault(row["key"], []).append(
            {"label": row["label_2"], "code": codes[row["label_2"]], "total": row["total"]}
        )
    return {key: sorted(rows, key=most_first) for key, rows in trades.items()}


def _repeats_at_buildings(qs, window) -> dict:
    """{facility id: its repeating issues, most repeated first}, an issue read at the place it repeated most."""
    # Cases come most repeated first, so the first of an issue at a building is the one to keep.
    first_cases = {}
    for case in metrics.repeats(qs, window, REPEAT_AT)["cases"]:
        first_cases.setdefault((case["facility_id"], case["service_item_id"]), case)
    issues = ServiceItem.objects.select_related("item").in_bulk({issue for _, issue in first_cases})
    repeats = {}
    for (facility, issue), case in first_cases.items():
        repeats.setdefault(facility, []).append({
            "label": issues[issue].label, "total": case["count"], "trade": case["trade_code"],
            "span": metrics.span_words(case["count"], case["days"]),
        })
    return {key: sorted(rows, key=most_first) for key, rows in repeats.items()}


def most_first(row):
    """Sorts rows by their count, the most first, then by name."""
    return -row["total"], row["label"]


def _suggestion(repeats) -> str:
    """What the two most repeated trades call for."""
    lines = [SUGGESTIONS.get(r["trade"]) or f"Inspect the {r['label'].lower()} work" for r in repeats]
    return "; ".join(list(dict.fromkeys(lines))[:2])


def _building_judge(rows):
    """A function giving a building without repeats its (flag, suggestion), or (None, "") when it is unremarkable."""
    counts = sorted(row["total"] for row in rows)
    # The lower median: with few buildings, the upper one is the busiest itself.
    typical = counts[(len(counts) - 1) // 2]
    fix_times = [row["resolution_seconds_avg"] for row in rows if row["resolution_seconds_avg"]]
    average_fix = sum(fix_times) / len(fix_times) if fix_times else None

    def judge(row):
        if len(counts) >= 3 and row["total"] >= max(2 * typical, REPEAT_AT + 2):
            return "watch", "Many faults: inspect"
        if row["resolution_seconds_avg"] and row["resolution_seconds_avg"] >= 1.5 * average_fix:
            return "watch", "Slow to fix: review the service"
        return None, ""

    return judge

