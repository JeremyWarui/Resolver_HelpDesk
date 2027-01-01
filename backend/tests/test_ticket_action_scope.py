"""IDOR guard — every `/tickets/{pk}/...` sub-endpoint must fail closed.

An out-of-scope ticket returns **403, not 404 and not an empty list**.
`nrb_plumber` is out of scope by trade alone, which is the
boundary the other actors here cannot see.
"""

from datetime import timedelta

import pytest
from django.urls import reverse
from django.utils import timezone

from apps.accounts.models import TechnicianTrade
from apps.tickets.models import Ticket
from tests import factories

pytestmark = pytest.mark.django_db


# Outside Electrical at Nairobi: the wrong trade, then the wrong campus as technician, HOS and requester.
OUTSIDERS = ["nrb_plumber", "msa_electrician", "msa_hos", "msa_requester"]


def _act(api, name, ticket, method, **kwargs):
    url = reverse(name, args=[ticket.pk])
    return getattr(api, method)(url, **kwargs)


@pytest.mark.parametrize("actor_fixture", OUTSIDERS)
@pytest.mark.parametrize(
    "name,method,payload",
    [
        ("ticket-detail", "get", None),
        ("ticket-logs", "get", None),
        ("ticket-comments", "get", None),
        ("ticket-attachments", "get", None),
        ("ticket-status", "post", {"status": "in_progress"}),
        ("ticket-claim", "post", {}),
        ("ticket-comments", "post", {"body": "leak"}),
        ("ticket-feedback", "post", {"rating": 5}),
        ("ticket-cancel", "post", {}),
        ("ticket-escalate", "post", {"note": "Needs the HOS"}),
        ("ticket-priority", "post", {"priority": 1}),
    ],
)
def test_out_of_scope_actions_are_forbidden(
    api,
    request,
    actor_fixture,
    nrb_electrical_ticket,
    name,
    method,
    payload,
):
    actor = request.getfixturevalue(actor_fixture)
    api.force_authenticate(actor)
    kwargs = {"data": payload, "format": "json"} if payload is not None else {}
    response = _act(api, name, nrb_electrical_ticket, method, **kwargs)
    assert response.status_code == 403, (
        f"{actor_fixture} reached {name} ({method}) on an out-of-scope ticket "
        f"— got {response.status_code}"
    )


@pytest.mark.parametrize("actor_fixture", OUTSIDERS)
def test_out_of_scope_ticket_absent_from_list(api, request, actor_fixture, nrb_electrical_ticket):
    actor = request.getfixturevalue(actor_fixture)
    api.force_authenticate(actor)
    response = api.get(reverse("ticket-list"))
    assert response.status_code == 200
    ids = {row["id"] for row in response.json()["results"]}
    assert nrb_electrical_ticket.pk not in ids


def test_the_hod_assigns_a_ticket_at_their_campus_to_the_right_trade(
    api, nrb_hod, nrb_electrician, nrb_electrical_ticket
):
    """Every other assign test drives it as an HOS; the HOD may assign too."""
    response = factories.assign(api, nrb_hod, nrb_electrical_ticket, nrb_electrician)
    assert response.json()["jobs"][0]["ok"] is True
    nrb_electrical_ticket.refresh_from_db()
    assert nrb_electrical_ticket.assigned_to_id == nrb_electrician.pk


def test_assignable_technicians_list_is_narrowed_by_trade(
    api,
    nrb_hos,
    nrb_electrician,
    nrb_plumber,
    nrb,
    electrical,
):
    """The dropdown has to agree with `scoped_ticket_qs`: offering the plumber
    on an Electrical job produces a 400 the HOS cannot act on."""
    api.force_authenticate(nrb_hos)
    response = api.get(
        reverse("technician-list"),
        {"campus": nrb.pk, "trade": electrical.pk},
    )
    assert response.status_code == 200
    ids = {row["id"] for row in response.json()}
    assert ids == {nrb_electrician.pk}


def test_the_technician_list_never_reaches_another_campus(
    api,
    nrb_hos,
    msa,
    msa_electrician,
    electrical,
):
    """`?campus=` narrows what scope returned; it cannot reach past it."""
    api.force_authenticate(nrb_hos)
    response = api.get(
        reverse("technician-list"),
        {"campus": msa.pk, "trade": electrical.pk},
    )
    assert response.status_code == 200
    assert response.json() == []


def test_technician_with_a_second_trade_reaches_both(
    api,
    nrb,
    electrical,
    plumbing,
    nrb_electrical_ticket,
    nrb_plumbing_ticket,
):
    """The positive case for multi-trade technicians — scope narrows, it does
    not simply deny."""
    tech = factories.make_technician("multi", nrb, [electrical, plumbing])
    api.force_authenticate(tech)
    for ticket in (nrb_electrical_ticket, nrb_plumbing_ticket):
        response = api.get(reverse("ticket-detail", args=[ticket.pk]))
        assert response.status_code == 200


def test_each_technician_carries_every_live_job_they_hold_however_old(
    api, nrb_hos, nrb_electrician, requester, nrb, electrical, priorities
):
    """The Technicians page and the assign menu read one load, not one raised in a recent window."""
    for status in ("assigned", "in_progress", "pending", "resolved"):
        factories.make_ticket(requester, nrb, electrical, assigned_to=nrb_electrician, status=status)
    old = factories.make_ticket(requester, nrb, electrical, assigned_to=nrb_electrician, status="in_progress")
    Ticket.objects.filter(pk=old.pk).update(created_at=timezone.now() - timedelta(days=200))
    api.force_authenticate(nrb_hos)

    rows = api.get(reverse("technician-list")).json()

    assert {r["id"]: r["active"] for r in rows}[nrb_electrician.pk] == 4


def test_a_technician_s_load_counts_only_jobs_in_the_caller_s_scope(
    api, nrb_hos, nrb_electrician, requester, nrb, msa, electrical, priorities
):
    """A job they hold at another campus is not the HOS's to see, so not in the count either."""
    TechnicianTrade.objects.create(user=nrb_electrician, campus=msa, trade=electrical)
    factories.make_ticket(requester, nrb, electrical, assigned_to=nrb_electrician, status="in_progress")
    factories.make_ticket(requester, msa, electrical, assigned_to=nrb_electrician, status="in_progress")
    api.force_authenticate(nrb_hos)

    rows = api.get(reverse("technician-list")).json()

    assert {r["id"]: r["active"] for r in rows}[nrb_electrician.pk] == 1


def test_each_technician_carries_the_campus_their_post_covers(api, nrb_hos, nrb_electrician, nrb):
    """The Technicians page's Campus column and its search read it."""
    api.force_authenticate(nrb_hos)

    (row,) = [r for r in api.get(reverse("technician-list")).json() if r["id"] == nrb_electrician.pk]

    assert row["primary_campus_name"] == nrb.name


def test_escalated_filter_returns_only_tickets_above_the_technician(
    api,
    nrb_hos,
    nrb_electrical_ticket,
    nrb_plumbing_ticket,
):
    nrb_electrical_ticket.current_level = "hos"
    nrb_electrical_ticket.save(update_fields=["current_level"])

    api.force_authenticate(nrb_hos)
    body = api.get(reverse("ticket-list"), {"escalated": "1"}).json()

    assert [t["ticket_no"] for t in body["results"]] == [
        nrb_electrical_ticket.ticket_no
    ]
