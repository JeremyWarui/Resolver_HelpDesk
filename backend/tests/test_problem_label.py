"""A job's issue is named as its problem with its item ("Loose · Door handle") wherever it is shown."""

import pytest
from django.urls import reverse

from apps.analytics import metrics
from apps.analytics.export import _ticket_rows
from apps.notifications.models import Notification
from apps.notifications.notify import emit_ticket_created
from apps.org.catalogue import import_csv
from apps.org.models import ServiceItem
from apps.tickets.models import Ticket
from apps.tickets.lifecycle import rate_ticket

from . import factories
from .test_catalogue_import import HEADER, _raise, types  # noqa: F401  (fixture)
from .test_hotspots import _job

pytestmark = pytest.mark.django_db


@pytest.fixture
def two_leaks(types, plumbing, electrical, nrb, requester, priorities):  # noqa: F811
    """Two problems both called "Leaking", under different items, a job on each."""
    import_csv(HEADER + "P1,Plumbing,Shower,Leaking,Hostel,\nP2,Plumbing,Toilet,Leaking,Hostel,\n")
    jobs = [factories.make_ticket(requester, nrb, plumbing, service_item=p) for p in ServiceItem.objects.order_by("item__name")]
    return jobs


def test_a_ticket_names_its_issue_with_the_item(api, two_leaks, requester):
    api.force_authenticate(requester)
    rows = api.get(reverse("ticket-list"), {"mine": "1"}).json()["results"]
    assert sorted(r["service_item"] for r in rows) == ["Leaking · Shower", "Leaking · Toilet"]

    detail = api.get(reverse("ticket-detail", args=[two_leaks[0].pk])).json()
    assert detail["service_item"] == "Leaking · Shower"


def test_an_issue_from_before_the_catalogue_keeps_its_own_name(plumbing):
    assert ServiceItem.objects.create(trade=plumbing, name="Burst pipe").label == "Burst pipe"


def test_a_report_by_issue_tells_problems_of_the_same_name_apart(two_leaks):
    window = metrics.resolve_window({"days": "30"})
    labels = sorted(r["label"] for r in metrics.group(Ticket.objects.all(), window, ["service_item"]))
    assert labels == ["Leaking · Shower", "Leaking · Toilet"]


def test_searching_the_label_the_table_shows_finds_only_that_job(api, two_leaks, requester):
    api.force_authenticate(requester)
    found = api.get(reverse("ticket-list"), {"mine": "1", "search": "Leaking · Toilet"}).json()["results"]
    assert [r["ticket_no"] for r in found] == [two_leaks[1].ticket_no]

    by_item = api.get(reverse("ticket-list"), {"mine": "1", "search": "shower"}).json()["results"]
    assert [r["ticket_no"] for r in by_item] == [two_leaks[0].ticket_no]


def test_a_rating_names_the_issue_with_the_item(api, two_leaks, requester, nrb_hos):
    job = two_leaks[1]
    job.status = "resolved"
    job.save()
    rate_ticket(job, requester, 4, "")
    api.force_authenticate(nrb_hos)
    [row] = api.get(reverse("ticket-feedback-list")).json()["results"]
    assert row["service_item"] == "Leaking · Toilet"


def test_a_new_request_message_names_the_issue_with_the_item(two_leaks, nrb_hos):
    emit_ticket_created(two_leaks[1])
    assert Notification.objects.get(user=nrb_hos).title == "New request: Leaking · Toilet"


def test_the_report_downloads_name_the_issue_with_the_item(two_leaks):
    rows = _ticket_rows(Ticket.objects.all(), metrics.resolve_window({"days": "30"}))
    assert sorted(r["service"] for r in rows) == ["Leaking · Shower", "Leaking · Toilet"]


def test_a_recurring_case_names_the_issue_with_the_item(api, manager, two_leaks, requester, nrb, plumbing):
    shower = two_leaks[0].service_item
    for days in (70, 30, 2):
        _job(requester, nrb, plumbing, days_ago=days, place="Room 12", item=shower)
    api.force_authenticate(manager)
    [case] = api.get(reverse("analytics:hotspots"), {"days": 30}).json()["cases"]
    assert case["issue"] == "Leaking · Shower"


def test_a_problem_not_offered_at_the_place_is_refused_by_its_label(api, two_leaks, requester, nrb):
    refused = _raise(api, requester, two_leaks[1].service_item, factories.make_facility(nrb))
    assert refused.status_code == 400 and "Leaking · Toilet is not offered" in str(refused.json())
