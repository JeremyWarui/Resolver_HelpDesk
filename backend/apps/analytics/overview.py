"""
The quarterly report's figures from `metrics`, arranged by section, and the
rules that pick what to point at. The Reports page shows part of it.
"""

from apps.accounts.identity import display_name
from apps.common.roles import EVERY_CAMPUS_ROLES
from apps.org.models import Campus, Facility, ServiceItem, Trade

from . import metrics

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
# A trade-by-campus cell, or a technician, needs this many tickets before its
# on-time share is news.
CELL_MIN_TICKETS = 10
INSIGHT_ROWS = 5
# The sections only the Excel and PDF reports print.
PRINTED_ONLY = {"facilities", "campuses", "trade_by_campus", "technicians"}


def build(qs, window: dict, role: str, campus_ids) -> dict:
    """Every section of the overview, over `qs` (already scoped and narrowed).

    `campus_ids` are the campuses an HOS or HOD runs, so a technician with no
    work there this period still has a row.
    """
    # The admin and manager read the campus sections; an HOS or HOD their technicians.
    every_campus = role in EVERY_CAMPUS_ROLES
    current = metrics.public(metrics.totals(qs, window))

    trade_rows = metrics.group(qs, window, ["trade"])
    cells = metrics.group(qs, window, ["campus", "trade"])

    all_campuses = set(Campus.objects.values_list("id", flat=True))
    campuses = figure_table(qs, window, "campus", staffed_at=all_campuses)
    gaps = _staffing_gaps(qs, set(metrics.technicians_by(all_campuses, "campus_id", "trade_id")))
    facility_rows = facilities(qs, window)
    technicians = None if every_campus else technician_table(qs, window, campus_ids)

    data = {
        "target_pct": metrics.SLA_TARGET_PCT,
        "current": current,
        "previous": metrics.before(qs, window),
        "insights": _insights(campuses, trade_rows, cells, gaps, facility_rows, technicians, qs, window),
        "facilities": facility_rows,
        "trades": [
            {k: row[k] for k in ("key", "label", "total", "settled", "resolution_sla_pct", "rating_avg")}
            for row in trade_rows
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


def _staffing_gaps(qs, staffed) -> list:
    """Campus and trade pairs with live work and no technician to send."""
    gaps = [
        {"campus": row["label"], "trade": row["label_2"], "open": row["open_now"]}
        for row in metrics.snapshot(qs, ["campus", "trade"])
        if (row["key"], row["key_2"]) not in staffed
    ]
    return sorted(gaps, key=lambda g: (-g["open"], g["campus"], g["trade"]))


def facilities(qs, window) -> list:
    """Buildings with a pattern worth acting on, most urgent first.

    A building with a repeat case from `metrics.repeats` (the same fault at the
    same place REPEAT_AT times within REPEAT_DAYS, as Facilities and recurring
    issues counts it) is flagged to act on, with a suggestion from that fault's trade. Without a repeat, a building is
    worth watching when it has twice the typical building's faults, or takes
    half as long again as the average to fix.
    """
    by_building = {row["key"]: row for row in metrics.group(qs, window, ["facility"])}
    if not by_building:
        return []
    by_trade = metrics.group(qs, window, ["facility", "trade"])
    live = {row["key"]: row for row in metrics.snapshot(qs, ["facility"])}
    # Each building's repeat cases, one entry per issue: the case with the most jobs at any one place.
    cases: dict = {}
    for case in metrics.repeats(qs, window, REPEAT_AT)["cases"]:
        issues = cases.setdefault(case["facility_id"], {})
        if case["count"] > issues.get(case["service_item_id"], {}).get("total", 0):
            issues[case["service_item_id"]] = {
                "total": case["count"], "span": metrics.span_words(case["count"], case["days"]), "trade": case["trade_code"],
            }
    labels = {p.pk: p.label for p in ServiceItem.objects.select_related("item").filter(
        pk__in={item for issues in cases.values() for item in issues})}
    trade_codes = dict(Trade.objects.values_list("name", "code"))
    places = {
        f.pk: f for f in Facility.objects.filter(pk__in=by_building).select_related("campus", "facility_type")
    }

    counts = sorted(row["total"] for row in by_building.values())
    # The lower median: with few buildings, the upper one is the busiest itself.
    typical = counts[(len(counts) - 1) // 2]
    fix_times = [row["resolution_seconds_avg"] for row in by_building.values() if row["resolution_seconds_avg"]]
    average_fix = sum(fix_times) / len(fix_times) if fix_times else None

    rows = []
    for key, row in by_building.items():
        trades = sorted(
            ({"label": t["label_2"], "code": trade_codes.get(t["label_2"]), "total": t["total"]}
             for t in by_trade if t["key"] == key),
            key=lambda t: (-t["total"], t["label"]),
        )
        repeats = sorted(
            ({"label": labels[item], **found} for item, found in cases.get(key, {}).items()),
            key=lambda i: (-i["total"], i["label"]),
        )
        fix = row["resolution_seconds_avg"]
        if repeats:
            flag = "act"
            # One line per trade the repeats fall in, most repeated first.
            lines = []
            for repeat in repeats:
                line = SUGGESTIONS.get(repeat["trade"]) or f"Inspect the {repeat['label'].lower()} work"
                if line not in lines:
                    lines.append(line)
            suggestion = "; ".join(lines[:2])
        elif len(counts) >= 3 and row["total"] >= max(2 * typical, REPEAT_AT + 2):
            flag, suggestion = "watch", "Many faults: inspect"
        elif fix and average_fix and fix >= 1.5 * average_fix:
            flag, suggestion = "watch", "Slow to fix: review the service"
        else:
            continue
        place = places.get(key)
        rows.append({
            "key": key,
            "label": row["label"],
            "campus": place.campus.name if place else "",
            "type": place.facility_type.name if place else "",
            "total": row["total"],
            "trades": trades,
            "repeats": [{"label": r["label"], "total": r["total"], "span": r["span"]} for r in repeats],
            "open_now": live.get(key, {}).get("open_now", 0),
            "resolution_seconds_avg": fix,
            "flag": flag,
            "suggestion": suggestion,
        })
    rows.sort(key=lambda r: (r["flag"] != "act", -r["total"], r["label"]))
    return rows[:FACILITY_ROWS]


def _insights(campuses, trade_rows, cells, gaps, facilities, technicians, qs, window) -> list:
    """Up to INSIGHT_ROWS plain sentences, each about something below target.

    Rules, in order: the weakest campus, the weakest trade-at-campus cell, the
    weakest technician (for an HOS or HOD), a trade with no technician, the
    building most in need, the campus with most work at the HOD, and the
    weakest trade. A rule with nothing to point at says nothing.
    """
    target = metrics.SLA_TARGET_PCT
    out = []

    measured = [c for c in campuses if c["resolution_sla_pct"] is not None]
    if len(measured) >= 2:
        worst = min(measured, key=lambda c: c["resolution_sla_pct"])
        if worst["resolution_sla_pct"] < target:
            before = {
                row["key"]: row["resolution_sla_pct"]
                for row in metrics.group(qs, metrics.previous_window(window), ["campus"])
            }.get(worst["key"])
            change = f", down from {before:g}%" if before is not None and before > worst["resolution_sla_pct"] else ""
            out.append({
                "kind": "campus",
                "text": f"{worst['label']} resolved {worst['resolution_sla_pct']:g}% on time, "
                        f"the lowest of {len(measured)} campuses{change}.",
            })

    weak_cells = [
        c for c in cells
        if c["total"] >= CELL_MIN_TICKETS and c["resolution_sla_pct"] is not None and c["resolution_sla_pct"] < target
    ]
    if weak_cells:
        cell = min(weak_cells, key=lambda c: c["resolution_sla_pct"])
        out.append({
            "kind": "trade",
            "text": f"{cell['label_2']} at {cell['label']}: {cell['total']} tickets, "
                    f"{cell['resolution_sla_pct']:g}% on time.",
        })

    measured_people = [
        t for t in technicians or ()
        if t["total"] >= CELL_MIN_TICKETS and t["resolution_sla_pct"] is not None
    ]
    if len(measured_people) >= 2:
        person = min(measured_people, key=lambda t: (t["resolution_sla_pct"], t["label"]))
        if person["resolution_sla_pct"] < target:
            out.append({
                "kind": "technician",
                "text": f"{person['label']}: {person['total']} jobs, {person['resolution_sla_pct']:g}% on time, "
                        f"the lowest of {len(measured_people)} technicians with {CELL_MIN_TICKETS} or more jobs.",
            })

    if gaps:
        gap = gaps[0]
        more = f" Also {len(gaps) - 1} other trade-and-campus pair{'s' if len(gaps) > 2 else ''} with nobody to send." if len(gaps) > 1 else ""
        out.append({
            "kind": "staffing",
            "text": f"{gap['campus']} has no {gap['trade'].lower()} technician and "
                    f"{gap['open']} open {gap['trade'].lower()} job{'s' if gap['open'] != 1 else ''}.{more}",
        })

    acting = [f for f in facilities if f["flag"] == "act"]
    if acting:
        place = acting[0]
        repeat = place["repeats"][0]
        out.append({
            "kind": "facility",
            "text": f"{place['label']}, {place['campus']}: {repeat['label'].lower()} {repeat['span']}. "
                    f"See Facility Health.",
        })

    escalated = [c for c in campuses if c["at_hod"]]
    if escalated and len(campuses) >= 2:
        most = max(escalated, key=lambda c: (c["at_hod"], c["label"]))
        out.append({
            "kind": "escalated",
            "text": f"{most['label']} has {most['at_hod']} job{'s' if most['at_hod'] != 1 else ''} with the HOD, "
                    f"the most of any campus.",
        })

    measured_trades = [t for t in trade_rows if t["resolution_sla_pct"] is not None]
    weak_trades = [t for t in measured_trades if t["resolution_sla_pct"] < target]
    said = {c["label_2"] for c in weak_cells} if len(campuses) == 1 else set()
    if len(measured_trades) >= 2 and weak_trades:
        trade = min(weak_trades, key=lambda t: t["resolution_sla_pct"])
        # With one campus, the trade-at-campus line has already said it.
        if trade["label"] not in said:
            out.append({
                "kind": "trade",
                "text": f"{trade['label']} resolved {trade['resolution_sla_pct']:g}% on time, the lowest trade.",
            })

    return out[:INSIGHT_ROWS]

