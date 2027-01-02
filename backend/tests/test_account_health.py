"""Accounts that need fixing, and deactivation in place of delete."""

import pytest
from django.urls import reverse
from django.utils import timezone

from apps.accounts.models import CustomUser, RoleAssignment, TechnicianTrade
from apps.accounts.scope import post_holder
from apps.accounts.views import TURNED_OFF, WRONG_LOGIN
from tests import factories

pytestmark = pytest.mark.django_db

LOGIN = "/api/v1/auth/login/"
ME = "/api/v1/auth/me/"
USERS = reverse("user-list")


def _deactivate(api, actor, user):
    api.force_authenticate(actor)
    return api.post(reverse("user-deactivate", args=[user.pk]))


def _row(api, admin_user, user):
    api.force_authenticate(admin_user)
    return next(r for r in api.get(USERS).json()["results"] if r["id"] == user.pk)


# ─── What needs fixing ──────────────────────────────────────────────────────


def test_a_technician_holding_no_trade_needs_fixing(api, admin_user, nrb, nrb_electrician):
    TechnicianTrade.objects.filter(user=nrb_electrician).delete()

    assert [p["code"] for p in _row(api, admin_user, nrb_electrician)["problems"]] == ["technician_without_trade"]


def test_a_working_account_has_no_problems(api, admin_user, nrb_electrician, requester):
    assert _row(api, admin_user, nrb_electrician)["problems"] == []
    assert _row(api, admin_user, requester)["problems"] == []


# ─── Deactivate, never delete ───────────────────────────────────────────────


def test_an_account_cannot_be_deleted(api, admin_user, requester):
    api.force_authenticate(admin_user)

    assert api.delete(reverse("user-detail", args=[requester.pk])).status_code == 405
    assert CustomUser.objects.filter(pk=requester.pk).exists()


@pytest.mark.parametrize("who", ["manager", "nrb_hos", "nrb_hod", "nrb_electrician", "requester"])
def test_only_the_admin_deactivates(api, request, requester, who):
    response = _deactivate(api, request.getfixturevalue(who), requester)

    assert response.status_code == 403
    requester.refresh_from_db()
    assert requester.is_active


def test_a_deactivated_person_cannot_sign_in_or_use_a_token_they_hold(api, admin_user, requester):
    from rest_framework_simplejwt.tokens import AccessToken

    token = str(AccessToken.for_user(requester))
    response = _deactivate(api, admin_user, requester)

    assert response.status_code == 200 and response.json()["is_active"] is False
    api.force_authenticate(None)
    refused = api.post(LOGIN, {"email": requester.email, "password": "pw"}, format="json")
    assert (refused.status_code, refused.json()) == (401, {"detail": TURNED_OFF})
    # Without the password, a turned-off account reads like any wrong sign-in.
    guessed = api.post(LOGIN, {"email": requester.email, "password": "guess"}, format="json")
    assert guessed.json() == {"detail": WRONG_LOGIN}
    api.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
    assert api.get(ME).status_code == 401


def test_a_deactivated_post_holder_leaves_the_post_vacant(api, admin_user, nrb, nrb_hos):
    assert post_holder("hos", campus=nrb) == nrb_hos

    _deactivate(api, admin_user, nrb_hos)

    assert post_holder("hos", campus=nrb) is None
    assert RoleAssignment.objects.filter(user=nrb_hos, role="hos").exists()


def test_escalation_skips_a_deactivated_hos_to_the_hod(
    api, admin_user, nrb_hos, nrb_hod, nrb_electrical_ticket
):
    factories.age_past(nrb_electrical_ticket, "escalate_to_hos_minutes")
    _deactivate(api, admin_user, nrb_hos)

    assert factories.escalate(nrb_electrical_ticket, timezone.now()) is True
    assert nrb_electrical_ticket.current_level == "hod"


def test_reactivating_restores_sign_in_and_the_post(api, admin_user, nrb, nrb_hos):
    _deactivate(api, admin_user, nrb_hos)
    api.force_authenticate(admin_user)

    response = api.post(reverse("user-reactivate", args=[nrb_hos.pk]))

    assert response.status_code == 200 and response.json()["is_active"] is True
    assert post_holder("hos", campus=nrb) == nrb_hos
    api.force_authenticate(None)
    assert api.post(LOGIN, {"email": nrb_hos.email, "password": "pw"}, format="json").status_code == 200


# ─── Everywhere a deactivated person stops counting ─────────────────────────


def test_a_deactivated_person_cannot_refresh_a_session(api, requester):
    response = api.post(LOGIN, {"email": requester.email, "password": "pw"}, format="json")
    assert response.status_code == 200
    # Deactivated behind the client's back, so its refresh cookie is still in the jar.
    CustomUser.objects.filter(pk=requester.pk).update(is_active=False)

    response = api.post("/api/v1/auth/refresh/")

    assert response.status_code == 401
    assert response.json()["detail"] == "Invalid or expired refresh token."


def test_a_deactivated_technician_cannot_be_assigned(api, admin_user, nrb_hos, nrb_electrician, nrb_electrical_ticket):
    _deactivate(api, admin_user, nrb_electrician)

    response = factories.assign(api, nrb_hos, nrb_electrical_ticket, nrb_electrician)

    assert response.status_code == 400
    assert "jobs" in response.json()
    nrb_electrical_ticket.refresh_from_db()
    assert nrb_electrical_ticket.assigned_to_id is None
