"""Reporting: whose figures they are, and the rules the engine keeps."""

from datetime import timedelta

import pytest
from django.urls import reverse
from django.utils import timezone

from apps.analytics.metrics import group, totals
from apps.tickets.lifecycle import claim_ticket, transition_status
from apps.tickets.scope import scoped_ticket_qs
from tests import factories

pytestmark = pytest.mark.django_db


@pytest.fixture
def window():
    """A 30-day window that stays open for the length of the test.

    `to` sits slightly ahead of now because a test creates and settles its
    tickets *after* this fixture runs, whereas in production the window closes
    at request time with everything it counts already in place.
    """
    now = timezone.now()
    return {"from": now - timedelta(days=30), "to": now + timedelta(minutes=5)}


def _figures(user, role, window):
    return totals(scoped_ticket_qs(user, role), window)


def _rows(user, role, window, *dimensions):
    return group(scoped_ticket_qs(user, role), window, dimensions)


# ─── Scope: the figures belong to the caller ────────────────────────────────


def test_an_hods_numbers_exclude_another_campus(
    nrb_hod, nrb_electrical_ticket, msa_electrical_ticket, window
):
    figures = _figures(nrb_hod, "hod", window)
    assert figures["total"] == 1
    assert figures["open_backlog"] == 1


# ─── Volume and status ──────────────────────────────────────────────────────


def test_the_reported_volume_agrees_with_the_ticket_list(
    api, nrb_hos, nrb_electrical_ticket, nrb_plumbing_ticket, msa_electrical_ticket
):
    api.force_authenticate(nrb_hos)
    listed = api.get(reverse("ticket-list")).data["count"]
    reported = sum(row["open_now"] for row in api.get(reverse("analytics:standing"), {"by": "trade"}).json())
    assert listed == reported == 2


def test_a_bucket_is_one_row_however_the_tickets_in_it_differ(
    nrb_hos, nrb, electrical, requester, nrb_electrician, priorities, window
):
    """The scoped queryset's `-updated_at` joins the GROUP BY unless the query clears it."""
    early = factories.age_ticket(
        factories.make_ticket(requester, nrb, electrical), hours=5
    )
    late = factories.age_ticket(
        factories.make_ticket(requester, nrb, electrical), hours=1
    )
    claim_ticket(early, nrb_electrician)
    claim_ticket(late, nrb_electrician)

    rows = _rows(nrb_hos, "hos", window, "trade")
    assert [(r["label"], r["total"]) for r in rows] == [("Electrical", 2)]


# ─── Response and resolution time ───────────────────────────────────────────


def test_time_spent_on_hold_comes_out_of_the_resolution_time(
    nrb_hos, nrb_electrical_ticket, nrb_electrician, window
):
    """A job that waited two hours on a part nobody could supply did not take
    two hours of anybody's work."""
    ticket = factories.age_ticket(nrb_electrical_ticket, hours=3)
    claim_ticket(ticket, nrb_electrician)
    transition_status(
        ticket, "pending", nrb_electrician, pending_reason="material_not_in_store"
    )
    ticket.paused_at = timezone.now() - timedelta(hours=2)
    ticket.save(update_fields=["paused_at"])
    transition_status(ticket, "in_progress", nrb_electrician)
    transition_status(ticket, "resolved", nrb_electrician)

    # Three hours old, two of them on hold.
    assert 3500 <= _figures(nrb_hos, "hos", window)["resolution_seconds_avg"] <= 3700


# ─── Overdue, missed and escalated ──────────────────────────────────────────


def test_a_paused_ticket_is_never_counted_as_overdue(
    nrb_hos, nrb_electrical_ticket, nrb_electrician, window
):
    """`pending` freezes the clock, so a ticket waiting on parts is blocked, not
    late. Counting it would make the number un-actionable."""
    ticket = nrb_electrical_ticket
    claim_ticket(ticket, nrb_electrician)
    transition_status(
        ticket, "pending", nrb_electrician, pending_reason="material_not_in_store"
    )
    ticket.resolution_due_at = timezone.now() - timedelta(hours=2)
    ticket.save(update_fields=["resolution_due_at"])

    assert _figures(nrb_hos, "hos", window)["overdue"] == 0


def test_a_settled_ticket_is_judged_against_resolved_at_not_the_clock(
    nrb_hos, nrb_electrical_ticket, nrb_electrician, window
):
    """A finished ticket keeps its verdict. Comparing its due date to "now"
    would mark every ticket ever closed as late once that date passed. Overdue
    and missed are different words for different things."""
    ticket = factories.resolve(nrb_electrical_ticket, nrb_electrician, claimed=True)
    ticket.resolution_due_at = timezone.now() - timedelta(hours=2)
    ticket.save(update_fields=["resolution_due_at"])

    figures = _figures(nrb_hos, "hos", window)
    assert figures["overdue"] == 0
    assert figures["missed"] == 1
    assert figures["resolution_sla_pct"] == 0.0


# ─── Technician performance and ratings ─────────────────────────────────────


def test_ratings_are_scoped_like_the_tickets_they_belong_to(
    nrb_hos, msa_hos, nrb_electrical_ticket, msa_electrical_ticket,
    nrb_electrician, msa_electrician, window,
):
    factories.rate_ticket(factories.resolve(nrb_electrical_ticket, nrb_electrician, claimed=True), 5)
    factories.rate_ticket(factories.resolve(msa_electrical_ticket, msa_electrician, claimed=True), 3)

    assert _figures(nrb_hos, "hos", window)["rating_avg"] == 5.0
    assert _figures(msa_hos, "hos", window)["rating_avg"] == 3.0


# ─── The SLA verdict, days and the split by level ───────────────────────────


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
    t.status, t.resolution_due_at = "in_progress", now - timedelta(hours=1)
    assert sla_outcome(t, now) == "overdue"
    t.status = "pending"
    assert sla_outcome(t, now) is None
