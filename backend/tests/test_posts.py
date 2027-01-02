"""`accounts.posts` is the only writer of who holds a post.

Granting a post grants the scope and losing it takes the scope away,
parametrised over the role table, so a new role fails here until it is wired
into `posts`.
"""

import pytest

from apps.accounts.models import CAMPUS_ROLES, RoleAssignment
from apps.accounts.posts import assign_role
from apps.accounts.scope import post_holder
from apps.tickets.scope import reporting_ticket_qs, scoped_ticket_qs
from tests import factories

pytestmark = pytest.mark.django_db


SUPERVISOR_ROLES = ("hos", "hod", "manager")


def _scope(role, campus):
    """What a supervisor role is scoped to: a campus, or nothing for a manager."""
    return {"campus": campus} if role in CAMPUS_ROLES else {}


def _holder(role, campus):
    """Who currently holds this post, asked the one way there is to ask."""
    holder = post_holder(role, **_scope(role, campus))
    return holder.pk if holder else None


@pytest.mark.parametrize("role", SUPERVISOR_ROLES)
def test_granting_a_post_grants_its_scope(role, nrb, nrb_electrical_ticket):
    """The label and the access come from the same row, so they cannot disagree."""
    user = factories.make_user(f"{role}_holder", campus=nrb)

    assign_role(user, role, **_scope(role, nrb))

    assert RoleAssignment.objects.get(user=user).role == role
    assert _holder(role, nrb) == user.pk
    assert (
        reporting_ticket_qs(user, role).filter(pk=nrb_electrical_ticket.pk).exists()
    )


@pytest.mark.parametrize("role", SUPERVISOR_ROLES)
def test_demotion_takes_the_scope_with_it(role, nrb, db):
    """Losing the role but keeping the access would leave a requester still
    reading a campus's tickets."""
    user = factories.make_user(f"{role}_holder", campus=nrb)
    assign_role(user, role, **_scope(role, nrb))

    assign_role(user, "user")

    assert RoleAssignment.objects.get(user=user).role == "user"
    assert _holder(role, nrb) is None
    assert not scoped_ticket_qs(user, role).exists()


@pytest.mark.parametrize("role", SUPERVISOR_ROLES)
def test_filling_a_post_demotes_the_incumbent(role, nrb, db):
    """One person holds a post, so filling it takes the role off the outgoing
    holder rather than leaving two.
    """
    outgoing = factories.make_user("outgoing", campus=nrb)
    incoming = factories.make_user("incoming", campus=nrb)
    assign_role(outgoing, role, **_scope(role, nrb))

    _, displaced = assign_role(incoming, role, **_scope(role, nrb))

    assert displaced == outgoing
    assert RoleAssignment.objects.get(user=outgoing).role == "user"
    assert RoleAssignment.objects.get(user=incoming).role == role
    assert _holder(role, nrb) == incoming.pk
    assert not scoped_ticket_qs(outgoing, role).exists()
