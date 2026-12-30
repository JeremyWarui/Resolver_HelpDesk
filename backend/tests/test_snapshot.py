"""The maintenance snapshot: its verdicts, its tables and its key points, and that Excel and PDF both say them."""

from datetime import timedelta

import pytest
from django.urls import reverse
from django.utils import timezone

from apps.accounts.identity import display_name
from apps.analytics import metrics, quality, sections, snapshot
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


def test_the_totals_are_of_the_requests_raised_in_the_period(manager, requester, nrb, electrical, priorities):
    _settled(requester, nrb, electrical)
    _settled(requester, nrb, electrical, late=True)
    _overdue(requester, nrb, electrical)
    factories.make_ticket(requester, nrb, electrical)
    factories.age_ticket(_overdue(requester, nrb, electrical), days=60)  # raised before the period

    data = _data(manager)

    assert [data[k] for k in ("raised", "resolved", "on_time", "open", "overdue")] == [4, 2, 1, 2, 1]
    assert data["headline"].endswith("1 job is overdue.")


@pytest.mark.parametrize("late, verdict", [(5, "On track"), (6, "Watch"), (7, "Watch"), (8, "Act now")])
def test_service_is_judged_on_the_share_resolved_on_time(manager, requester, nrb, electrical, priorities, late, verdict):
    for n in range(20):  # 75, 70, 65 and 60 per cent on time
        _settled(requester, nrb, electrical, late=n < late)

    assert _data(manager)["service"] == {"pct": 100 - 5 * late, "verdict": verdict, "note": ""}


@pytest.mark.parametrize("stars, average, verdict", [
    ((4, 4, 4, 4, 3), 3.8, "On track"), ((4, 4, 4, 3, 3), 3.6, "Watch"), ((4, 4, 3, 3, 3), 3.4, "Act now"),
])
def test_satisfaction_is_judged_on_the_average_rating(
    manager, requester, nrb, electrical, priorities, stars, average, verdict
):
    for given in stars:
        _settled(requester, nrb, electrical, stars=given)

    reading = _data(manager)["satisfaction"]

    assert (reading["average"], reading["verdict"]) == (average, verdict)
    assert reading["note"] == "5 ratings; 100% of resolved jobs rated."


@pytest.mark.parametrize("facilities, verdict", [(4, "Watch"), (3, "Act now")])
def test_facilities_are_judged_on_how_many_had_a_fault_come_back(
    manager, requester, nrb, electrical, priorities, facilities, verdict
):
    for days_ago in (10, 3):
        factories.make_job_at(requester, nrb, electrical, days_ago=days_ago)  # at the Administration Block
    for n in range(facilities - 1):
        factories.make_facility(nrb, f"Block {n}")

    assert _data(manager)["facilities"] == {
        "total": facilities, "came_back": 1, "verdict": verdict, "note": "A fault came back at 1 facility: Nairobi 1.",
    }


def test_too_little_work_is_not_judged(manager, requester, nrb, electrical, priorities):
    for _ in range(quality.JUDGED_FROM - 1):
        _settled(requester, nrb, electrical, late=True)
    for ticket in Ticket.objects.all()[: sections.ENOUGH - 1]:
        factories.rate_ticket(ticket, 1)

    data = _data(manager)

    assert data["service"]["verdict"] == data["satisfaction"]["verdict"] == "Too few to judge"
    assert data["service"]["pct"] is None and data["satisfaction"]["average"] is None


def test_a_period_with_no_requests_judges_nothing(manager, nrb):
    data = _data(manager)

    assert data["headline"] == "No requests were raised in the period."
    assert {data[k]["verdict"] for k in ("facilities", "service", "satisfaction")} == {"Too few to judge"}
    assert data["points"] == []


def test_a_verdict_says_what_the_figure_was_in_the_period_before(manager, requester, nrb, electrical, priorities):
    for n in range(10):
        _settled(requester, nrb, electrical, stars=5)
        _settled(requester, nrb, electrical, stars=3, late=n < 4, days_ago=45)

    data = _data(manager)

    assert data["service"]["note"].startswith("It was 60% in ")
    assert "It was 3.0 in " in data["satisfaction"]["note"]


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


@pytest.mark.parametrize("role", ["nrb_hos", "nrb_hod"])
def test_one_campus_has_a_row_per_section_and_per_technician(
    request, requester, msa_requester, nrb, msa, electrical, plumbing, priorities, nrb_electrician, role
):
    idle = factories.make_technician("idle_one", nrb, [plumbing])
    left = factories.make_technician("left_one", nrb, [plumbing])
    type(left).objects.filter(pk=left.pk).update(is_active=False)
    _settled(requester, nrb, electrical, assigned_to=nrb_electrician, stars=4)
    _overdue(requester, nrb, electrical, assigned_to=nrb_electrician)
    factories.make_ticket(msa_requester, msa, electrical)

    data = _data(request.getfixturevalue(role))

    assert data["raised"] == 2 and "campuses" not in data
    assert [(r["label"], r["raised"], r["open"], r["on_time"], r["rating"]) for r in data["sections"]] == [
        ("Electrical", 2, 1, 1, 4.0)]
    rows = {r["label"]: r for r in data["technicians"]}
    assert set(rows) == {display_name(nrb_electrician), display_name(idle)}
    mine = rows[display_name(nrb_electrician)]
    assert (mine["trades"], mine["raised"], mine["open"], mine["overdue"], mine["rating"]) == ("Electrical", 2, 1, 1, 4.0)
    assert rows[display_name(idle)]["raised"] == 0


def test_the_manager_reads_one_campus_by_section_without_technicians(
    manager, requester, msa_requester, nrb, msa, electrical, priorities, nrb_electrician
):
    _overdue(requester, nrb, electrical, assigned_to=nrb_electrician)
    factories.make_ticket(msa_requester, msa, electrical)

    data = _data(manager, campus=nrb)

    assert (data["scope"], data["raised"]) == ("Nairobi campus", 1)
    assert [r["label"] for r in data["sections"]] == ["Electrical"]
    assert "technicians" not in data and display_name(nrb_electrician) not in str(data)


# ─── The key points ─────────────────────────────────────────────────────────


def test_a_fault_that_came_back_is_named_with_its_facility(
    manager, nrb_hos, requester, nrb, electrical, priorities, nrb_electrician
):
    for days_ago in (12, 3):
        factories.make_job_at(requester, nrb, electrical, days_ago=days_ago, place="Pump house",
                              facility=factories.make_facility(nrb, "Water Pump"))

    assert _points(_data(manager)) == [
        ("Water Pump, Nairobi", "Faulty socket", "Came back: 2 times in 9 days (Pump house)")]
    assert _points(_data(nrb_hos))[0][0] == "Water Pump"


def test_more_faults_than_fit_are_counted(manager, requester, nrb, electrical, priorities, nrb_electrician):
    for n in range(snapshot.FAULT_ROWS + 2):
        for days_ago in (12, 3):
            factories.make_job_at(requester, nrb, electrical, days_ago=days_ago, place=f"Room {n}")

    points = _points(_data(manager))

    assert len(points) == snapshot.FAULT_ROWS + 1
    assert points[-1] == ("Also", "2 more faults that came back", "Not listed here")


def test_one_campus_reads_its_overdue_held_and_unassigned_jobs(
    nrb_hod, manager, requester, nrb, electrical, priorities, nrb_electrician
):
    _overdue(requester, nrb, electrical, assigned_to=nrb_electrician, current_level="hod")
    factories.make_ticket(requester, nrb, electrical, status="pending", assigned_to=nrb_electrician,
                          pending_reason="material_not_in_store")
    factories.make_ticket(requester, nrb, electrical)

    assert _points(_data(nrb_hod)) == [
        ("Administration Block", "Faulty socket",
         f"Overdue, escalated to the HOD. Electrical, {display_name(nrb_electrician)}"),
        ("On hold", "1 job is on hold", "Material not in store: 1"),
        ("Not assigned", "1 job waiting for a technician", "Electrical: 1"),
    ]
    # The whole school reads patterns, never single jobs.
    assert _points(_data(manager)) == []


def test_a_section_nobody_covers_and_a_slow_one_are_named(
    manager, requester, nrb, electrical, plumbing, priorities, nrb_electrician
):
    factories.make_ticket(requester, nrb, plumbing)
    for n in range(10):
        _settled(requester, nrb, electrical, late=n < 5)

    assert _points(_data(manager)) == [
        ("Nairobi", "No plumbing technician", "1 open job and nobody to send"),
        ("Nairobi", "Electrical is under the 75% target", "5 of 10 resolved on time"),
    ]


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


def test_a_full_campus_quarter_prints_on_one_page(api, monkeypatch, nrb_hod, requester, nrb, electrical, busy):
    from reportlab import rl_config

    for name in ("two", "three", "four", "five", "six"):
        factories.make_technician(f"tech_{name}", nrb, [electrical])
    monkeypatch.setattr(rl_config, "pageCompression", 0)
    api.force_authenticate(nrb_hod)

    assert b"(Page 1 of 1) Tj" in api.get(reverse("analytics:export-pdf"), {"days": 90}).content
