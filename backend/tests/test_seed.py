"""The demo data `seed` writes follows the same routing rules as the API."""

import io
import os
from unittest import mock

import pytest
from django.core.management import call_command
from django.test import override_settings
from django.db.models import F

from apps.tickets.models import Ticket
from tests import factories

SEED_PASSWORD = factories.a_password()

pytestmark = pytest.mark.django_db


@pytest.fixture(scope="module")
def seeded(django_db_setup, django_db_blocker, tmp_path_factory):
    """Seed once for the module; every test reads the same demo data, then it goes."""
    media = tmp_path_factory.mktemp("media")
    seed_env = {"SEED_DEFAULT_PASSWORD": SEED_PASSWORD}
    with django_db_blocker.unblock(), override_settings(MEDIA_ROOT=str(media)), \
            mock.patch.dict(os.environ, seed_env):
        call_command("seed", stdout=io.StringIO())
    yield
    with django_db_blocker.unblock():
        call_command("flush", interactive=False, stdout=io.StringIO())


def test_every_seeded_account_signs_in_with_the_seed_password(seeded):
    from django.contrib.auth import get_user_model

    users = get_user_model().objects.all()
    assert users.count() > 40
    for user in users:
        assert user.check_password(SEED_PASSWORD), user.email
        assert not user.check_password("wrong-password"), user.email


def test_every_demo_ticket_is_at_its_requesters_own_campus(seeded):
    tickets = Ticket.objects.all()

    assert not tickets.exclude(requester_campus=F("raised_by__campus")).exists()
    assert not tickets.exclude(facility__campus=F("requester_campus")).exists()
    assert not tickets.exclude(ticket_no__contains=F("requester_campus__code")).exists()


def test_every_rated_demo_ticket_is_closed(seeded):
    rated = Ticket.objects.filter(rated_at__isnull=False)
    assert rated.exists()
    assert set(rated.values_list("status", flat=True)) == {"closed"}
