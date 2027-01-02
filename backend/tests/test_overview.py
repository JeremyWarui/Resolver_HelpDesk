"""The Reports page: what each role's report is cut by, its period, and the campus it narrows to."""

from datetime import timedelta

import pytest
from django.urls import reverse
from django.utils import timezone

from apps.analytics import metrics
from apps.tickets.models import Ticket

from . import factories

pytestmark = pytest.mark.django_db

URL = "analytics:overview"


def _get(api, user, **params):
    api.force_authenticate(user)
    response = api.get(reverse(URL), {"days": 30, **params})
    assert response.status_code == 200, response.content[:300]
    return response.json()


@pytest.mark.parametrize("who, tables", [
    ("admin_user", {"trade", "campus"}), ("manager", {"trade", "campus"}),
    ("nrb_hod", {"trade", "technician"}), ("nrb_hos", {"trade", "technician"}),
    ("nrb_electrician", {"service_item"}),
])
def test_each_role_reads_its_own_tables(api, request, who, tables):
    """Only an HOS or HOD reads technicians by name, and a technician is never set beside another."""
    assert set(_get(api, request.getfixturevalue(who))["tables"]) == tables


def test_a_campus_narrows_every_figure(api, manager, requester, msa_requester, nrb, msa, electrical, priorities):
    factories.make_ticket(requester, nrb, electrical)
    held = factories.make_ticket(msa_requester, msa, electrical, status="pending", pending_reason="material_not_in_store")
    Ticket.objects.filter(pk=held.pk).update(paused_at=timezone.now())

    everywhere, here = _get(api, manager), _get(api, manager, campus=nrb.pk)

    assert (everywhere["totals"]["total"], everywhere["totals"]["on_hold"]) == (2, 1)
    assert (here["totals"]["total"], here["totals"]["on_hold"]) == (1, 0)
    assert sum(row["raised"] for row in here["trend"]["rows"]) == 1
    assert set(here["tables"]) == {"trade"}


def test_on_time_says_how_many_of_how_many_and_how_many_were_late(api, manager, requester, nrb, electrical, priorities):
    for hours in (-2, -1, 3):
        job = factories.age_ticket(factories.make_ticket(requester, nrb, electrical), days=2)
        due = timezone.now() - timedelta(days=1)
        Ticket.objects.filter(pk=job.pk).update(
            status="closed", resolution_due_at=due, resolved_at=due + timedelta(hours=hours))

    totals = _get(api, manager)["totals"]

    assert (totals["met"], totals["measurable"], totals["missed"], totals["resolution_sla_pct"]) == (2, 3, 1, 66.7)


def test_a_day_on_the_chart_is_a_kenyan_day(api, manager, nrb, electrical, requester, priorities):
    """01:00 in Nairobi is still the previous day in UTC; it counts on the day it is there."""
    nairobi_1am = metrics.last_days(3)["from"] + timedelta(hours=1)
    ticket = factories.make_ticket(requester, nrb, electrical)
    Ticket.objects.filter(pk=ticket.pk).update(created_at=nairobi_1am)

    rows = _get(api, manager, days=7)["trend"]["rows"]

    assert [r["start"] for r in rows if r["raised"]] == [nairobi_1am.date().isoformat()]
