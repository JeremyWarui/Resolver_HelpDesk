"""`seed --tickets`: how big the demo is. Apart from test_seed, whose module shares one seeded database."""

import io
import os
from unittest import mock

import pytest
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import override_settings

from apps.tickets.models import Ticket
from tests import factories

SEED_PASSWORD = factories.a_password()

pytestmark = pytest.mark.django_db

ENV = {"SEED_DEFAULT_PASSWORD": SEED_PASSWORD}


def test_tickets_sets_exactly_how_many_demo_tickets_there_are(tmp_path):
    """The repeat faults count towards it, and every ticket is on a job card."""
    with override_settings(MEDIA_ROOT=str(tmp_path)), mock.patch.dict(os.environ, ENV):
        call_command("seed", "--tickets", "30", stdout=io.StringIO())

    assert Ticket.objects.count() == 30
    assert not Ticket.objects.filter(job_card__isnull=True).exists()


def test_tickets_below_the_repeat_faults_is_refused_before_anything_is_written():
    with mock.patch.dict(os.environ, ENV), pytest.raises(CommandError, match="at least"):
        call_command("seed", "--tickets", "5", stdout=io.StringIO())

    assert not Ticket.objects.exists()
