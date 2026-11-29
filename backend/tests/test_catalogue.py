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


def test_a_ticket_can_be_raised_at_a_newly_added_campus(
    api,
    admin_user,
    electrical,
    facility_types,
    priorities,
):
    """A bare Campus row is usable the moment it exists: trades are global and
    routing is (campus, trade), so there is nothing further to provision. This
    drives the whole way through: add the campus, register a place on it, put
    someone there, raise."""
    from apps.facilities.models import Facility
    from apps.org.models import Campus

    api.force_authenticate(admin_user)
    api.post(reverse("campus-list"), {"name": "Kisumu", "code": "KSM"}, format="json")
    campus = Campus.objects.get(code="KSM")

    facility = Facility.objects.create(
        campus=campus, facility_type=facility_types["grounds"], name="Car Park"
    )
    item = factories.make_service_item(electrical)
    requester = factories.make_user("ksm_requester", campus=campus, role="user")

    api.force_authenticate(requester)
    response = factories.raise_job(api, item, {"facility": facility.pk, "detail": "Bay 4"})
    assert response.status_code == 201, response.content


def test_a_retired_service_item_leaves_the_catalogue(api, requester, electrical, socket):
    """`is_active` has to mean something, or an admin's retire button lies.

    `Ticket.service_item` is PROTECTed, so an item that has ever been used
    cannot be deleted — deactivating it is the only way to retire one. The
    catalogue filters on the item as well as its trade.
    """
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


def test_retiring_a_trade_takes_its_items_with_it(
    api,
    requester,
    electrical,
    socket,
    priorities,
    somewhere,
):
    """A trade nobody staffs any more must not be reachable through an item
    that is still marked active in its own right."""
    electrical.is_active = False
    electrical.save(update_fields=["is_active"])

    api.force_authenticate(requester)
    offered_trades = api.get(reverse("catalog-tree")).data["results"]
    assert electrical.pk not in {row["id"] for row in offered_trades}

    response = factories.raise_job(api, socket, somewhere)
    assert response.status_code == 400
    assert not Ticket.objects.exists()


def test_deleting_a_service_item_tickets_use_is_a_409_not_an_error(
    api, admin_user, requester, nrb, electrical, socket, priorities
):
    factories.make_ticket(requester, nrb, electrical, service_item=socket)
    api.force_authenticate(admin_user)

    response = api.delete(reverse("serviceitem-detail", args=[socket.pk]))

    assert response.status_code == 409
    assert "Retire it" in response.json()["detail"]


def test_deleting_a_trade_whose_items_tickets_use_is_a_409(
    api, admin_user, requester, nrb, electrical, socket, priorities
):
    factories.make_ticket(requester, nrb, electrical, service_item=socket)
    api.force_authenticate(admin_user)

    assert api.delete(reverse("trade-detail", args=[electrical.pk])).status_code == 409


def test_an_unused_service_item_deletes(api, admin_user, electrical):
    unused = factories.make_service_item(electrical, "Never asked for")
    api.force_authenticate(admin_user)

    assert api.delete(reverse("serviceitem-detail", args=[unused.pk])).status_code == 204


# ─── An issue's default priority, hint and use ──────────────────────────────


def test_a_new_job_opens_at_its_issues_default_priority(api, requester, socket, somewhere, critical_priority):
    socket.default_priority = critical_priority
    socket.save()
    api.force_authenticate(requester)

    assert factories.raise_job(api, socket, somewhere).status_code == 201

    ticket = Ticket.objects.get()
    assert ticket.priority == critical_priority
    assert ticket.resolution_due_at == ticket.clock_started_at + timedelta(minutes=critical_priority.resolution_minutes)


def test_an_issue_with_no_default_opens_at_the_lowest(api, requester, socket, somewhere, low_priority):
    api.force_authenticate(requester)

    factories.raise_job(api, socket, somewhere)

    assert Ticket.objects.get().priority == low_priority


def test_the_admin_sets_an_issues_default_priority_and_hint(api, admin_user, socket, critical_priority):
    api.force_authenticate(admin_user)

    response = api.patch(
        reverse("serviceitem-detail", args=[socket.pk]),
        {"default_priority": critical_priority.pk, "hint": "Sparks, scorch marks or no power"},
        format="json",
    )

    assert response.status_code == 200
    socket.refresh_from_db()
    assert (socket.default_priority, socket.hint) == (critical_priority, "Sparks, scorch marks or no power")


def test_only_the_admin_sets_a_default_priority(api, nrb_hos, socket, critical_priority):
    api.force_authenticate(nrb_hos)

    response = api.patch(reverse("serviceitem-detail", args=[socket.pk]), {"default_priority": critical_priority.pk}, format="json")

    assert response.status_code == 403
    socket.refresh_from_db()
    assert socket.default_priority is None


def test_the_admin_reads_how_many_jobs_used_each_issue_this_year_and_ever(
    api, admin_user, requester, nrb, electrical, socket, priorities
):
    from apps.analytics.metrics import fy_bounds, fy_of
    from django.utils import timezone

    this_year = factories.make_ticket(requester, nrb, electrical, service_item=socket)
    last_year = factories.make_ticket(requester, nrb, electrical, service_item=socket)
    start, _ = fy_bounds(fy_of(timezone.now()))
    Ticket.objects.filter(pk=last_year.pk).update(created_at=start - timedelta(days=1))
    Ticket.objects.filter(pk=this_year.pk).update(created_at=start + timedelta(minutes=1))
    api.force_authenticate(admin_user)

    [trade] = [t for t in api.get(reverse("trade-list")).json() if t["id"] == electrical.pk]
    [item] = [i for i in trade["items"] if i["id"] == socket.pk]

    assert (item["jobs_this_year"], item["jobs_total"]) == (1, 2)


def test_a_requester_reads_the_hint_but_not_the_default_priority_or_use(api, requester, socket, critical_priority):
    socket.default_priority, socket.hint = critical_priority, "Sparks, scorch marks or no power"
    socket.save()
    api.force_authenticate(requester)

    body = api.get(reverse("catalog-tree")).json()
    items = [i for t in (body["results"] if isinstance(body, dict) else body) for i in t["items"]]
    [item] = [i for i in items if i["id"] == socket.pk]

    assert item["hint"] == "Sparks, scorch marks or no power"
    assert not {"default_priority", "jobs_this_year", "jobs_total"} & set(item)


def test_a_retired_default_priority_leaves_the_issue_at_the_lowest(api, requester, socket, somewhere, critical_priority, low_priority):
    socket.default_priority = critical_priority
    socket.save()
    critical_priority.delete()
    socket.refresh_from_db()
    api.force_authenticate(requester)

    factories.raise_job(api, socket, somewhere)

    assert socket.default_priority is None
    assert Ticket.objects.get().priority == low_priority
