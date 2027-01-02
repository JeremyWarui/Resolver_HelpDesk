"""The dashboard of the admin, manager, HOD and HOS: its figures, its chart, Things to Note and what the admin must fix."""

from datetime import timedelta

import pytest
from django.urls import reverse
from django.utils import timezone

from apps.accounts.models import CustomUser
from apps.analytics import metrics
from apps.tickets.models import Ticket

from . import factories

pytestmark = pytest.mark.django_db

URL = "analytics:dashboard"


def _get(api, user, url=URL, **params):
    api.force_authenticate(user)
    response = api.get(reverse(url), params)
    assert response.status_code == 200, response.content[:300]
    return response.json()


def _overdue(ticket):
    Ticket.objects.filter(pk=ticket.pk).update(resolution_due_at=timezone.now() - timedelta(hours=1))
    return ticket


def _notes(page):
    return {note["kind"]: note for note in page["notes"]}


def test_this_week_is_the_last_seven_kenyan_days_against_the_seven_before(
    api, manager, requester, nrb, electrical, priorities
):
    done = factories.age_ticket(factories.make_ticket(requester, nrb, electrical), days=2)
    Ticket.objects.filter(pk=done.pk).update(status="closed", resolved_at=timezone.now())
    for days in (3, 9, 20):
        factories.age_ticket(factories.make_ticket(requester, nrb, electrical), days=days)

    data = _get(api, manager)

    assert (data["this_week"]["total"], data["this_week"]["settled"]) == (2, 1)
    assert (data["last_week"]["total"], data["last_week"]["settled"]) == (1, 0)
    assert data["live"]["waiting"] == 3


def test_a_ticket_counts_as_resolved_in_the_week_it_was_resolved_whenever_it_was_raised(
    api, manager, requester, nrb, electrical, priorities
):
    now = timezone.now()
    for raised, resolved in ((20, 2), (10, 9), (4, 1)):
        ticket = factories.age_ticket(factories.make_ticket(requester, nrb, electrical), days=raised)
        Ticket.objects.filter(pk=ticket.pk).update(
            status="closed", resolved_at=now - timedelta(days=resolved), resolution_due_at=now - timedelta(days=resolved - 1))

    data = _get(api, manager)

    this, last = data["this_week"], data["last_week"]
    assert (this["total"], this["settled"], this["resolution_sla_pct"]) == (1, 2, 100)
    assert (last["total"], last["settled"]) == (1, 1)
    # The two weeks and the chart of the same fourteen days say the same.
    assert sum(day["resolved"] for day in data["trend"]) == this["settled"] + last["settled"]
    assert next(row["settled"] for row in data["table"] if row["label"] == "Nairobi") == 3


@pytest.mark.parametrize("who, labels", [
    ("manager", ["Mombasa", "Nairobi"]), ("admin_user", ["Mombasa", "Nairobi"]),
    ("nrb_hos", ["Electrical", "Plumbing"]), ("nrb_hod", ["Electrical", "Plumbing"]),
])
def test_the_table_is_by_campus_above_one_and_by_section_at_one(
    api, request, requester, msa_requester, nrb, msa, electrical, plumbing, priorities, who, labels
):
    factories.make_ticket(requester, nrb, electrical)
    factories.make_ticket(msa_requester, msa, plumbing)

    data = _get(api, request.getfixturevalue(who))

    assert [r["label"] for r in data["table"]] == labels
    assert sum(r["open_now"] for r in data["table"]) == (2 if labels[0] == "Mombasa" else 1)
    assert data["target_pct"] == metrics.SLA_TARGET_PCT


# ─── Things to Note ─────────────────────────────────────────────────────────


def test_a_supervisor_is_told_of_their_tickets_sections_and_technicians(
    api, nrb_hos, requester, nrb, electrical, priorities, nrb_electrician
):
    factories.make_ticket(requester, nrb, electrical)
    _overdue(factories.make_ticket(requester, nrb, electrical, status="in_progress", assigned_to=nrb_electrician))

    notes = _notes(_get(api, nrb_hos))

    assert notes["unassigned"]["title"] == "1 ticket has nobody yet"
    assert notes["overdue_trade"]["trade"] == electrical.pk
    assert notes["behind"]["line"] == "1 of 1 job overdue"


# ─── What the admin must fix ────────────────────────────────────────────────


def _fixes(page):
    return {(f["title"], f["line"]) for f in page["upkeep"]["fixes"]}


def test_the_admin_is_told_what_to_fix(
    api, admin_user, nrb, msa, electrical, plumbing, requester, priorities, nrb_hos, nrb_electrician
):
    factories.make_ticket(requester, nrb, plumbing)
    left = factories.make_ticket(requester, nrb, electrical, status="in_progress", assigned_to=nrb_electrician)
    CustomUser.objects.filter(pk=nrb_electrician.pk).update(is_active=False)
    factories.make_technician("idle", nrb, [])
    moved = factories.make_technician("moved", msa, [electrical])
    factories.make_ticket(requester, nrb, electrical, status="in_progress", assigned_to=moved)

    page = _get(api, admin_user)
    fixes = _fixes(page)

    stray = {f["user"]: f["jobs"] for f in page["upkeep"]["fixes"] if f["kind"] == "left_behind"}
    assert stray == {left.assigned_to_id: 1, moved.pk: 1}
    assert ("No technician", "Plumbing, Nairobi") in fixes
    assert {("No HOD", "Nairobi"), ("No HOS", "Mombasa"), ("No HOD", "Mombasa")} <= fixes
    assert ("No HOS", "Nairobi") not in fixes
    assert any(title == "Technician with no section" for title, _ in fixes)


@pytest.mark.parametrize("who", ["manager", "nrb_hos", "nrb_hod"])
def test_only_the_admin_reads_what_to_fix(api, request, who):
    assert _get(api, request.getfixturevalue(who))["upkeep"] is None
