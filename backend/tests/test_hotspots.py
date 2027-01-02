"""Buildings and repeats: the busiest buildings, what comes back, and the grid."""

import pytest
from django.urls import reverse

from apps.analytics import metrics
from apps.tickets.models import Ticket

from . import factories

pytestmark = pytest.mark.django_db

HOTSPOTS = "analytics:hotspots"


def _page(api, user, **params):
    api.force_authenticate(user)
    response = api.get(reverse(HOTSPOTS), {"days": 30, **params})
    assert response.status_code == 200, response.content
    return response.json()


def test_a_repeat_is_the_same_issue_at_the_same_place_within_90_days(requester, nrb, plumbing, priorities):
    tap = factories.make_service_item(plumbing, "Leaking tap")
    factories.make_job_at(requester, nrb, plumbing, days_ago=40, place="Room 12", item=tap)
    again = factories.make_job_at(requester, nrb, plumbing, days_ago=5, place=" room  12", item=tap)  # one place, written differently
    factories.make_job_at(requester, nrb, plumbing, days_ago=4, place="Room 14", item=tap)
    factories.make_job_at(requester, nrb, plumbing, days_ago=3, place="Room 12")
    window = metrics.resolve_window({"days": "30"})

    found = metrics.repeats(Ticket.objects.all(), window, 3)

    assert found["by_facility"] == {again.facility_id: 1}


def test_the_page_names_the_busiest_building_the_most_reported_issue_and_what_repeats(
    api, manager, requester, msa_requester, nrb, msa, plumbing, electrical, priorities
):
    hostel = factories.make_facility(nrb, "Mekatilili", factories.make_facility_type("hostel", "Hostel"))
    tap = factories.make_service_item(plumbing, "Leaking tap")
    for days in (20, 10, 2):
        factories.make_job_at(requester, nrb, plumbing, days_ago=days, facility=hostel, place="Room 1", item=tap)
    factories.make_job_at(msa_requester, msa, plumbing, item=tap)
    factories.make_job_at(requester, nrb, electrical)

    page = _page(api, manager)

    assert page["busiest"] == {"name": "Mekatilili", "campus": "Nairobi", "count": 3}
    assert page["most_reported"] == {"name": "Leaking tap", "count": 4}
    assert (page["with_repeats"], page["with_tickets"]) == (1, 3)
    assert page["buildings"][0] == {
        "id": hostel.pk, "name": "Mekatilili", "campus": "Nairobi", "tickets": 3,
        "top_issue": {"name": "Leaking tap", "count": 3},
    }
    assert page["repeats"] == [{
        "facility": hostel.pk, "building": "Mekatilili", "campus": "Nairobi",
        "trade_id": plumbing.pk, "trade": "Plumbing", "count": 3,
    }]


def test_a_campus_narrows_the_page(api, manager, requester, msa_requester, nrb, msa, plumbing, priorities):
    factories.make_job_at(requester, nrb, plumbing)
    factories.make_job_at(msa_requester, msa, plumbing)

    assert _page(api, manager, campus=msa.pk)["with_tickets"] == 1
