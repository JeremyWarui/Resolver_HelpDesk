"""Account writes that two people can make at once, and input sign-in must survive."""

import pytest
from django.db import IntegrityError, transaction

from apps.accounts.models import CustomUser, RoleAssignment
from tests import factories

pytestmark = pytest.mark.django_db


def test_the_database_holds_one_hos_per_campus(nrb, nrb_hos):
    other = factories.make_user("second.hos", campus=nrb)
    RoleAssignment.objects.filter(user=other).delete()

    with pytest.raises(IntegrityError), transaction.atomic():
        RoleAssignment.objects.create(user=other, role="hos", campus=nrb)


def test_the_database_holds_one_account_per_address_whatever_its_case(requester):
    with pytest.raises(IntegrityError), transaction.atomic():
        CustomUser.objects.create_user(username="copy", email=requester.email.upper())
