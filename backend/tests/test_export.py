"""The Excel and PDF reports: who may download them, and that they say what
`/analytics/` says for the same role and period."""

import io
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
    assert response["Content-Disposition"].startswith('attachment; filename="')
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


# ─── What each workbook holds ───────────────────────────────────────────────


TECHNICIAN_SHEETS = ["1 Overview", "2 Areas of work", "3 Jobs", "4 By issue", "5 On hold", "Tickets"]


def test_a_technician_workbook_is_their_own_jobs_without_colleagues(
    api, nrb, electrical, nrb_electrician, requester, worked
):
    colleague = factories.make_technician("elec_two", nrb, [electrical])
    factories.make_ticket(requester, nrb, electrical, assigned_to=colleague)

    wb = _workbook(api, nrb_electrician)
    assert wb.sheetnames == TECHNICIAN_SHEETS
    assert _sheet(wb, "2 Areas of work") == [{"Section": "Electrical", "Campus": "Nairobi"}]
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


def test_the_tickets_sheet_carries_the_rating_and_sla_outcome(api, nrb_electrician, worked):
    nrb_job, _, _ = worked
    rows = {t["Ticket"]: t for t in _sheet(_workbook(api, nrb_electrician), "Tickets")}

    row = rows[nrb_job.ticket_no]
    assert (row["Status"], row["Rating"], row["Rating comment"]) == ("Closed", 4, "Good")
    assert row["SLA"] == "Met"


def test_the_sla_column_uses_the_one_definition_of_late(api, nrb_electrician, worked):
    """A settled ticket is judged against when it was resolved: finished after its target is missed."""
    nrb_job, _, _ = worked
    nrb_job.refresh_from_db()
    type(nrb_job).objects.filter(pk=nrb_job.pk).update(resolution_due_at=nrb_job.resolved_at - timedelta(minutes=1))
    rows = {t["Ticket"]: t for t in _sheet(_workbook(api, nrb_electrician), "Tickets")}
    assert rows[nrb_job.ticket_no]["SLA"] == "Missed"


def test_the_period_narrows_the_workbook(api, manager, worked):
    factories.age_ticket(worked[2], days=60)
    assert _summary(_workbook(api, manager, days=30))["Raised"] == 2
    assert _summary(_workbook(api, manager, days=90))["Raised"] == 3


def test_an_empty_period_still_builds_both_formats(api, manager, nrb_hos):
    assert _summary(_workbook(api, manager))["Raised"] == 0
    api.force_authenticate(nrb_hos)
    assert api.get(reverse(PDF)).content.startswith(b"%PDF")


# ─── Text people typed ──────────────────────────────────────────────────────


@pytest.mark.parametrize(
    "typed", ['=HYPERLINK("http://evil","Click")', "+1+1", "-2", "@SUM(A1)"]
)
def test_a_formula_typed_by_a_requester_stays_text(api, nrb_electrician, worked, typed):
    nrb_job, _, _ = worked
    type(nrb_job).objects.filter(pk=nrb_job.pk).update(
        location_detail=typed, rating_comment=typed
    )
    api.force_authenticate(nrb_electrician)
    response = api.get(reverse(XLSX))
    ws = load_workbook(io.BytesIO(response.content))["Tickets"]

    headings = [c.value for c in ws[1]]
    row = next(r for r in ws.iter_rows(min_row=2) if r[0].value == nrb_job.ticket_no)
    for column in ("Where", "Rating comment"):
        cell = row[headings.index(column)]
        assert cell.data_type == "s", column
        assert cell.value == "'" + typed


def test_control_characters_do_not_break_the_download(api, nrb_electrician, worked):
    nrb_job, _, _ = worked
    type(nrb_job).objects.filter(pk=nrb_job.pk).update(
        location_detail="Room\x0b 4\x1b", rating_comment="ok\x07 thanks"
    )
    rows = {t["Ticket"]: t for t in _sheet(_workbook(api, nrb_electrician), "Tickets")}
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
    assert disposition.startswith('attachment; filename="maintenance-snapshot-')
    assert disposition.isascii()


def test_an_hos_without_a_campus_is_labelled_plainly(nrb_hos):
    from apps.accounts.models import RoleAssignment
    from apps.analytics.report_data import scope_label

    RoleAssignment.objects.filter(user=nrb_hos).update(campus=None)
    assert scope_label(nrb_hos, "hos") == "Your campus"


def test_a_huge_period_is_clamped_not_a_server_error(api, manager, worked):
    _workbook(api, manager, days=999999)
    api.force_authenticate(manager)
    assert api.get(reverse("analytics:analytics"), {"days": 999999}).status_code == 200


def _duration_text(seconds):
    from apps.analytics.report_format import duration

    return duration(seconds)


def test_the_pdf_writes_durations_and_percentages_as_the_page_does():
    from apps.analytics.report_format import format_value

    # duration and formatPct in src/utils.
    assert (format_value(8100, "duration"), format_value(101_760, "duration"), format_value(900, "duration"), format_value(7200, "duration")) == (
        "2h 15m", "1d 4h", "15m", "2h",
    )
    assert (format_value(100.0, "pct"), format_value(72.3, "pct")) == ("100%", "72.3%")


@pytest.mark.parametrize("bad", ["999999", "abc"])
def test_a_campus_that_is_not_one_is_refused_for_the_downloads(api, manager, worked, bad):
    api.force_authenticate(manager)
    assert api.get(reverse(XLSX), {"campus": bad}).status_code == 400


@pytest.mark.parametrize("role", ["nrb_hos", "nrb_hod", "nrb_electrician"])
def test_only_an_every_campus_report_takes_a_campus(api, request, worked, msa, role):
    api.force_authenticate(request.getfixturevalue(role))
    assert api.get(reverse(XLSX), {"campus": msa.pk}).status_code == 400


def _pdf(api, user, monkeypatch, route=None, **params):
    """Every paragraph the PDF is built from, and every table as rows of cell text.

    A cell that is a paragraph reads as its text; a drawn cell (a pill, a bar) as None.
    """
    from html import unescape

    from reportlab import platypus

    from apps.analytics import pdf_parts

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

    monkeypatch.setattr(pdf_parts, "Paragraph", Paragraph)
    monkeypatch.setattr(pdf_parts, "Table", Table)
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


# ─── The period, and how a PDF is laid out ──────────────────────────────────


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
    heading = [r[0] for r in wb["Snapshot"].iter_rows(max_row=4, values_only=True)]
    assert heading[:3] == ["KENYA SCHOOL OF GOVERNMENT", "Administration Department, Maintenance Section",
                           "Maintenance snapshot"]
    assert heading[3].startswith(f"Financial Year {fy}/{(fy + 1) % 100:02d}, Quarter {quarter} (")


def test_a_running_quarter_says_its_figures_are_as_at_now(api, monkeypatch, manager, worked):
    fy, quarter = _current_quarter()
    words, _ = _pdf(api, manager, monkeypatch, fy=fy, quarter=quarter)
    assert any("The quarter is still running." in w for w in words)

    words, _ = _pdf(api, manager, monkeypatch, fy=fy - 1)
    assert not any("still running" in w for w in words)


def test_a_technicians_report_is_signed_off_by_the_hos_and_the_hod(api, monkeypatch, nrb_electrician, worked):
    _, tables = _pdf(api, nrb_electrician, monkeypatch)
    (sign_off,) = [t for t in tables if t and t[0][2:] == ["Name", "Signature", "Date"]]
    assert [row[:2] for row in sign_off] == [
        ["<b>Prepared by</b>", "Head of Section (HOS), Maintenance"],
        ["<b>Approved by</b>", "Head of Department (HOD), Administration"],
    ]


def test_a_long_table_runs_on_across_pages_under_its_heading(
    api, monkeypatch, nrb_electrician, requester, nrb, electrical, priorities
):
    from reportlab import rl_config

    for _ in range(40):
        factories.make_ticket(requester, nrb, electrical, status="assigned", assigned_to=nrb_electrician)
    # Plain page streams, so the text printed on each page can be counted.
    monkeypatch.setattr(rl_config, "pageCompression", 0)
    api.force_authenticate(nrb_electrician)

    assert api.get(reverse(PDF)).content.count(b"(Outcome) Tj") >= 2


def test_a_logo_in_place_is_printed(api, monkeypatch, tmp_path, nrb_electrician, worked):
    from PIL import Image as PilImage

    from apps.analytics import pdf_parts

    logo = tmp_path / "ksg-logo.png"
    PilImage.new("RGB", (120, 90), "#7F622C").save(logo)
    monkeypatch.setattr(pdf_parts, "LOGO", logo)
    api.force_authenticate(nrb_electrician)
    response = api.get(reverse(PDF))
    assert response.status_code == 200 and b"/Subtype /Image" in response.content


def test_no_data_table_is_held_whole_on_one_page(api, monkeypatch, nrb_electrician, worked):
    """Only the section band, the lines to write on and the sign-off are kept together; every
    table of figures or tickets runs on across a page break."""
    from reportlab import platypus

    from apps.analytics import pdf_parts

    held = []

    class KeepTogether(platypus.KeepTogether):
        def __init__(self, flowables, *args, **kwargs):
            held.extend(f for f in flowables if isinstance(f, platypus.Table))
            super().__init__(flowables, *args, **kwargs)

    monkeypatch.setattr(pdf_parts, "KeepTogether", KeepTogether)
    _pdf(api, nrb_electrician, monkeypatch)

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
        if all(len(row) == 2 and type(row[1]).__name__ == "WriteInLines" for row in cells):
            return "write-in"
        return f"data: {[getattr(c, 'text', c) for c in cells[0]]}"

    kinds = {kind(t) for t in held}
    assert held and kinds <= {"band", "sign-off", "write-in"}, kinds
