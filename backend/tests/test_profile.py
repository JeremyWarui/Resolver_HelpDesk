"""An account's own profile: its phone, and changing its password."""

import pytest
from django.urls import reverse

from tests import factories

pytestmark = pytest.mark.django_db

ME = reverse("auth-me")
PASSWORD = reverse("auth-password-change")
CURRENT, NEW = factories.a_password(), factories.a_password()


@pytest.fixture
def signed_in(api, requester):
    requester.set_password(CURRENT)
    requester.save()
    api.force_authenticate(requester)
    return requester


@pytest.mark.parametrize("field", ["first_name", "email", "campus", "role"])
def test_nothing_but_the_phone_can_be_changed_by_its_owner(api, signed_in, field):
    before = (signed_in.first_name, signed_in.email, signed_in.campus_id)

    response = api.patch(ME, {field: "something else", "phone": "0712345678"}, format="json")

    assert response.status_code == 400
    signed_in.refresh_from_db()
    assert (signed_in.first_name, signed_in.email, signed_in.campus_id) == before
    assert signed_in.phone == ""


def test_a_change_ends_every_other_session_and_this_device_gets_a_new_one(requester):
    from rest_framework.test import APIClient

    requester.set_password(CURRENT)
    requester.save()
    login = {"email": requester.email, "password": CURRENT}
    here, elsewhere = APIClient(), APIClient()
    elsewhere_access = elsewhere.post("/api/v1/auth/login/", login, format="json").data["accessToken"]
    here_access = here.post("/api/v1/auth/login/", login, format="json").data["accessToken"]

    here.credentials(HTTP_AUTHORIZATION=f"Bearer {here_access}")
    changed = here.post(PASSWORD, {"current_password": CURRENT, "new_password": NEW}, format="json")
    assert changed.status_code == 200

    # The old tokens and the other device's refresh are dead.
    elsewhere.credentials(HTTP_AUTHORIZATION=f"Bearer {elsewhere_access}")
    assert elsewhere.get(ME).status_code == 401
    assert elsewhere.post("/api/v1/auth/refresh/", format="json").status_code == 401
    # The new access token, and this device's new refresh cookie, both work.
    here.credentials(HTTP_AUTHORIZATION=f"Bearer {changed.data['accessToken']}")
    assert here.get(ME).status_code == 200
    assert here.post("/api/v1/auth/refresh/", format="json").status_code == 200


def test_a_wrong_current_password_changes_nothing(api, signed_in):
    response = api.post(PASSWORD, {"current_password": f"not-{CURRENT}", "new_password": NEW}, format="json")

    assert response.status_code == 400
    assert "current_password" in response.data
    signed_in.refresh_from_db()
    assert signed_in.check_password(CURRENT)
