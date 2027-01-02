"""The catalogue, and the routing it drives.

Picking a service item is the only routing decision a requester makes.
Everything else — which trade handles it, which campus — is
derived server-side from that one choice plus the requester's own campus.
"""

from datetime import timedelta

import pytest
from django.urls import reverse

from apps.tickets.models import Ticket
from tests import factories

pytestmark = pytest.mark.django_db


@pytest.fixture
def socket(electrical):
    return factories.make_service_item(electrical, "Faulty socket")


def test_a_retired_service_item_leaves_the_catalogue(api, requester, electrical, socket):
    """A retired item leaves the catalogue."""
    retired = factories.make_service_item(electrical, "Rewire the whole block")
    retired.is_active = False
    retired.save(update_fields=["is_active"])

    api.force_authenticate(requester)
    response = api.get(reverse("catalog-tree"))

    assert response.status_code == 200
    (trade,) = [row for row in response.data["results"] if row["id"] == electrical.pk]
    offered = {item["name"] for item in trade["items"]}
    assert socket.name in offered
    assert retired.name not in offered


def test_deleting_a_service_item_tickets_use_is_a_409_not_an_error(
    api, admin_user, requester, nrb, electrical, socket, priorities
):
    factories.make_ticket(requester, nrb, electrical, service_item=socket)
    api.force_authenticate(admin_user)

    response = api.delete(reverse("serviceitem-detail", args=[socket.pk]))

    assert response.status_code == 409
    assert "Retire it" in response.json()["detail"]


# ─── An issue's default priority and use ────────────────────────────────────


def test_a_new_job_opens_at_its_issues_default_priority(api, requester, socket, somewhere, critical_priority):
    socket.default_priority = critical_priority
    socket.save()
    api.force_authenticate(requester)

    assert factories.raise_job(api, socket, somewhere).status_code == 201

    ticket = Ticket.objects.get()
    assert ticket.priority == critical_priority
    assert ticket.resolution_due_at == ticket.clock_started_at + timedelta(minutes=critical_priority.resolution_minutes)


def test_only_the_admin_sets_a_default_priority(api, nrb_hos, socket, critical_priority):
    api.force_authenticate(nrb_hos)

    response = api.patch(reverse("serviceitem-detail", args=[socket.pk]), {"default_priority": critical_priority.pk}, format="json")

    assert response.status_code == 403
    socket.refresh_from_db()
    assert socket.default_priority is None
