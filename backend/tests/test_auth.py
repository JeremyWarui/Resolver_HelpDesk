"""Login, refresh, and the single role each user carries.

Each user holds exactly one role, with no switching. These hold that in place,
because a scope hole that comes back quietly fails nothing.
"""

import pytest
from rest_framework_simplejwt.tokens import AccessToken

from apps.accounts.models import RoleAssignment
from apps.accounts.posts import assign_role
from apps.accounts.views import LOCKED_OUT, LOGIN_TRIES, REFRESH_COOKIE, WRONG_LOGIN
from apps.common.roles import resolve_role
from tests import factories

pytestmark = pytest.mark.django_db


LOGIN = "/api/v1/auth/login/"
ME = "/api/v1/auth/me/"
REFRESH = "/api/v1/auth/refresh/"
LOGOUT = "/api/v1/auth/logout/"


def test_login_returns_a_token_and_the_users_role(api, nrb_hos):
    response = api.post(
        LOGIN, {"email": "nrb_hos@example.test", "password": "pw"}, format="json"
    )
    assert response.status_code == 200, response.json()
    body = response.json()
    assert body["accessToken"]
    assert body["user"]["role"] == "hos"


@pytest.mark.parametrize("email", ["nrb_hos@example.test", "nobody@example.test"])
def test_a_refused_login_says_the_email_and_password_do_not_match(api, nrb_hos, email):
    response = api.post(LOGIN, {"email": email, "password": "wrong"}, format="json")
    assert response.status_code == 401
    assert response.json() == {"detail": WRONG_LOGIN}


def test_too_many_wrong_passwords_lock_that_address_alone_even_against_the_right_one(api, nrb_hos, nrb_electrician):
    for _ in range(LOGIN_TRIES):
        api.post(LOGIN, {"email": "nrb_hos@example.test", "password": "wrong"}, format="json")

    locked = api.post(LOGIN, {"email": "NRB_HOS@example.test", "password": "pw"}, format="json")
    assert (locked.status_code, locked.json()) == (429, {"detail": LOCKED_OUT})
    other = api.post(LOGIN, {"email": nrb_electrician.email, "password": "pw"}, format="json")
    assert other.status_code == 200


def test_a_sign_in_that_succeeds_clears_the_wrong_passwords_before_it(api, nrb_hos):
    for _ in range(LOGIN_TRIES - 1):
        api.post(LOGIN, {"email": "nrb_hos@example.test", "password": "wrong"}, format="json")
    assert api.post(LOGIN, {"email": "nrb_hos@example.test", "password": "pw"}, format="json").status_code == 200

    api.post(LOGIN, {"email": "nrb_hos@example.test", "password": "wrong"}, format="json")
    assert api.post(LOGIN, {"email": "nrb_hos@example.test", "password": "pw"}, format="json").status_code == 200


def test_me_reports_the_current_role(api, nrb_electrician):
    api.force_authenticate(nrb_electrician)
    response = api.get(ME)
    assert response.status_code == 200
    assert response.json()["role"] == "technician"


def test_a_user_can_hold_only_one_role(nrb_electrician, nrb):
    """OneToOne — the database refuses a second row rather than leaving two
    assignments for the scope code to pick between."""
    from django.db import IntegrityError, transaction

    with pytest.raises(IntegrityError), transaction.atomic():
        RoleAssignment.objects.create(
            user=nrb_electrician, role="hos", campus=nrb
        )


def test_a_user_with_no_assignment_has_no_role(db, nrb):
    roleless = factories.make_user("roleless", campus=nrb)

    class Request:
        auth = None
        user = roleless

    assert resolve_role(Request()) is None


def _login(api, user, password="pw"):
    """Sign in over the wire, so the refresh cookie lands in the client's jar."""
    response = api.post(
        LOGIN, {"email": user.email, "password": password}, format="json"
    )
    assert response.status_code == 200, response.json()
    return response


def test_refresh_issues_a_usable_access_token(api, nrb_hos):
    _login(api, nrb_hos)

    response = api.post(REFRESH)
    assert response.status_code == 200, response.json()
    assert response.json()["role"] == "hos"

    api.credentials(HTTP_AUTHORIZATION=f"Bearer {response.json()['accessToken']}")
    assert api.get(ME).json()["role"] == "hos"


def test_refresh_reports_the_role_the_database_now_holds(api, requester, nrb):
    """Claims are re-read from the database rather than copied forward, so a
    promotion lands on the next silent refresh instead of at the next login."""
    _login(api, requester)
    assign_role(requester, "hos", campus=nrb)

    body = api.post(REFRESH).json()
    assert body["role"] == "hos"
    assert AccessToken(body["accessToken"])["role"] == "hos"


def test_refresh_reports_null_for_an_account_holding_no_post(api, nrb):
    """An account with no role refreshes as null, which `reconcileRole` reads as `user`."""
    newcomer = factories.make_user("newcomer", campus=nrb)
    assert not RoleAssignment.objects.filter(user=newcomer).exists()
    _login(api, newcomer)

    assert api.post(REFRESH).json()["role"] is None


def test_logging_out_blacklists_the_refresh_token(api, nrb_hos):
    _login(api, nrb_hos)
    token = api.cookies[REFRESH_COOKIE].value
    api.force_authenticate(nrb_hos)

    assert api.post(LOGOUT).status_code == 204

    # Logout clears the cookie too, so replay the value to prove the token is
    # dead rather than merely forgotten by this client.
    api.force_authenticate(None)
    api.cookies[REFRESH_COOKIE] = token
    assert api.post(REFRESH).status_code == 401


def _assign_role(api, user, **scope):
    return api.post(
        f"/api/v1/users/{user.id}/role-assignments/",
        {"role": scope.pop("role"), **scope},
        format="json",
    )


def test_admin_can_promote_a_requester_to_hos(
    api,
    admin_user,
    requester,
    nrb,
):
    api.force_authenticate(admin_user)
    response = _assign_role(
        api,
        requester,
        role="hos",
        campus_id=nrb.id,
    )

    assert response.status_code == 204, response.content
    ra = RoleAssignment.objects.get(user=requester)
    assert ra.role == "hos"
    assert ra.campus_id == nrb.id


def test_taking_a_held_post_answers_with_who_it_displaced(api, admin_user, requester, nrb, nrb_hos):
    api.force_authenticate(admin_user)

    response = _assign_role(api, requester, role="hos", campus_id=nrb.id)

    assert response.status_code == 200
    assert set(response.json()) == {"displaced"}
    assert response.json()["displaced"]["id"] == nrb_hos.pk


def test_only_an_admin_may_assign_a_role(api, nrb_hos, requester, nrb):
    """An HOS promoting people would be an escalation path around the org chart."""
    api.force_authenticate(nrb_hos)
    response = _assign_role(
        api, requester, role="hos", campus_id=nrb.id
    )
    assert response.status_code == 403
    assert RoleAssignment.objects.get(user=requester).role == "user"
