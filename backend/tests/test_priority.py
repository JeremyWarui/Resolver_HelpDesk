"""Priority: a supervisor sets it on a live job, and its targets move with it."""

import pytest
from django.urls import reverse

from apps.tickets.models import Ticket, TicketLog

pytestmark = pytest.mark.django_db


def test_a_non_admin_still_cannot_change_the_policy(api, nrb_hos, low_priority):
    """Read opened up; write did not. Editing an SLA window silently re-times
    every ticket that carries the priority."""
    response = api.patch(
        reverse("priority-detail", args=[low_priority.pk]),
        {"resolution_minutes": 5},
        format="json",
    )
    assert response.status_code in (401, 403)

    api.force_authenticate(nrb_hos)
    response = api.patch(
        reverse("priority-detail", args=[low_priority.pk]),
        {"resolution_minutes": 5},
        format="json",
    )
    assert response.status_code == 403

    low_priority.refresh_from_db()
    assert low_priority.resolution_minutes != 5


def _set(api, user, ticket, priority):
    api.force_authenticate(user)
    return api.post(reverse("ticket-priority", args=[ticket.pk]), {"priority": priority.pk}, format="json")


def test_a_supervisor_changes_priority_without_assigning_and_the_targets_follow(
    api, nrb_hos, nrb_electrical_ticket, critical_priority
):
    assert _set(api, nrb_hos, nrb_electrical_ticket, critical_priority).status_code == 204

    ticket = Ticket.objects.get(pk=nrb_electrical_ticket.pk)
    assert (ticket.priority_id, ticket.status, ticket.assigned_to_id) == (critical_priority.pk, "open", None)
    assert ticket.resolution_due_at == critical_priority.due_dates(ticket.clock_started_at)[1]
    assert TicketLog.objects.filter(ticket=ticket, event_type="priority_changed", actor=nrb_hos).count() == 1

    # The same again is no change, so the trail says nothing new.
    assert _set(api, nrb_hos, nrb_electrical_ticket, critical_priority).status_code == 204
    assert TicketLog.objects.filter(ticket=ticket, event_type="priority_changed").count() == 1


def test_only_a_supervisor_sets_priority(api, requester, nrb_electrician, nrb_electrical_ticket, critical_priority):
    """Not the technician holding it, nor whoever raised it: nobody grades their own urgency."""
    Ticket.objects.filter(pk=nrb_electrical_ticket.pk).update(assigned_to=nrb_electrician, status="assigned")
    for person in (requester, nrb_electrician):
        assert _set(api, person, nrb_electrical_ticket, critical_priority).status_code == 403
    assert Ticket.objects.get(pk=nrb_electrical_ticket.pk).priority.name == "Low"
