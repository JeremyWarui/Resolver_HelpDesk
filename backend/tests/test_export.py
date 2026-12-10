"""The Excel and PDF reports: who may download them, and that they say what
`/analytics/` says for the same role and period."""

import io
import re
from datetime import timedelta

import pytest
from django.urls import reverse
from django.utils import timezone
from openpyxl import load_workbook

from apps.accounts.identity import display_name
from apps.tickets.lifecycle import assign_ticket, rate_ticket, transition_status
from tests import factories

pytestmark = pytest.mark.django_db

XLSX = "analytics:export-xlsx"
PDF = "analytics:export-pdf"


@pytest.fixture
def worked(
    nrb_electrical_ticket, msa_electrical_ticket, nrb_plumbing_ticket,
    nrb_electrician, msa_electrician, nrb_hos, msa_hos, requester,
):
    """One closed and rated NRB job, one MSA job on hold, one open NRB job."""
    assign_ticket(nrb_electrical_ticket, nrb_electrician, nrb_hos)
    for status in ("in_progress", "resolved"):
        transition_status(nrb_electrical_ticket, status, nrb_electrician)
    rate_ticket(nrb_electrical_ticket, requester, 4, "Good")
    assign_ticket(msa_electrical_ticket, msa_electrician, msa_hos)
    transition_status(msa_electrical_ticket, "in_progress", msa_electrician)
    transition_status(msa_electrical_ticket, "pending", msa_electrician, pending_reason="material_not_in_store")
    return nrb_electrical_ticket, msa_electrical_ticket, nrb_plumbing_ticket


def _workbook(api, user, **params):
    api.force_authenticate(user)
    response = api.get(reverse(XLSX), params)
    assert response.status_code == 200, response.content[:200]
    assert response["Content-Type"].startswith(
        "application/vnd.openxmlformats-officedocument.spreadsheetml"
    )
    assert response["Content-Disposition"].startswith('attachment; filename="helpdesk-report-')
    return load_workbook(io.BytesIO(response.content))


def _summary(wb):
    """The first sheet's label and value pairs: what the report covers, then its figures."""
    return {row[0]: row[1] for row in wb.worksheets[0].iter_rows(values_only=True) if row and row[0]}


def _sheet(wb, name):
    rows = list(wb[name].iter_rows(values_only=True))
    return [dict(zip(rows[0], row)) for row in rows[1:]]


# ─── Who may download what ──────────────────────────────────────────────────


@pytest.mark.parametrize("role", ["manager", "nrb_hod", "nrb_hos", "nrb_electrician"])
def test_the_manager_hod_hos_and_technician_download_the_pdf(api, request, worked, role):
    api.force_authenticate(request.getfixturevalue(role))
    response = api.get(reverse(PDF))
    assert response.status_code == 200
    assert response["Content-Type"] == "application/pdf"
    assert response.content.startswith(b"%PDF")
    assert response["Content-Disposition"].endswith('.pdf"')


def test_a_requester_downloads_neither_file(api, requester, worked):
    api.force_authenticate(requester)
    assert api.get(reverse(XLSX)).status_code == 403
    assert api.get(reverse(PDF)).status_code == 403


def test_the_downloads_need_a_login(api):
    assert api.get(reverse(XLSX)).status_code == 401
    assert api.get(reverse(PDF)).status_code == 401


# ─── What each workbook holds ───────────────────────────────────────────────


SECTION_SHEETS = [
    "1 Summary", "2 Status", "2 Priority", "3 Movement", "3 Live now", "3 On hold", "3 Waiting longest",
    "4 Settled by trade", "4 Service delivered", "4 Tickets raised", "4 Facility Health", "5 Indicators",
]
EVERY_CAMPUS_SHEETS = SECTION_SHEETS + [
    "6 Campuses", "6 Trades", "6 Trades by campus", "7 Attention", "8 Watchlist", "Tickets",
]
ONE_CAMPUS_SHEETS = SECTION_SHEETS + ["6 Technicians", "6 Trades", "7 Attention", "8 Watchlist", "Tickets"]
TECHNICIAN_SHEETS = ["1 Overview", "2 Areas of work", "3 Jobs", "4 By issue", "5 On hold", "Tickets"]


@pytest.mark.parametrize(
    "role, sheets, campuses, covers",
    [
        ("manager", EVERY_CAMPUS_SHEETS, {"Nairobi", "Mombasa"}, "Every campus"),
        ("admin_user", EVERY_CAMPUS_SHEETS, {"Nairobi", "Mombasa"}, "Every campus"),
        ("nrb_hos", ONE_CAMPUS_SHEETS, {"Nairobi"}, "Nairobi campus"),
    ],
)
def test_a_workbook_is_its_reports_page_over_the_roles_campuses(
    api, request, worked, role, sheets, campuses, covers
):
    wb = _workbook(api, request.getfixturevalue(role))
    assert wb.sheetnames == sheets
    assert {t["Campus"] for t in _sheet(wb, "Tickets")} == campuses
    assert _summary(wb)["Covers"] == covers


def test_a_technician_workbook_is_their_own_jobs_without_colleagues(
    api, nrb, electrical, nrb_electrician, requester, worked
):
    colleague = factories.make_technician("elec_two", nrb, [electrical])
    factories.make_ticket(requester, nrb, electrical, assigned_to=colleague)

    wb = _workbook(api, nrb_electrician)
    assert wb.sheetnames == TECHNICIAN_SHEETS
    assert _sheet(wb, "2 Areas of work") == [{"Trade": "Electrical", "Campus": "Nairobi"}]
    assert {t["Assigned to"] for t in _sheet(wb, "Tickets")} == {display_name(nrb_electrician)}


def _pct(value):
    """A percentage as the workbook stores it: a fraction."""
    return None if value is None else pytest.approx(value / 100)


def test_the_workbook_says_what_the_reports_page_says(api, nrb_electrician, worked):
    """A technician's workbook and their reports page: same period, same numbers."""
    api.force_authenticate(nrb_electrician)
    page = api.get(reverse("analytics:analytics"), {"days": 30, "group_by": "service_item"}).json()
    totals = page["totals"]
    wb = _workbook(api, nrb_electrician, days=30)
    summary = _summary(wb)

    assert summary["Jobs assigned to me"] == totals["total"]
    assert summary["Active now"] == totals["open_backlog"]
    assert summary["Overdue now"] == totals["overdue"]
    assert summary["Resolved on time"] == _pct(totals["resolution_sla_pct"])
    assert summary["Average rating (of 5)"] == totals["rating_avg"]
    assert summary["Jobs finished"] == totals["settled"]
    assert summary["Time to resolve"] == _duration_text(totals["resolution_seconds_avg"])
    # Assigning work is the HOS's, so no figure about it is theirs.
    for supervisors_only in ("Open (not yet assigned)", "Time to respond", "Responded on time"):
        assert supervisors_only not in summary

    rows = list(wb["4 By issue"].iter_rows(values_only=True))
    sheet = {r[0]: dict(zip(rows[0], r)) for r in rows[1:]}
    assert set(sheet) == {row["label"] for row in page["breakdown"]}
    for row in page["breakdown"]:
        assert sheet[row["label"]]["Raised"] == row["total"]
        assert sheet[row["label"]]["Open"] == row["open"]
        assert sheet[row["label"]]["Resolved on time"] == _pct(row["resolution_sla_pct"])


def test_the_tickets_sheet_carries_the_rating_and_sla_outcome(api, manager, worked):
    nrb_job, _, _ = worked
    rows = {t["Ticket"]: t for t in _sheet(_workbook(api, manager), "Tickets")}

    row = rows[nrb_job.ticket_no]
    assert (row["Status"], row["Rating"], row["Rating comment"]) == ("Closed", 4, "Good")
    assert row["SLA"] == "Met"


def test_the_period_narrows_the_workbook(api, manager, worked):
    old = factories.age_ticket(worked[2], days=60)
    numbers = {t["Ticket"] for t in _sheet(_workbook(api, manager, days=30), "Tickets")}
    assert old.ticket_no not in numbers
    numbers = {t["Ticket"] for t in _sheet(_workbook(api, manager, days=90), "Tickets")}
    assert old.ticket_no in numbers


def test_an_empty_period_still_builds_both_formats(api, manager, nrb_hos):
    wb = _workbook(api, manager)
    assert _sheet(wb, "Tickets") == []
    api.force_authenticate(nrb_hos)
    assert api.get(reverse(PDF)).content.startswith(b"%PDF")


# ─── Text people typed ──────────────────────────────────────────────────────


@pytest.mark.parametrize(
    "typed", ['=HYPERLINK("http://evil","Click")', "+1+1", "-2", "@SUM(A1)"]
)
def test_a_formula_typed_by_a_requester_stays_text(api, manager, worked, typed):
    nrb_job, _, _ = worked
    type(nrb_job).objects.filter(pk=nrb_job.pk).update(
        location_detail=typed, rating_comment=typed
    )
    api.force_authenticate(manager)
    response = api.get(reverse(XLSX))
    ws = load_workbook(io.BytesIO(response.content))["Tickets"]

    headings = [c.value for c in ws[1]]
    row = next(r for r in ws.iter_rows(min_row=2) if r[0].value == nrb_job.ticket_no)
    for column in ("Where", "Rating comment"):
        cell = row[headings.index(column)]
        assert cell.data_type == "s", column
        assert cell.value == "'" + typed


def test_control_characters_do_not_break_the_download(api, manager, worked):
    nrb_job, _, _ = worked
    type(nrb_job).objects.filter(pk=nrb_job.pk).update(
        location_detail="Room\x0b 4\x1b", rating_comment="ok\x07 thanks"
    )
    rows = {t["Ticket"]: t for t in _sheet(_workbook(api, manager), "Tickets")}
    assert rows[nrb_job.ticket_no]["Where"] == "Room 4"
    assert rows[nrb_job.ticket_no]["Rating comment"] == "ok thanks"


def test_a_campus_name_with_markup_or_accents_still_builds_the_pdf(api, nrb, nrb_hos):
    nrb.name = "Ńairobi <Main> & Annex"
    nrb.save(update_fields=["name"])
    api.force_authenticate(nrb_hos)
    response = api.get(reverse(PDF))

    assert response.status_code == 200
    assert response.content.startswith(b"%PDF")
    disposition = response["Content-Disposition"]
    assert disposition.startswith('attachment; filename="helpdesk-report-')
    assert disposition.isascii()


def test_an_hos_without_a_campus_is_labelled_plainly(nrb_hos):
    from apps.accounts.models import RoleAssignment
    from apps.analytics.export import scope_label

    RoleAssignment.objects.filter(user=nrb_hos).update(campus=None)
    assert scope_label(nrb_hos, "hos") == "Your campus"


def test_a_huge_period_is_clamped_not_a_server_error(api, manager, worked):
    _workbook(api, manager, days=999999)
    api.force_authenticate(manager)
    assert api.get(reverse("analytics:analytics"), {"days": 999999}).status_code == 200


# ─── The SLA outcome on the Tickets sheet ───────────────────────────────────


def test_the_sla_column_uses_the_one_definition_of_late(api, manager, worked):
    """A settled ticket with no target is unmeasured, as in every percentage."""
    nrb_job, _, _ = worked
    type(nrb_job).objects.filter(pk=nrb_job.pk).update(resolution_due_at=None)
    rows = {t["Ticket"]: t for t in _sheet(_workbook(api, manager), "Tickets")}
    assert rows[nrb_job.ticket_no]["SLA"] is None


def test_sla_outcome_matches_the_query_definitions(nrb_electrical_ticket):
    from apps.tickets.sla import sla_outcome

    t = nrb_electrical_ticket
    now = timezone.now()
    t.status, t.resolution_due_at, t.resolved_at = "closed", now, now - timedelta(hours=1)
    assert sla_outcome(t) == "met"
    t.resolved_at = now + timedelta(hours=1)
    assert sla_outcome(t) == "missed"
    t.resolved_at = None
    assert sla_outcome(t) == "missed"
    t.resolution_due_at = None
    assert sla_outcome(t) is None
    t.status, t.resolution_due_at = "in_progress", now - timedelta(hours=1)
    assert sla_outcome(t, now) == "overdue"
    t.status = "pending"
    assert sla_outcome(t, now) is None


def test_trend_days_are_kenyan_days(api, manager, nrb, electrical, requester, priorities):
    """01:00 in Nairobi is still the previous day in UTC; it counts as today."""
    from datetime import datetime
    from zoneinfo import ZoneInfo

    from apps.tickets.models import Ticket

    ticket = factories.make_ticket(requester, nrb, electrical)
    nairobi_1am = datetime(2026, 10, 10, 1, 0, tzinfo=ZoneInfo("Africa/Nairobi"))
    Ticket.objects.filter(pk=ticket.pk).update(created_at=nairobi_1am)

    api.force_authenticate(manager)
    trend = api.get(
        reverse("analytics:analytics"),
        {"date_from": "2026-10-08T00:00:00+03:00", "date_to": "2026-10-12T00:00:00+03:00"},
    ).json()["trend"]
    assert [p["bucket"][:10] for p in trend] == ["2026-10-10"]


# ─── Other figures on /analytics/ ───────────────────────────────────────────


def test_analytics_reports_completion_and_escalation_split(
    api, manager, worked
):
    nrb_job, msa_job, open_job = worked
    msa_job.current_level = "hod"
    msa_job.save(update_fields=["current_level"])
    open_job.current_level = "hos"
    open_job.save(update_fields=["current_level"])

    api.force_authenticate(manager)
    totals = api.get(reverse("analytics:analytics")).json()["totals"]

    assert totals["completion_pct"] == pytest.approx(100 / 3, abs=0.1)
    assert (totals["escalated_hos"], totals["escalated_hod"]) == (1, 1)


@pytest.mark.parametrize("narrowed", [False, True], ids=["every-campus", "one-campus"])
def test_the_manager_workbook_says_what_their_reports_page_says(api, manager, worked, nrb, narrowed):
    query = {"days": 30, **({"campus": nrb.pk} if narrowed else {})}
    api.force_authenticate(manager)
    page = api.get(reverse("analytics:overview"), query).json()

    _assert_workbook_matches(_workbook(api, manager, **query), page)


def _busy_campus(requester, nrb, electrical, nrb_electrician):
    """Live work for the Nairobi electrician, one job of it overdue, and an idle colleague."""
    factories.make_ticket(requester, nrb, electrical, status="in_progress", assigned_to=nrb_electrician)
    late = factories.make_ticket(requester, nrb, electrical, status="in_progress", assigned_to=nrb_electrician)
    type(late).objects.filter(pk=late.pk).update(resolution_due_at=timezone.now() - timedelta(hours=1))
    return factories.make_technician("idle_one", nrb, [electrical])


@pytest.mark.parametrize("role", ["nrb_hos", "nrb_hod"])
def test_a_supervisors_workbook_says_what_their_reports_page_says(
    api, request, worked, requester, nrb, electrical, nrb_electrician, role
):
    idle = _busy_campus(requester, nrb, electrical, nrb_electrician)
    user = request.getfixturevalue(role)
    api.force_authenticate(user)
    page = api.get(reverse("analytics:overview"), {"days": 30}).json()
    wb = _workbook(api, user, days=30)

    _assert_workbook_matches(wb, page)
    people = {r["Technician"]: r for r in _sheet(wb, "6 Technicians")}
    mine = next(t for t in page["technicians"] if t["key"] == nrb_electrician.pk)
    assert people[mine["label"]]["Open now"] == 2  # two live, one of them overdue
    assert idle.pk in {t["key"] for t in page["technicians"]}
    assert len(people) == len(page["technicians"]) == 2


@pytest.mark.parametrize("role", ["nrb_hos", "nrb_hod"])
def test_a_supervisors_pdf_prints_the_pages_technician_figures(
    api, monkeypatch, request, worked, requester, nrb, electrical, nrb_electrician, role
):
    _busy_campus(requester, nrb, electrical, nrb_electrician)
    user = request.getfixturevalue(role)
    api.force_authenticate(user)
    page = api.get(reverse("analytics:overview"), {"days": 30}).json()
    _, tables = _pdf(api, user, monkeypatch, days=30)

    rows = _table(tables, "Technician")
    assert len(page["technicians"]) == len(rows) == 2
    for row, t in zip(rows, page["technicians"]):
        assert row == [
            t["label"], str(t["total"]), str(t["open_now"]), _cell_text(t["resolution_sla_pct"]),
            _duration_text(t["resolution_seconds_avg"]), _rating_text(t["rating_avg"]),
        ]


def _duration_text(seconds):
    from apps.analytics.export import duration

    return duration(seconds)


def _rating_text(value):
    return "—" if value is None else f"{value:.2f}".rstrip("0").rstrip(".")


def _seconds(value):
    return None if value is None else _duration_text(value)


def _assert_workbook_matches(wb, page):
    """Every figure on every sheet, against the page's own envelope."""
    current, before = page["current"], page["previous"]
    headline = {r["Figure"]: r for r in _sheet_from(wb, "1 Summary", "Figure") if r["Figure"]}
    assert headline["Raised"]["Value"] == current["total"]
    assert headline["Raised"]["Period before"] == before["total"]
    assert headline["Resolved"]["Value"] == current["settled"]
    assert headline["Resolved"]["Period before"] == before["settled"]
    assert headline["On hold now"]["Value"] == sum(b["total"] for b in page["bottlenecks"])
    assert headline["Resolved on time"]["Value"] == _pct(current["resolution_sla_pct"])
    assert headline["Resolved on time"]["Period before"] == _pct(before["resolution_sla_pct"])
    assert headline["Time to resolve"]["Value"] == _seconds(current["resolution_seconds_avg"])
    assert headline["Time to resolve"]["Period before"] == _seconds(before["resolution_seconds_avg"])
    assert "Open right now" not in headline
    assert headline["Rating"]["Value"] == current["rating_avg"]
    assert [(r["Reason"], r["On hold now"], r["By trade"]) for r in _sheet(wb, "3 On hold")] == [
        (b["label"], b["total"], " · ".join(f"{t['label']} {t['total']}" for t in b["trades"]) or None)
        for b in page["bottlenecks"]
    ]

    if "technicians" in page:
        assert _sheet(wb, "6 Technicians") == [
            {"Technician": t["label"], "Jobs": t["total"], "Open now": t["open_now"],
             "Resolved on time": _pct(t["resolution_sla_pct"]), "Time to resolve": _seconds(t["resolution_seconds_avg"]),
             "Rating": t["rating_avg"]}
            for t in page["technicians"]
        ]
        assert "6 Campuses" not in wb.sheetnames and "6 Trades by campus" not in wb.sheetnames
        page = {**page, "campuses": [], "trade_by_campus": None}
    else:
        assert "6 Technicians" not in wb.sheetnames

    campuses = {r["Campus"]: r for r in _sheet(wb, "6 Campuses")} if page["campuses"] else {}
    assert set(campuses) == {c["label"] for c in page["campuses"]}
    for c in page["campuses"]:
        assert campuses[c["label"]] == {
            "Campus": c["label"], "Raised": c["total"], "Open now": c["open_now"], "Overdue": c["overdue"],
            "With HOD": c["at_hod"], "Resolved on time": _pct(c["resolution_sla_pct"]),
            "Time to resolve": _seconds(c["resolution_seconds_avg"]), "Rating": c["rating_avg"],
            "Technicians": c["technicians"], "Jobs per technician": c["jobs_each"],
        }

    assert _sheet(wb, "6 Trades") == [
        {"Trade": t["label"], "Raised": t["total"], "Settled": t["settled"],
         "Resolved on time": _pct(t["resolution_sla_pct"]), "Rating": t["rating_avg"]}
        for t in page["trades"]
    ]

    grid = page["trade_by_campus"]
    if grid:
        rows = {r["Campus"]: r for r in _sheet(wb, "6 Trades by campus")}
        for row in grid["rows"]:
            assert rows[row["campus"]] == {
                "Campus": row["campus"], **{t: row["counts"].get(t, 0) for t in grid["trades"]}, "All": row["total"]}
        assert rows["All"] == {
            "Campus": "All", **{t: grid["totals"].get(t, 0) for t in grid["trades"]}, "All": grid["total"]}

    assert [(r["Raised"], r["Settled"]) for r in _sheet(wb, "4 Tickets raised")] == [
        (p["total"], p["settled"]) for p in page["trend"]]
    assert [(r["Building"], r["Faults"], r["Open now"]) for r in _sheet(wb, "4 Facility Health")] == [
        (f["label"], f["total"], f["open_now"]) for f in page["facilities"]]


def _sheet_from(wb, name, heading):
    """A sheet's rows under the header row that starts with `heading`."""
    rows = list(wb[name].iter_rows(values_only=True))
    start = next(i for i, r in enumerate(rows) if r and r[0] == heading)
    out = []
    for r in rows[start + 1:]:
        if not r or r[0] is None:
            break
        out.append(dict(zip(rows[start], r)))
    return out


def test_the_managers_pdf_prints_the_pages_campus_figures(api, monkeypatch, manager, worked):
    api.force_authenticate(manager)
    page = api.get(reverse("analytics:overview"), {"days": 30}).json()
    _, tables = _pdf(api, manager, monkeypatch, days=30)

    rows = _table(tables, "Campus", "Raised")
    assert [r[0] for r in rows] == [c["label"] for c in page["campuses"]]
    for row, c in zip(rows, page["campuses"]):
        assert row[1:5] == [str(c["total"]), str(c["open_now"]), str(c["overdue"]), str(c["at_hod"])]
        assert row[8] == str(c["technicians"]) and row[5] == _cell_text(c["resolution_sla_pct"])


def _cell_text(pct):
    return "—" if pct is None else f"{pct:g}%"


def test_the_pdf_writes_durations_and_percentages_as_the_page_does():
    from apps.analytics.export import _cell

    # duration and formatPct in src/utils.
    assert (_cell(8100, "duration"), _cell(101_760, "duration"), _cell(900, "duration"), _cell(7200, "duration")) == (
        "2h 15m", "1d 4h", "15m", "2h",
    )
    assert (_cell(100.0, "pct"), _cell(72.3, "pct")) == ("100%", "72.3%")


def test_the_manager_workbook_lists_facility_health_and_attention(
    api, manager, requester, nrb, electrical, priorities
):
    block = factories.make_facility(nrb, "Wamalwa")
    socket = factories.make_service_item(electrical)
    for days_ago in range(3):
        factories.make_job_at(requester, nrb, electrical, days_ago=days_ago + 1, item=socket, facility=block)

    wb = _workbook(api, manager, days=30)

    (row,) = _sheet(wb, "4 Facility Health")
    assert (row["Building"], row["Campus"], row["Faults"], row["By trade"]) == ("Wamalwa", "Nairobi", 3, "Electrical 3")
    assert row["Keeps coming back"] == "Faulty socket 3 times in 2 days"
    assert row["Suggests"] == "Electrical survey"
    attention = [r for r in _sheet(wb, "7 Attention") if r["About"] == "Facility"]
    assert attention and "Wamalwa" in attention[0]["Point"]


def test_a_campus_narrows_the_managers_downloads(api, manager, worked, nrb):
    wb = _workbook(api, manager, campus=nrb.pk)

    assert _summary(wb)["Covers"] == "Nairobi campus"
    assert {t["Campus"] for t in _sheet(wb, "Tickets")} == {"Nairobi"}
    assert [r["Campus"] for r in _sheet(wb, "6 Campuses")] == ["Nairobi"]
    api.force_authenticate(manager)
    response = api.get(reverse(PDF), {"campus": nrb.pk})
    assert response.status_code == 200
    assert "nairobi-campus" in response["Content-Disposition"]


@pytest.mark.parametrize("bad", ["999999", "abc"])
def test_a_campus_that_is_not_one_is_refused_for_the_downloads(api, manager, worked, bad):
    api.force_authenticate(manager)
    assert api.get(reverse(XLSX), {"campus": bad}).status_code == 400


@pytest.mark.parametrize("role", ["nrb_hos", "nrb_hod", "nrb_electrician"])
def test_only_an_every_campus_report_takes_a_campus(api, request, worked, msa, role):
    api.force_authenticate(request.getfixturevalue(role))
    assert api.get(reverse(XLSX), {"campus": msa.pk}).status_code == 400


QUARTERLY_SECTIONS = [
    "1. EXECUTIVE SUMMARY", "2. WORK STATUS", "3. BACKLOG AND HOLDS", "4. WORK DONE",
    "5. INDICATOR PERFORMANCE (SERVICE TARGETS)", None, "7. ATTENTION, CHALLENGES AND RECOMMENDATIONS",
    "8. OVERDUE AND ESCALATION WATCHLIST", "9. APPROVAL",
]
EVERY_CAMPUS_PDF = [t or "6. CAMPUSES AND TRADES" for t in QUARTERLY_SECTIONS]
ONE_CAMPUS_PDF = [t or "6. TECHNICIANS AND TRADES" for t in QUARTERLY_SECTIONS]
CAMPUS_TABLE_COLUMNS = {"Raised", "Resolved on time", "With HOD", "Jobs per technician"}


@pytest.mark.parametrize(
    "role, sections, words_present, absent",
    [
        ("manager", EVERY_CAMPUS_PDF, CAMPUS_TABLE_COLUMNS | {"Campuses", "Trades by campus"},
         ("6. TECHNICIANS AND TRADES", "Trade performance")),
        ("admin_user", EVERY_CAMPUS_PDF, CAMPUS_TABLE_COLUMNS | {"Campuses", "Trades by campus"},
         ("6. TECHNICIANS AND TRADES", "Trade performance")),
        ("nrb_hos", ONE_CAMPUS_PDF, {"Technicians", "Trades"}, ("Campuses", "Trades by campus", "Trade performance")),
        ("nrb_hod", ONE_CAMPUS_PDF, {"Technicians", "Trades"}, ("Campuses", "Trades by campus", "Trade performance")),
    ],
)
def test_a_pdf_follows_its_reports_page(api, monkeypatch, request, worked, role, sections, words_present, absent):
    words, _ = _pdf(api, request.getfixturevalue(role), monkeypatch)

    positions = [words.index(title) for title in sections]
    assert positions == sorted(positions)
    assert words_present <= set(words)
    for title in absent:
        assert title not in words


def _pdf(api, user, monkeypatch, route=None, **params):
    """Every paragraph the PDF is built from, and every table as rows of cell text.

    A cell that is a paragraph reads as its text; a drawn cell (a pill, a bar) as None.
    """
    from html import unescape

    from reportlab import platypus

    words, tables = [], []

    def text(cell):
        if isinstance(cell, str):
            return cell
        if isinstance(cell, platypus.Paragraph):
            return unescape(cell.text)
        return None

    class Paragraph(platypus.Paragraph):
        def __init__(self, markup, *args, **kwargs):
            words.append(unescape(markup))
            super().__init__(markup, *args, **kwargs)

    class Table(platypus.Table):
        def __init__(self, rows, *args, **kwargs):
            tables.append([[text(cell) for cell in row] for row in rows])
            super().__init__(rows, *args, **kwargs)

    monkeypatch.setattr(platypus, "Paragraph", Paragraph)
    monkeypatch.setattr(platypus, "Table", Table)
    api.force_authenticate(user)
    response = api.get(reverse(route or PDF), params)
    assert response.status_code == 200 and response.content.startswith(b"%PDF")
    return words, tables


def _table(tables, *headings):
    """The body rows of the one table whose heading row starts with `headings`."""
    (found,) = [t for t in tables if t and tuple(t[0][: len(headings)]) == headings]
    return found[1:]


def test_a_one_trade_technicians_pdf_has_no_trade_sections(
    api, monkeypatch, nrb_electrician, nrb_hos, nrb_electrical_ticket
):
    assign_ticket(nrb_electrical_ticket, nrb_electrician, nrb_hos)
    words, tables = _pdf(api, nrb_electrician, monkeypatch)

    assert [w for w in words if w[:2] in {f"{n}." for n in range(1, 8)} and w.isupper()] == [
        "1. OVERVIEW", "2. AREAS OF WORK", "3. JOBS IN THE PERIOD", "4. ACHIEVEMENTS AND OUTCOMES",
        "5. CHALLENGES ENCOUNTERED", "6. RECOMMENDATIONS AND WAY FORWARD", "7. VERIFICATION",
    ]
    assert "1. Electrical at Nairobi campus." in words
    (job,) = _table(tables, "Raised", "Ticket")
    assert job[1:3] == [nrb_electrical_ticket.ticket_no, nrb_electrical_ticket.service_item.name]
    assert {r[0] for r in _table(tables, "Issue", "Raised")} == {nrb_electrical_ticket.service_item.name}
    # Response time is how fast work is assigned, which is the HOS's figure.
    assert "Time to respond" not in words


def test_a_two_trade_technicians_pdf_has_a_row_per_issue_across_both(
    api, monkeypatch, nrb, electrical, plumbing, nrb_hos, nrb_electrical_ticket, nrb_plumbing_ticket
):
    both = factories.make_technician("elec_and_plumb", nrb, [electrical, plumbing])
    assign_ticket(nrb_electrical_ticket, both, nrb_hos)
    assign_ticket(nrb_plumbing_ticket, both, nrb_hos)
    words, tables = _pdf(api, both, monkeypatch)

    assert {r[0] for r in _table(tables, "Issue", "Raised")} == {
        nrb_electrical_ticket.service_item.name, nrb_plumbing_ticket.service_item.name,
    }
    assert "Avg resp." not in words


# ─── The quarterly report's sections ────────────────────────────────────────


def _current_quarter():
    from apps.analytics import metrics

    now = timezone.now()
    month = timezone.localtime(now, metrics.REPORT_TZ).month
    return metrics.fy_of(now), (month - metrics.FY_START_MONTH) % 12 // 3 + 1


def test_a_quarter_names_the_report_and_its_file(api, manager, worked):
    fy, quarter = _current_quarter()
    api.force_authenticate(manager)
    response = api.get(reverse(XLSX), {"fy": fy, "quarter": quarter})
    wb = load_workbook(io.BytesIO(response.content))

    assert f'-fy{fy}-{(fy + 1) % 100:02d}-q{quarter}.xlsx"' in response["Content-Disposition"]
    heading = [r[0] for r in wb["1 Summary"].iter_rows(max_row=4, values_only=True)]
    assert heading[:3] == ["KENYA SCHOOL OF GOVERNMENT", "Administration Department, Maintenance Section",
                           "QUARTERLY REPORT ON MAINTENANCE SERVICES"]
    assert heading[3].startswith(f"Financial Year {fy}/{(fy + 1) % 100:02d}, Quarter {quarter} (")


def test_a_running_quarter_says_its_figures_are_as_at_now(api, monkeypatch, manager, worked):
    fy, quarter = _current_quarter()
    words, _ = _pdf(api, manager, monkeypatch, fy=fy, quarter=quarter)
    assert any(w.endswith("The quarter is still running.") for w in words)

    words, _ = _pdf(api, manager, monkeypatch, fy=fy - 1)
    assert "ANNUAL REPORT ON MAINTENANCE SERVICES" in words
    assert not any("still running" in w for w in words)


def _summary_text(wb):
    """The paragraph under the Summary label on the first sheet."""
    rows = [r[0] for r in wb.worksheets[0].iter_rows(values_only=True)]
    return rows[rows.index("Summary") + 1]


def test_the_summary_is_written_from_the_figures(api, manager, worked):
    api.force_authenticate(manager)
    now = api.get(reverse("analytics:overview")).json()["current"]
    text = _summary_text(_workbook(api, manager))

    assert text == _summary_text(_workbook(api, manager))
    assert f"{now['total']} maintenance tickets were raised across every campus" in text
    assert f"Right now {now['open_backlog']} tickets are open: {now['overdue']} overdue" in text
    assert f"over {now['rating_count']} rating" in text
    assert "days before" not in text, "the comparison names the period it is made against"


def test_an_empty_period_says_nothing_was_raised(api, manager, nrb):
    wb = _workbook(api, manager)
    assert _summary_text(wb).startswith("No maintenance tickets were raised across every campus")


def test_status_and_priority_total_the_tickets_raised(api, manager, worked):
    wb = _workbook(api, manager)
    raised = len(_sheet(wb, "Tickets"))
    status = {r["Status"]: r["Tickets"] for r in _sheet(wb, "2 Status")}

    assert status["Total"] == raised == 3
    assert (status["Closed"], status["On hold"], status["Not yet assigned"]) == (1, 1, 1)
    assert {r["Priority"]: r["Tickets"] for r in _sheet(wb, "2 Priority")}["Total"] == raised


def test_movement_and_live_work_are_the_metrics_figures(api, manager, worked):
    from apps.analytics import metrics
    from apps.tickets.scope import reporting_ticket_qs

    wb = _workbook(api, manager)
    moved = metrics.movement(reporting_ticket_qs(manager, "manager"), metrics.resolve_window({}))
    rows = {r["In the period"]: r["Times"] for r in _sheet(wb, "3 Movement")}
    assert (rows["Handed to a technician"], rows["Marked resolved"], rows["Closed"]) == (
        moved["assigned"], moved["resolved"], moved["closed"]) == (2, 1, 1)
    live = {r["Right now"]: r["Tickets"] for r in _sheet(wb, "3 Live now")}
    assert (live["Waiting for a technician"], live["On hold"], live["Open now"]) == (1, 1, 2)


def test_waiting_longest_puts_the_oldest_clock_first_and_says_what_it_waits_on(api, manager, worked):
    _, held, waiting = worked
    factories.age_ticket(waiting, days=3)
    rows = _sheet(_workbook(api, manager), "3 Waiting longest")

    assert [r["Ticket"] for r in rows] == [waiting.ticket_no, held.ticket_no]
    assert rows[0]["Waiting on"] == "Assignment by the HOS" and rows[0]["Days"] == 3
    assert rows[1]["Waiting on"] == "On hold: Material not in store"


def test_the_watchlist_is_overdue_work_most_late_first(api, manager, requester, nrb, electrical, priorities,
                                                       nrb_electrician):
    def late(hours, **kwargs):
        t = factories.make_ticket(requester, nrb, electrical, **kwargs)
        type(t).objects.filter(pk=t.pk).update(resolution_due_at=timezone.now() - timedelta(hours=hours))
        return t

    slightly = late(2, status="in_progress", assigned_to=nrb_electrician)
    badly = late(50, current_level="hod")
    late(80, status="pending", pending_reason="material_not_in_store")  # a hold is never overdue
    rows = _sheet(_workbook(api, manager), "8 Watchlist")

    assert [r["Ticket"] for r in rows] == [badly.ticket_no, slightly.ticket_no]
    assert (rows[0]["Days late"], rows[0]["Level"], rows[0]["With"]) == (2, "HOD", "Not assigned")
    assert rows[1]["With"] == display_name(nrb_electrician)


def test_the_indicators_read_the_period_and_the_year_to_date(api, manager, worked):
    from apps.analytics import metrics
    from apps.tickets.scope import reporting_ticket_qs

    factories.age_ticket(worked[2], days=45)
    window = metrics.resolve_window({"days": 30})
    qs = reporting_ticket_qs(manager, "manager")
    period, year = metrics.totals(qs, window), metrics.totals(qs, metrics.fy_to_date(window))
    rows = {r["Code"]: r for r in _sheet(_workbook(api, manager, days=30), "5 Indicators")}

    assert rows["M1"]["Target"] == pytest.approx(metrics.SLA_TARGET_PCT / 100)
    assert rows["M1"]["Period"] == _pct(period["resolution_sla_pct"])
    assert rows["M1"]["Financial year to date"] == _pct(year["resolution_sla_pct"])
    assert rows["M2"]["Target"] == "Not set"
    assert (rows["M6"]["Period"], rows["M6"]["Financial year to date"]) == (period["escalated"], year["escalated"])
    assert rows["M4"]["Period"] == period["rating_avg"]


@pytest.mark.parametrize("role", ["admin_user", "manager", "nrb_hos", "nrb_hod", "nrb_electrician"])
def test_every_report_is_signed_off_by_the_hos_and_the_hod(api, monkeypatch, request, worked, role):
    _, tables = _pdf(api, request.getfixturevalue(role), monkeypatch)
    (sign_off,) = [t for t in tables if t and t[0][2:] == ["Name", "Signature", "Date"]]
    assert [row[:2] for row in sign_off] == [
        ["<b>Prepared by</b>", "Head of Section (HOS), Maintenance"],
        ["<b>Approved by</b>", "Head of Department (HOD), Administration"],
    ]


def test_a_long_table_runs_on_across_pages_under_its_heading(
    api, monkeypatch, manager, requester, nrb, electrical, priorities
):
    from reportlab import rl_config

    from apps.analytics import export

    for _ in range(40):
        t = factories.make_ticket(requester, nrb, electrical)
        type(t).objects.filter(pk=t.pk).update(resolution_due_at=timezone.now() - timedelta(hours=2))
    monkeypatch.setattr(export, "WATCHLIST_ROWS", 40)
    # Plain page streams, so the text printed on each page can be counted.
    monkeypatch.setattr(rl_config, "pageCompression", 0)
    api.force_authenticate(manager)
    pdf = api.get(reverse(PDF)).content

    # The watchlist splits rather than jumping whole, and its heading row repeats on the page it runs on to.
    # "Days late" wraps in its narrow column, so its two words are drawn one above the other.
    assert len(re.findall(rb"\(Days\) Tj T\*[^(]*\(late\) Tj", pdf)) >= 2


def test_a_logo_in_place_is_printed(api, monkeypatch, tmp_path, manager, worked):
    from PIL import Image as PilImage

    from apps.analytics import export

    logo = tmp_path / "ksg-logo.png"
    PilImage.new("RGB", (120, 90), "#7F622C").save(logo)
    monkeypatch.setattr(export, "LOGO", logo)
    api.force_authenticate(manager)
    response = api.get(reverse(PDF))
    assert response.status_code == 200 and b"/Subtype /Image" in response.content


@pytest.mark.parametrize("role", ["manager", "nrb_hos", "nrb_electrician"])
def test_no_data_table_is_held_whole_on_one_page(api, monkeypatch, request, worked, role):
    """Only the section band, the lines to write on and the sign-off are kept together; every
    table of figures or tickets runs on across a page break."""
    from reportlab import platypus

    held = []

    class KeepTogether(platypus.KeepTogether):
        def __init__(self, flowables, *args, **kwargs):
            held.extend(f for f in flowables if isinstance(f, platypus.Table))
            super().__init__(flowables, *args, **kwargs)

    monkeypatch.setattr(platypus, "KeepTogether", KeepTogether)
    _pdf(api, request.getfixturevalue(role), monkeypatch)

    def value(cell):
        # A table holds a flowable cell as a one-item tuple.
        return cell[0] if isinstance(cell, (list, tuple)) and len(cell) == 1 else cell

    def kind(t):
        cells = [[value(c) for c in row] for row in t._cellvalues]
        first = getattr(cells[0][0], "text", cells[0][0])
        if len(cells) == 1 and len(cells[0]) == 1 and str(first)[:2] in {f"{n}." for n in range(1, 10)}:
            return "band"
        if [getattr(c, "text", c) for c in cells[0][2:]] == ["Name", "Signature", "Date"]:
            return "sign-off"
        if all(len(row) == 2 and type(row[1]).__name__ == "WriteIn" for row in cells):
            return "write-in"
        return f"data: {[getattr(c, 'text', c) for c in cells[0]]}"

    kinds = {kind(t) for t in held}
    assert held and kinds <= {"band", "sign-off", "write-in"}, kinds


@pytest.mark.parametrize("who, xlsx, pdf, prose", [
    ("manager", XLSX, "analytics:export-pdf", {"1 Summary", "4 Tickets raised", "7 Attention", "Tickets"}),
    ("nrb_hos", XLSX, "analytics:export-pdf", {"1 Summary", "4 Tickets raised", "7 Attention", "Tickets"}),
    ("nrb_electrician", XLSX, "analytics:export-pdf", {"1 Overview", "2 Areas of work", "Tickets"}),
    ("manager", "analytics:export-management-xlsx", "analytics:export-management-pdf", {"1 Summary"}),
])
def test_every_table_in_the_workbook_is_in_the_pdf_under_the_same_headings(
    api, monkeypatch, request, worked, who, xlsx, pdf, prose
):
    user = request.getfixturevalue(who)
    api.force_authenticate(user)
    wb = load_workbook(io.BytesIO(api.get(reverse(xlsx), {"days": 30}).content))
    _, tables = _pdf(api, user, monkeypatch, route=pdf, days=30)

    printed = set()
    for t in tables:
        if t:  # a pair of tables side by side reads as one row, split by an empty cell
            row = tuple(t[0])
            printed |= {row} | ({row[:row.index("")], row[row.index("") + 1:]} if "" in row else set())
    for name in wb.sheetnames:
        if name not in prose:
            headings = next(wb[name].iter_rows(values_only=True))
            assert tuple(headings) in printed, name
