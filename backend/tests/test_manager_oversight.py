"""The manager reads the whole organisation and acts on no ticket.

The ticket list, any one job on it, the figures and the ratings cover every
campus. Acting on a ticket is refused, except one the manager raised themselves.
"""

import pytest
from django.urls import reverse


pytestmark = pytest.mark.django_db


def test_a_manager_lists_every_campuses_tickets(
    api, manager, nrb_electrical_ticket, msa_electrical_ticket
):
    api.force_authenticate(manager)
    rows = api.get(reverse("ticket-list")).json()["results"]
    assert {r["id"] for r in rows} == {nrb_electrical_ticket.pk, msa_electrical_ticket.pk}


def test_a_manager_reads_the_campus_registers_but_cannot_change_them(
    api, manager, nrb
):
    api.force_authenticate(manager)
    assert api.get(reverse("campus-list")).status_code == 200
    assert api.get(reverse("campus-roster")).status_code == 200
    assert api.post(
        reverse("campus-list"), {"name": "New", "code": "NEW"}, format="json"
    ).status_code == 403
    assert api.patch(
        reverse("campus-detail", args=[nrb.pk]), {"name": "X"}, format="json"
    ).status_code == 403


@pytest.mark.parametrize("role", ["nrb_hos", "nrb_electrician", "requester"])
def test_only_the_admin_and_manager_read_the_campus_registers(api, request, role):
    api.force_authenticate(request.getfixturevalue(role))
    assert api.get(reverse("campus-list")).status_code == 403
    assert api.get(reverse("campus-roster")).status_code == 403
