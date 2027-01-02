"""The Excel and PDF reports: who may download them, and that they say what
`/analytics/` says for the same role and period."""

import io

import pytest
from django.urls import reverse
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
    page = api.get(reverse("analytics:overview"), {"days": 30}).json()
    totals = page["totals"]
    wb = _workbook(api, nrb_electrician, days=30)
    summary = _summary(wb)

    assert summary["Jobs assigned to me"] == totals["total"]
    assert summary["Active now"] == sum(row["open_now"] for row in page["tables"]["service_item"])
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
    assert set(sheet) == {row["label"] for row in page["tables"]["service_item"]}
    for row in page["tables"]["service_item"]:
        assert sheet[row["label"]]["Raised"] == row["total"]
        assert sheet[row["label"]]["Settled"] == row["settled"]
        assert sheet[row["label"]]["Resolved on time"] == _pct(row["resolution_sla_pct"])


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


def _duration_text(seconds):
    from apps.analytics.report_format import duration

    return duration(seconds)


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
