"""Resetting a forgotten password by an emailed link."""

import re

import pytest
from django.core import mail
from django.test import override_settings
from django.urls import reverse

from apps.accounts.models import CustomUser
from tests import factories

pytestmark = pytest.mark.django_db

REQUEST = reverse("auth-password-reset")
CONFIRM = reverse("auth-password-reset-confirm")
LOGIN = "/api/v1/auth/login/"
REFRESH = "/api/v1/auth/refresh/"
NEW = factories.a_password()


def _ask(api, email):
    return api.post(REQUEST, {"email": email}, format="json")


def _link(message):
    uid, token = re.search(r"/reset-password\?uid=([\w-]+)&token=([\w-]+)", message.body).groups()
    return uid, token


def _confirm(api, uid, token, password=NEW):
    return api.post(CONFIRM, {"uid": uid, "token": token, "password": password}, format="json")


def _signs_in(api, user, password):
    return api.post(LOGIN, {"email": user.email, "password": password}, format="json").status_code == 200


# ─── Asking for a link ──────────────────────────────────────────────────────


@override_settings(FRONTEND_URL="https://resolver.ksg.ac.ke")
def test_an_account_is_emailed_a_link_to_the_reset_page(api, requester):
    response = _ask(api, requester.email)

    assert response.status_code == 200
    assert len(mail.outbox) == 1
    assert mail.outbox[0].to == [requester.email]
    assert "https://resolver.ksg.ac.ke/reset-password?uid=" in mail.outbox[0].body
    assert "within 60 minutes" in mail.outbox[0].body


def test_an_unknown_address_gets_the_same_answer_and_no_email(api, requester):
    known = _ask(api, requester.email)
    unknown = _ask(api, "nobody@example.test")

    assert (unknown.status_code, unknown.json()) == (known.status_code, known.json())
    assert [m.to for m in mail.outbox] == [[requester.email]]


def test_a_deactivated_account_gets_no_link(api, requester):
    CustomUser.objects.filter(pk=requester.pk).update(is_active=False)

    response = _ask(api, requester.email)

    assert response.status_code == 200
    assert mail.outbox == []


# ─── Using the link ─────────────────────────────────────────────────────────


def test_the_link_sets_a_new_password(api, requester):
    _ask(api, requester.email)

    response = _confirm(api, *_link(mail.outbox[0]))

    assert response.status_code == 200
    assert _signs_in(api, requester, NEW)
    assert not _signs_in(api, requester, "pw")


def test_a_link_works_once(api, requester):
    _ask(api, requester.email)
    uid, token = _link(mail.outbox[0])
    _confirm(api, uid, token)

    response = _confirm(api, uid, token, password=factories.a_password())

    assert response.status_code == 400
    assert "expired or has already been used" in response.json()["token"][0]
    assert _signs_in(api, requester, NEW)


def test_an_expired_link_is_refused(api, requester):
    _ask(api, requester.email)
    uid, token = _link(mail.outbox[0])

    with override_settings(PASSWORD_RESET_TIMEOUT=-1):
        response = _confirm(api, uid, token)

    assert response.status_code == 400
    assert _signs_in(api, requester, "pw")


def test_a_reset_signs_the_account_out_everywhere(api, requester):
    assert api.post(LOGIN, {"email": requester.email, "password": "pw"}, format="json").status_code == 200
    _ask(api, requester.email)

    _confirm(api, *_link(mail.outbox[0]))

    # The cookie jar still holds the refresh token from before the reset.
    assert api.post(REFRESH).status_code == 401


# ─── Odd input, the rate limits, and old sessions ───────────────────────────


def test_one_network_address_is_limited_whatever_addresses_it_asks_for(api):
    answers = [_ask(api, f"person{n}@example.test").status_code for n in range(21)]

    assert answers[-1] == 429
