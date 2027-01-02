"""The table of figures every register and dashboard reads, and the sections nobody covers."""

from datetime import timedelta

import pytest
from django.urls import reverse
from django.utils import timezone

from apps.org.models import Priority
from apps.tickets.models import Ticket

from . import factories

pytestmark = pytest.mark.django_db

STANDING, GAPS = "analytics:standing", "analytics:gaps"


def _get(api, user, url=STANDING, **params):
    api.force_authenticate(user)
    response = api.get(reverse(url), params)
    assert response.status_code == 200, response.content[:300]
    return response.json()


def _by_label(rows):
    return {row["label"]: row for row in rows}


def test_a_row_says_live_work_now_and_the_last_30_days(api, manager, requester, nrb, electrical, priorities, nrb_electrician):
    factories.make_ticket(requester, nrb, electrical)
    factories.make_ticket(requester, nrb, electrical, status="in_progress", assigned_to=nrb_electrician)
    factories.make_ticket(requester, nrb, electrical, status="pending", assigned_to=nrb_electrician)
    # Live, and raised before the 30 days: it counts as open, not as raised.
    factories.age_ticket(factories.make_ticket(requester, nrb, electrical), days=45)

    nairobi = _by_label(_get(api, manager, by="campus"))["Nairobi"]

    assert (nairobi["open_now"], nairobi["waiting"], nairobi["with_technician"], nairobi["on_hold"]) == (4, 2, 1, 1)
    assert nairobi["total"] == 3


def test_a_technicians_row_counts_only_their_jobs(api, nrb_hos, requester, nrb, electrical, priorities, nrb_electrician):
    late = factories.make_ticket(requester, nrb, electrical, status="in_progress", assigned_to=nrb_electrician)
    Ticket.objects.filter(pk=late.pk).update(resolution_due_at=timezone.now() - timedelta(hours=1))
    factories.make_ticket(requester, nrb, electrical)

    (row,) = _get(api, nrb_hos, by="technician")

    assert (row["key"], row["open_now"], row["overdue"]) == (nrb_electrician.pk, 1, 1)


def test_a_priority_row_is_found_by_the_prioritys_id(api, admin_user, requester, nrb, electrical, priorities):
    urgent = Priority.objects.create(
        name="Urgent", rank=99, response_minutes=5, resolution_minutes=60, escalate_to_hos_minutes=10, escalate_to_hod_minutes=20
    )
    factories.make_ticket(requester, nrb, electrical, priority=urgent)

    assert [row["key"] for row in _get(api, admin_user, by="priority")] == [urgent.pk]


def test_a_supervisor_reads_their_own_campus_only(api, nrb_hos, requester, msa_requester, nrb, msa, electrical, priorities):
    factories.make_ticket(requester, nrb, electrical)
    factories.make_ticket(msa_requester, msa, electrical)

    assert sum(r["open_now"] for r in _get(api, nrb_hos, by="trade")) == 1


# ─── The sections nobody covers ─────────────────────────────────────────────


def _pairs(rows):
    return {(r["campus"], r["trade"]): r["open"] for r in rows}


def test_a_gap_is_a_campus_and_section_pair_with_no_technician(
    api, admin_user, nrb, msa, electrical, plumbing, nrb_electrician, msa_requester, priorities
):
    factories.link_technician(nrb_electrician, msa, plumbing)
    factories.make_ticket(msa_requester, msa, electrical)

    rows = _get(api, admin_user, GAPS)

    # Pairwise: Nairobi electrical and Mombasa plumbing make no Mombasa electrician. The most open work is first.
    assert _pairs(rows) == {("Mombasa", "Electrical"): 1, ("Nairobi", "Plumbing"): 0}
    assert rows[0]["campus"] == "Mombasa"
