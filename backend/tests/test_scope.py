"""Scope boundaries — what each role may read.

Technician scope is the only two-dimensional one (campus AND trade), and the
dimensions fail differently: a wrong-trade leak only shows up in a suite with
more than one trade. Both are asserted again through the API in
`test_ticket_action_scope.py`.
"""

import pytest
from django.urls import reverse

from apps.accounts.models import TechnicianTrade
from apps.tickets.models import Ticket
from apps.tickets.scope import reporting_ticket_qs, scoped_ticket_qs
from tests import factories

pytestmark = pytest.mark.django_db


def visible(user, role):
    return set(scoped_ticket_qs(user, role).values_list("id", flat=True))


def test_technician_sees_own_campus_and_trade_only(
    nrb_electrician, nrb_electrical_ticket, msa_electrical_ticket, nrb_plumbing_ticket
):
    """Not the same trade at another campus, nor another trade at their own."""
    assert visible(nrb_electrician, "technician") == {nrb_electrical_ticket.id}


def test_multi_campus_technician_sees_only_assigned_pairs(
    nrb,
    msa,
    electrical,
    plumbing,
    nrb_electrical_ticket,
    nrb_plumbing_ticket,
    msa_electrical_ticket,
    requester,
    msa_requester,
):
    """The regression a naive two-`__in` filter would let through: a technician
    holding Electrical at Nairobi and Plumbing at Mombasa must not see the
    Nairobi plumbing ticket.
    """
    tech = factories.make_technician("roving", nrb, [electrical])
    factories.link_technician(tech, msa, plumbing)

    msa_plumbing_ticket = factories.make_ticket(msa_requester, msa, plumbing)

    assert visible(tech, "technician") == {
        nrb_electrical_ticket.id,
        msa_plumbing_ticket.id,
    }


def test_removing_a_trade_link_revokes_access(
    nrb_electrician,
    nrb_electrical_ticket,
    nrb,
    electrical,
):
    TechnicianTrade.objects.filter(
        user=nrb_electrician, campus=nrb, trade=electrical
    ).delete()
    assert visible(nrb_electrician, "technician") == set()


@pytest.mark.parametrize("role", ["hos", "hod"])
def test_a_supervisor_sees_every_trade_at_their_own_campus_only(
    request, role, nrb_electrical_ticket, nrb_plumbing_ticket, msa_electrical_ticket
):
    user = request.getfixturevalue(f"nrb_{role}")
    assert visible(user, role) == {nrb_electrical_ticket.id, nrb_plumbing_ticket.id}


def test_manager_opens_no_ticket_but_reports_on_every_campus(
    manager,
    nrb_electrical_ticket,
    msa_electrical_ticket,
):
    assert visible(manager, "manager") == set()
    reported = set(reporting_ticket_qs(manager, "manager").values_list("id", flat=True))
    assert reported == {nrb_electrical_ticket.id, msa_electrical_ticket.id}


def test_a_technician_reports_on_their_own_jobs_not_their_whole_trade(
    nrb, electrical, nrb_electrician, requester, priorities
):
    colleague = factories.make_technician("elec_two", nrb, [electrical])
    mine = factories.make_ticket(requester, nrb, electrical, assigned_to=nrb_electrician)
    theirs = factories.make_ticket(requester, nrb, electrical, assigned_to=colleague)

    assert {mine.id, theirs.id} <= visible(nrb_electrician, "technician")
    reported = set(
        reporting_ticket_qs(nrb_electrician, "technician").values_list("id", flat=True)
    )
    assert reported == {mine.id}


@pytest.mark.parametrize("role", ["admin", "hos", "hod", "user"])
def test_every_other_role_reports_on_exactly_what_it_can_open(
    request, role, nrb_electrical_ticket, msa_electrical_ticket, nrb_plumbing_ticket
):
    user = {
        "admin": "admin_user",
        "hos": "nrb_hos",
        "hod": "nrb_hod",
        "user": "requester",
    }[role]
    user = request.getfixturevalue(user)
    reported = set(reporting_ticket_qs(user, role).values_list("id", flat=True))
    assert reported == visible(user, role)


def test_requester_sees_only_own_tickets(
    requester,
    msa_requester,
    nrb_electrical_ticket,
    msa_electrical_ticket,
):
    assert visible(requester, "user") == {nrb_electrical_ticket.id}


def test_admin_sees_everything(
    admin_user,
    nrb_electrical_ticket,
    msa_electrical_ticket,
):
    assert visible(admin_user, "admin") == {
        nrb_electrical_ticket.id,
        msa_electrical_ticket.id,
    }


@pytest.mark.parametrize("role", [None, "", "superuser", "hos_assistant"])
def test_unknown_role_sees_nothing(role, requester, nrb_electrical_ticket):
    """Fail closed — an unrecognised role claim must not fall through to a
    permissive branch."""
    assert visible(requester, role) == set()


def _listed(api, user, **params):
    api.force_authenticate(user)
    response = api.get(reverse("ticket-list"), params)
    assert response.status_code == 200, response.json()
    return {row["id"] for row in response.json()["results"]}


@pytest.mark.parametrize("params", [{"trade": "electrical"}, {"status": "active"}, {"escalated": "1"}])
def test_a_filter_narrows_scope_and_never_widens_it(
    api, nrb_hos, requester, nrb, electrical, plumbing, nrb_electrical_ticket, msa_electrical_ticket, params
):
    """Both electrical tickets match each filter and only the one in scope is listed; the
    Nairobi plumbing job, closed and never escalated, matches none of them."""
    Ticket.objects.update(current_level="hod")
    factories.make_ticket(requester, nrb, plumbing, status="closed")
    params = {k: electrical.pk if v == "electrical" else v for k, v in params.items()}

    assert _listed(api, nrb_hos, **params) == {nrb_electrical_ticket.id}


def test_waiting_lists_what_waits_for_the_supervisor_asking_and_nothing_for_anyone_else(
    api, nrb_hos, nrb_hod, admin_user, requester, nrb, electrical, msa_electrical_ticket
):
    """The HOS answers for jobs nobody has and those at the HOS level, the HOD for those at the HOD level."""
    unassigned = factories.make_ticket(requester, nrb, electrical)
    with_hos = factories.make_ticket(requester, nrb, electrical, status="in_progress")
    with_hod = factories.make_ticket(requester, nrb, electrical, status="pending")
    factories.make_ticket(requester, nrb, electrical, status="in_progress")
    done = factories.make_ticket(requester, nrb, electrical, status="closed")
    Ticket.objects.filter(pk__in=[with_hos.pk, done.pk]).update(current_level="hos")
    Ticket.objects.filter(pk=with_hod.pk).update(current_level="hod")
    # Another campus's unassigned job is never the Nairobi HOS's.
    assert msa_electrical_ticket.status == "open"

    assert _listed(api, nrb_hos, waiting="1") == {unassigned.id, with_hos.id}
    assert _listed(api, nrb_hod, waiting="1") == {with_hod.id}
    assert _listed(api, admin_user, waiting="1") == set()


def test_trade_filter_outside_scope_returns_nothing_not_everything(
    api,
    nrb_electrician,
    plumbing,
    nrb_electrical_ticket,
    nrb_plumbing_ticket,
):
    """An electrician asking for plumbing gets an empty list — never the
    unfiltered set, which is what a filter applied before scoping would give."""
    assert _listed(api, nrb_electrician, trade=plumbing.pk) == set()


def test_filter_options_offer_only_trades_the_caller_can_see(
    api,
    nrb_electrician,
    nrb_electrical_ticket,
    nrb_plumbing_ticket,
):
    """The dropdown is built from the caller's own rows, so it cannot advertise
    a trade whose tickets they would then be refused."""

    api.force_authenticate(nrb_electrician)
    options = api.get(reverse("ticket-filter-options")).json()
    assert [row["name"] for row in options["trades"]] == ["Electrical"]


def test_status_active_lists_live_work_only_and_still_narrows(
    api, requester, nrb, electrical, priorities, nrb_hos
):
    by_status = {}
    for status in ("open", "assigned", "in_progress", "pending", "resolved", "closed"):
        ticket = factories.make_ticket(requester, nrb, electrical)
        Ticket.objects.filter(pk=ticket.pk).update(**factories.at_status(status))
        by_status[status] = ticket.pk
    api.force_authenticate(nrb_hos)

    ids = {t["id"] for t in api.get(reverse("ticket-list"), {"status": "active", "page_size": 100}).json()["results"]}

    assert ids == {by_status[s] for s in ("open", "assigned", "in_progress", "pending")}
