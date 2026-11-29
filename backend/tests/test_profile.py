"""An account's own profile: its phone, and changing its password."""

import pytest
from django.core.cache import cache
from django.urls import reverse

pytestmark = pytest.mark.django_db

ME = reverse("auth-me")
PASSWORD = reverse("auth-password-change")
CURRENT = "the-old-passphrase-1"


@pytest.fixture(autouse=True)
def _fresh_throttles():
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def signed_in(api, requester):
    requester.set_password(CURRENT)
    requester.save()
    api.force_authenticate(requester)
    return requester


def test_the_phone_is_stored_dialable_and_read_back_on_me(api, signed_in):
    response = api.patch(ME, {"phone": "0712 345 678"}, format="json")

    assert response.status_code == 200
    assert response.data["phone"] == "+254712345678"
    signed_in.refresh_from_db()
    assert signed_in.phone == "+254712345678"
    assert api.get(ME).data["phone"] == "+254712345678"


def test_a_blank_phone_clears_it(api, signed_in):
    signed_in.phone = "+254712345678"
    signed_in.save()

    assert api.patch(ME, {"phone": ""}, format="json").data["phone"] == ""


def test_a_number_that_is_not_kenyan_is_refused(api, signed_in):
    response = api.patch(ME, {"phone": "12345"}, format="json")

    assert response.status_code == 400
    assert "phone" in response.data
    signed_in.refresh_from_db()
    assert signed_in.phone == ""


@pytest.mark.parametrize("field", ["first_name", "email", "campus", "role"])
def test_nothing_but_the_phone_can_be_changed_by_its_owner(api, signed_in, field):
    before = (signed_in.first_name, signed_in.email, signed_in.campus_id)

    response = api.patch(ME, {field: "something else", "phone": "0712345678"}, format="json")

    assert response.status_code == 400
    signed_in.refresh_from_db()
    assert (signed_in.first_name, signed_in.email, signed_in.campus_id) == before
    assert signed_in.phone == ""


def test_the_phone_is_only_on_the_accounts_own_object(api, admin_user, signed_in):
    signed_in.phone = "+254712345678"
    signed_in.save()
    api.force_authenticate(admin_user)

    rows = api.get(reverse("user-list")).data
    rows = rows["results"] if isinstance(rows, dict) else rows
    assert all("phone" not in row for row in rows)


def test_signing_out_of_nothing_cannot_patch_a_phone(api):
    assert api.patch(ME, {"phone": "0712345678"}, format="json").status_code == 401


def test_the_password_changes_given_the_current_one(api, signed_in):
    response = api.post(PASSWORD, {"current_password": CURRENT, "new_password": "a-sturdy-new-passphrase-42"}, format="json")

    assert response.status_code == 200
    signed_in.refresh_from_db()
    assert signed_in.check_password("a-sturdy-new-passphrase-42")


def test_a_change_ends_every_other_session_and_this_device_gets_a_new_one(requester):
    from rest_framework.test import APIClient

    requester.set_password(CURRENT)
    requester.save()
    login = {"email": requester.email, "password": CURRENT}
    here, elsewhere = APIClient(), APIClient()
    elsewhere_access = elsewhere.post("/api/v1/auth/login/", login, format="json").data["accessToken"]
    here_access = here.post("/api/v1/auth/login/", login, format="json").data["accessToken"]

    here.credentials(HTTP_AUTHORIZATION=f"Bearer {here_access}")
    changed = here.post(PASSWORD, {"current_password": CURRENT, "new_password": "a-sturdy-new-passphrase-42"}, format="json")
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
    response = api.post(PASSWORD, {"current_password": "not-it-at-all", "new_password": "a-sturdy-new-passphrase-42"}, format="json")

    assert response.status_code == 400
    assert "current_password" in response.data
    signed_in.refresh_from_db()
    assert signed_in.check_password(CURRENT)


def test_a_new_password_under_ten_characters_is_refused(api, signed_in):
    response = api.post(PASSWORD, {"current_password": CURRENT, "new_password": "short9xyz"}, format="json")

    assert response.status_code == 400
    assert "new_password" in response.data
    signed_in.refresh_from_db()
    assert signed_in.check_password(CURRENT)


def test_guessing_at_the_current_password_is_throttled(api, signed_in):
    codes = [
        api.post(PASSWORD, {"current_password": f"guess-{i}", "new_password": "a-sturdy-new-passphrase-42"}, format="json").status_code
        for i in range(11)
    ]

    assert codes[:10] == [400] * 10
    assert codes[10] == 429
