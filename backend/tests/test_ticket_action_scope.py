"""IDOR guard — every `/tickets/{pk}/...` sub-endpoint must fail closed.

An out-of-scope ticket returns **403, not 404 and not an empty list**.
`nrb_plumber` is out of scope by trade alone, which is the
boundary the other actors here cannot see.
"""


import pytest
from django.urls import reverse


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


def test_only_the_desk_roles_read_a_technicians_phone(api, nrb_hos, requester, nrb_electrician):
    type(nrb_electrician).objects.filter(pk=nrb_electrician.pk).update(phone="+254712345678")

    def phones(user):
        api.force_authenticate(user)
        return {r["phone"] for r in api.get(reverse("technician-list")).json()}

    assert phones(nrb_hos) == {"+254712345678"}
    assert "+254712345678" not in phones(requester)
