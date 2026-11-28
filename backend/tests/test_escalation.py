"""Escalation — technician → HOS → HOD as a ticket ages past its thresholds.

Paused time does not count toward the threshold, and a vacant post is skipped
rather than escalated to.
"""

from datetime import timedelta

import pytest
from django.utils import timezone

from apps.accounts.models import RoleAssignment
from tests import factories

pytestmark = pytest.mark.django_db


def test_a_fresh_ticket_does_not_escalate(
    nrb_electrical_ticket,
    priorities,
    nrb_hos,
):
    assert (
        factories.escalate(nrb_electrical_ticket, timezone.now())
        is False
    )
    assert nrb_electrical_ticket.current_level == "technician"


def test_ticket_escalates_to_hos_after_the_first_threshold(
    nrb_electrical_ticket,
    priorities,
    nrb_hos,
):
    factories.age_past(nrb_electrical_ticket, "escalate_to_hos_minutes")
    assert (
        factories.escalate(nrb_electrical_ticket, timezone.now())
        is True
    )
    assert nrb_electrical_ticket.current_level == "hos"


def test_ticket_escalates_on_to_hod(
    nrb_electrical_ticket,
    priorities,
    nrb_hos,
    nrb_hod,
):
    """One level per pass: past the first threshold it reaches the HOS, and
    only once past the second does it go on to the HOD."""
    factories.age_past(nrb_electrical_ticket, "escalate_to_hos_minutes")
    factories.escalate(nrb_electrical_ticket, timezone.now())
    assert nrb_electrical_ticket.current_level == "hos"

    factories.age_past(nrb_electrical_ticket, "escalate_to_hod_minutes")
    factories.escalate(nrb_electrical_ticket, timezone.now())
    assert nrb_electrical_ticket.current_level == "hod"


def test_a_ticket_already_at_hod_does_not_escalate_further(
    nrb_electrical_ticket,
    priorities,
    nrb_hos,
    nrb_hod,
):
    nrb_electrical_ticket.current_level = "hod"
    nrb_electrical_ticket.save(update_fields=["current_level"])
    factories.age_past(nrb_electrical_ticket, "escalate_to_hod_minutes")
    assert (
        factories.escalate(nrb_electrical_ticket, timezone.now())
        is False
    )


@pytest.mark.parametrize("status", ["resolved", "closed"])
def test_settled_tickets_never_escalate(
    nrb_electrical_ticket,
    priorities,
    nrb_hos,
    status,
):
    nrb_electrical_ticket.status = status
    nrb_electrical_ticket.save(update_fields=["status"])
    factories.age_past(nrb_electrical_ticket, "escalate_to_hod_minutes")
    assert (
        factories.escalate(nrb_electrical_ticket, timezone.now())
        is False
    )


def test_paused_time_does_not_count_toward_the_threshold(
    nrb_electrical_ticket,
    priorities,
    nrb_hos,
):
    """A ticket parked waiting for parts must not escalate for the wait it was
    told to take."""
    hos_minutes = nrb_electrical_ticket.priority.escalate_to_hos_minutes
    factories.age_past(nrb_electrical_ticket, "escalate_to_hos_minutes")

    # Paused half way to the threshold, so only half the window ever ran, even
    # though the ticket is past it by the wall clock.
    nrb_electrical_ticket.paused_at = nrb_electrical_ticket.created_at + timedelta(
        minutes=hos_minutes // 2
    )
    nrb_electrical_ticket.status = "pending"
    nrb_electrical_ticket.save(update_fields=["paused_at", "status"])

    assert (
        factories.escalate(nrb_electrical_ticket, timezone.now())
        is False
    )
    assert nrb_electrical_ticket.current_level == "technician"


def test_a_vacant_hos_seat_is_skipped_not_escalated_to(
    nrb_electrical_ticket,
    priorities,
    nrb_hod,
    nrb,
):
    """With no HOS in post the ticket goes straight to the HOD rather than
    sitting at a level nobody is watching.

    Aged past the first threshold only: the HOD's own threshold has not been
    reached, so reaching the HOD here is the skip and nothing else.
    """
    # Vacating the seat is deleting the role row; there is no second place to clear.
    RoleAssignment.objects.filter(role="hos", campus=nrb).delete()
    factories.age_past(nrb_electrical_ticket, "escalate_to_hos_minutes")

    assert (
        factories.escalate(nrb_electrical_ticket, timezone.now())
        is True
    )
    assert nrb_electrical_ticket.current_level == "hod"


# ─── By hand ────────────────────────────────────────────────────────────────


def _working(ticket, technician, status="in_progress"):
    ticket.assigned_to = technician
    ticket.status = status
    ticket.save(update_fields=["assigned_to", "status"])
    return ticket


def _escalate_now(api, user, ticket, note="Needs a part only the HOS can order."):
    from django.urls import reverse

    api.force_authenticate(user)
    return api.post(reverse("ticket-escalate", args=[ticket.pk]), {"note": note}, format="json")


def test_the_technician_escalates_a_held_job_now_with_why(
    api, nrb_electrical_ticket, nrb_electrician, nrb_hos, priorities
):
    from apps.notifications.models import Notification
    from apps.tickets.models import TicketLog

    ticket = _working(nrb_electrical_ticket, nrb_electrician, "pending")
    response = _escalate_now(api, nrb_electrician, ticket)

    assert response.status_code == 200, response.json()
    ticket.refresh_from_db()
    assert ticket.current_level == "hos"
    log = TicketLog.objects.get(ticket=ticket, event_type="escalated")
    assert (log.actor, log.level_user, log.reason) == (
        nrb_electrician, nrb_hos, "Needs a part only the HOS can order."
    )
    told = Notification.objects.get(user=nrb_hos, event_type="ticket_escalated")
    assert told.note == "Needs a part only the HOS can order."
    assert not Notification.objects.filter(user=nrb_electrician).exists()


def test_escalating_by_hand_skips_a_vacant_post(
    api, nrb_electrical_ticket, nrb_electrician, nrb_hod, priorities
):
    ticket = _working(nrb_electrical_ticket, nrb_electrician)
    assert _escalate_now(api, nrb_electrician, ticket).status_code == 200
    ticket.refresh_from_db()
    assert ticket.current_level == "hod"


@pytest.mark.parametrize(
    "status,level,note",
    [
        ("assigned", "technician", "Why"),
        ("in_progress", "hod", "Why"),
        ("in_progress", "technician", "   "),
    ],
)
def test_escalating_by_hand_is_refused_where_it_cannot_climb(
    api, nrb_electrical_ticket, nrb_electrician, nrb_hos, nrb_hod, priorities, status, level, note
):
    ticket = _working(nrb_electrical_ticket, nrb_electrician, status)
    ticket.current_level = level
    ticket.save(update_fields=["current_level"])

    assert _escalate_now(api, nrb_electrician, ticket, note).status_code == 400
    ticket.refresh_from_db()
    assert ticket.current_level == level


def test_only_the_assignee_or_a_supervisor_escalates(
    api, nrb_electrical_ticket, nrb_electrician, nrb, electrical, nrb_hos, priorities
):
    other = factories.make_technician("other.sparky", nrb, [electrical])
    ticket = _working(nrb_electrical_ticket, nrb_electrician)

    assert _escalate_now(api, other, ticket).status_code == 403
    assert _escalate_now(api, nrb_hos, ticket).status_code == 200
