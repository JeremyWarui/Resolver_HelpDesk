"""The maintenance snapshot: its verdicts, its tables and its key points, and that Excel and PDF both say them."""

from datetime import timedelta

import pytest
from django.utils import timezone

from apps.accounts.identity import display_name
from apps.analytics import metrics, sections
from apps.analytics.report_data import report_data
from apps.tickets.models import Ticket
from tests import factories
from tests.test_export import _pdf, _sheet, _summary, _table, _workbook

pytestmark = pytest.mark.django_db


def _data(user, campus=None, **period):
    return report_data(user, user.role, metrics.resolve_window(period or {"days": 30}), campus)


def _settled(requester, campus, trade, *, late=False, stars=None, days_ago=3, **fields):
    """A closed job, on time unless `late`, rated `stars` when given."""
    ticket = factories.make_ticket(requester, campus, trade, **fields)
    raised = timezone.now() - timedelta(days=days_ago)
    due = raised + timedelta(hours=8)
    Ticket.objects.filter(pk=ticket.pk).update(
        status="closed", created_at=raised, clock_started_at=raised, resolution_due_at=due, rating=stars,
        rated_at=timezone.now() if stars else None,
        resolved_at=due + timedelta(hours=1 if late else -1),
    )
    return ticket


def _overdue(requester, campus, trade, **fields):
    ticket = factories.make_ticket(requester, campus, trade, **{"status": "in_progress", **fields})
    Ticket.objects.filter(pk=ticket.pk).update(resolution_due_at=timezone.now() - timedelta(hours=2))
    return ticket


def _points(data):
    return [(p["where"], p["what"], p["why"]) for p in data["points"]]


# ─── The totals and the verdicts ────────────────────────────────────────────


@pytest.mark.parametrize("late, verdict", [(5, "On track"), (6, "Watch"), (7, "Watch"), (8, "Act now")])
def test_service_is_judged_on_the_share_resolved_on_time(manager, requester, nrb, electrical, priorities, late, verdict):
    for n in range(20):  # 75, 70, 65 and 60 per cent on time
        _settled(requester, nrb, electrical, late=n < late)

    assert _data(manager)["service"] == {"pct": 100 - 5 * late, "verdict": verdict, "note": ""}


def test_too_little_work_is_not_judged(manager, requester, nrb, electrical, priorities):
    for _ in range(metrics.JUDGED_FROM - 1):
        _settled(requester, nrb, electrical, late=True)
    for ticket in Ticket.objects.all()[: sections.ENOUGH - 1]:
        factories.rate_ticket(ticket, 1)

    data = _data(manager)

    assert data["service"]["verdict"] == data["satisfaction"]["verdict"] == "Too few to judge"
    assert data["service"]["pct"] is None and data["satisfaction"]["average"] is None


# ─── Who reads what ─────────────────────────────────────────────────────────


def test_the_whole_school_has_a_row_per_campus_and_names_no_technician(
    manager, admin_user, requester, msa_requester, nrb, msa, electrical, priorities, nrb_electrician
):
    for n in range(10):
        _settled(requester, nrb, electrical, late=n < 3)
    _overdue(msa_requester, msa, electrical, assigned_to=nrb_electrician)

    data = _data(manager)

    assert data["scope"] == "Whole school" and "technicians" not in data and "sections" not in data
    nairobi, mombasa = data["campuses"]
    assert (nairobi["label"], nairobi["raised"], nairobi["on_time"], nairobi["resolved"]) == ("Nairobi", 10, 7, 10)
    assert (nairobi["on_time_pct"], nairobi["verdict"]) == (70, "Watch")
    assert (mombasa["overdue"], mombasa["verdict"]) == (1, "Too few to judge")
    assert display_name(nrb_electrician) not in str(data)
    assert _data(admin_user)["campuses"] == data["campuses"]


# ─── The two files ──────────────────────────────────────────────────────────


@pytest.fixture
def busy(requester, nrb, electrical, priorities, nrb_electrician):
    for n in range(10):
        _settled(requester, nrb, electrical, late=n < 2, stars=4, assigned_to=nrb_electrician)
    _overdue(requester, nrb, electrical, assigned_to=nrb_electrician)


@pytest.mark.parametrize("role, sheets", [
    ("manager", ["Snapshot", "Key points", "Campuses", "Months", "Ratings"]),
    ("nrb_hod", ["Snapshot", "Key points", "Sections", "Technicians", "Months", "Ratings"]),
])
def test_the_workbook_holds_the_snapshot_and_nothing_else(api, request, busy, role, sheets):
    user = request.getfixturevalue(role)
    data, wb = _data(user), _workbook(api, user, days=30)

    assert wb.sheetnames == sheets
    summary = _summary(wb)
    assert [summary[k] for k in ("Raised", "Resolved", "Resolved in agreed time", "Still open", "Overdue")] == [
        data[k] for k in ("raised", "resolved", "on_time", "open", "overdue")]
    assert summary["Service quality: resolved on time"] == pytest.approx(0.8)
    assert summary["Customer satisfaction: rating of 5"] == 4.0
    assert [tuple(p.values()) for p in _sheet(wb, "Key points")] == _points(data)
    for name in {"Campuses", "Sections", "Technicians"} & set(sheets):
        assert [(r["Raised"], r["Resolved on time"], r["On time"]) for r in _sheet(wb, name)] == [
            (r["raised"], r["on_time"], pytest.approx(r["on_time_pct"] / 100)) for r in data[name.lower()]]


@pytest.mark.parametrize("role, tables_of", [("manager", ["Campus"]), ("nrb_hod", ["Section", "Technician"])])
def test_the_pdf_prints_the_same_figures(api, monkeypatch, request, busy, role, tables_of):
    user = request.getfixturevalue(role)
    data = _data(user)
    words, tables = _pdf(api, user, monkeypatch, days=30)

    assert data["headline"] in words and "resolved in agreed time" in words
    assert [tuple(row) for row in _table(tables, "Where", "What", "Why")] == _points(data)
    for heading in tables_of:
        (row,) = _table(tables, heading)
        assert "8 of 10" in row
