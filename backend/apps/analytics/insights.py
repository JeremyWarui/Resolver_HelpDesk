"""The plain sentences that point at what needs attention: one function per rule, None when a rule has nothing to say."""

from . import metrics
from .quality import JUDGED_FROM
from .words import plural

INSIGHT_ROWS = 5


def build(qs, window, *, campuses, trades, cells, gaps, repeat, technicians) -> list:
    """Up to INSIGHT_ROWS insights, each {kind, text}, in the order of the rules below."""
    found = [
        _weakest_campus(campuses, qs, window),
        _weakest_cell(cells),
        _weakest_technician(technicians),
        _staffing_gap(gaps),
        _repeating_building(repeat),
        _most_escalated_campus(campuses),
        _weakest_trade(trades, cells, one_campus=len(campuses) == 1),
    ]
    return [insight for insight in found if insight][:INSIGHT_ROWS]


def _weakest_campus(campuses, qs, window):
    judged = _judged(campuses)
    if len(judged) < 2:
        return None
    worst = min(judged, key=on_time)
    if not _below_target(worst):
        return None
    before = {row["key"]: on_time(row) for row in _judged(metrics.group(qs, metrics.previous_window(window), ["campus"]))}
    was = before.get(worst["key"])
    change = f", down from {was:g}%" if was is not None and was > on_time(worst) else ""
    return _insight("campus", f"{worst['label']} resolved {on_time(worst):g}% on time, "
                              f"the lowest of {len(judged)} campuses with {JUDGED_FROM} or more resolved jobs{change}.")


def _weakest_cell(cells):
    weak = weak_cells(cells)
    if not weak:
        return None
    cell = min(weak, key=on_time)
    return _insight("trade", f"{cell['label_2']} at {cell['label']}: {cell['total']} tickets, "
                             f"{on_time(cell):g}% on time.")


def _weakest_technician(technicians):
    judged = _judged(technicians)
    if len(judged) < 2:
        return None
    person = min(judged, key=lambda t: (on_time(t), t["label"]))
    if not _below_target(person):
        return None
    return _insight("technician", f"{person['label']}: {person['total']} jobs, {on_time(person):g}% on time, "
                                  f"the lowest of {len(judged)} technicians with {JUDGED_FROM} or more resolved jobs.")


def _staffing_gap(gaps):
    """The trade with the most open work and nobody to do it, and how many more there are."""
    if not gaps:
        return None
    gap, others = gaps[0], len(gaps) - 1
    trade = gap["trade"].lower()
    more = f" Also {plural(others, 'other trade-and-campus pair')} with nobody to send." if others else ""
    return _insight("staffing", f"{gap['campus']} has no {trade} technician and "
                                f"{plural(gap['open'], f'open {trade} job')}.{more}")


def _repeating_building(repeat):
    if repeat is None:
        return None
    return _insight("facility", f"{repeat['facility']}, {repeat['campus']}: {repeat['issue'].lower()} {repeat['span']}.")


def _most_escalated_campus(campuses):
    escalated = [c for c in campuses if c["at_hod"]]
    if len(campuses) < 2 or not escalated:
        return None
    most = max(escalated, key=lambda c: (c["at_hod"], c["label"]))
    return _insight("escalated", f"{most['label']} has {plural(most['at_hod'], 'job')} with the HOD, "
                                 f"the most of any campus.")


def _weakest_trade(trades, cells, one_campus):
    judged = _judged(trades)
    if len(judged) < 2:
        return None
    trade = min(judged, key=on_time)
    # With one campus, the trade-at-campus line has already named it.
    named = one_campus and trade["label"] in {cell["label_2"] for cell in weak_cells(cells)}
    if named or not _below_target(trade):
        return None
    return _insight("trade", f"{trade['label']} resolved {on_time(trade):g}% on time, "
                             f"the lowest of {len(judged)} trades with {JUDGED_FROM} or more resolved jobs.")


def _insight(kind, text):
    return {"kind": kind, "text": text}


def on_time(row):
    """A row's percentage on time."""
    return row["resolution_sla_pct"]


def _below_target(row):
    return on_time(row) < metrics.SLA_TARGET_PCT


def _judged(rows):
    """The rows with enough resolved jobs to judge."""
    return [row for row in rows if on_time(row) is not None and row["settled"] >= JUDGED_FROM]


def weak_cells(cells):
    """The trade-by-campus cells under target, on enough resolved jobs to say so."""
    return [cell for cell in _judged(cells) if _below_target(cell)]
