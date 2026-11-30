"""Facilities and recurring issues for management (M2): repeats, the busiest facilities, cases, and the grid."""

from datetime import timedelta

import pytest
from django.urls import reverse
from django.utils import timezone

from apps.analytics import metrics
from apps.tickets.models import Ticket

from . import factories

pytestmark = pytest.mark.django_db

HOTSPOTS = "analytics:hotspots"


def _job(requester, campus, trade, *, days_ago=3, hours=0, place="", facility=None, item=None, repaired=True):
    """A job raised `days_ago` days and `hours` hours ago at `facility` (the campus's block unless given), `place`
    inside it, and repaired an hour later unless `repaired` is False."""
    ticket = factories.make_ticket(
        requester, campus, trade, service_item=item, facility=facility or factories.make_facility(campus),
        location_detail=place,
    )
    raised = timezone.now() - timedelta(days=days_ago, hours=hours)
    fields = {"created_at": raised, "clock_started_at": raised}
    if repaired:
        fields |= {"status": "resolved", "resolved_at": raised + timedelta(hours=1)}
    Ticket.objects.filter(pk=ticket.pk).update(**fields)
    return ticket


def _page(api, user, **params):
    api.force_authenticate(user)
    response = api.get(reverse(HOTSPOTS), {"days": 30, **params})
    assert response.status_code == 200, response.content
    return response.json()


def test_the_tab_is_the_admins_and_the_managers_only(api, nrb_hos, nrb_hod, nrb_electrician, requester, manager, admin_user):
    for user in (nrb_hos, nrb_hod, nrb_electrician, requester):
        api.force_authenticate(user)
        assert api.get(reverse(HOTSPOTS)).status_code == 403
    for user in (manager, admin_user):
        api.force_authenticate(user)
        assert api.get(reverse(HOTSPOTS)).status_code == 200


def test_a_repeat_is_the_same_issue_at_the_same_place_within_90_days(requester, nrb, plumbing, priorities):
    tap = factories.make_service_item(plumbing, "Leaking tap")
    first = _job(requester, nrb, plumbing, days_ago=40, place="Room 12", item=tap)
    again = _job(requester, nrb, plumbing, days_ago=5, place=" room  12", item=tap)  # one place, written differently
    elsewhere = _job(requester, nrb, plumbing, days_ago=4, place="Room 14", item=tap)
    other_issue = _job(requester, nrb, plumbing, days_ago=3, place="Room 12")
    window = metrics.resolve_window({"days": "30"})

    found = metrics.repeats(Ticket.objects.all(), window, 3)

    assert found["ids"] == {again.pk}
    assert first.pk not in found["ids"] and elsewhere.pk not in found["ids"] and other_issue.pk not in found["ids"]
    assert found["by_facility"] == {again.facility_id: 1}


def test_a_job_more_than_90_days_after_the_last_is_no_repeat(requester, nrb, plumbing, priorities):
    _job(requester, nrb, plumbing, days_ago=120, place="Room 12")
    later = _job(requester, nrb, plumbing, days_ago=3, place="Room 12")
    window = metrics.resolve_window({"days": "30"})

    assert later.pk not in metrics.repeats(Ticket.objects.all(), window, 3)["ids"]


def test_three_at_one_place_within_90_days_is_a_case_with_its_span_and_suggestion(
    api, manager, requester, nrb, plumbing, priorities
):
    tap = factories.make_service_item(plumbing, "Leaking tap")
    for days in (70, 30, 2):
        _job(requester, nrb, plumbing, days_ago=days, place="Room 12", item=tap)

    page = _page(api, manager)

    assert page["cases"] == [{
        "facility": "Administration Block", "campus": "Nairobi", "location": "Room 12", "issue": "Leaking tap",
        "count": 3, "span": "3 times in 68 days", "note": "Suggested: plumbing overhaul.",
    }]
    assert page["cards"]["facilities_with_repeats"] == 1


def test_two_at_one_place_is_a_repeat_but_not_a_case(api, manager, requester, nrb, plumbing, priorities):
    _job(requester, nrb, plumbing, days_ago=20, place="Room 12")
    _job(requester, nrb, plumbing, days_ago=2, place="Room 12")

    page = _page(api, manager)

    assert page["cases"] == [] and page["cards"]["repeat_pct"] == 50


def test_the_cards_name_the_busiest_facility_and_most_frequent_issue(
    api, manager, requester, msa_requester, nrb, msa, plumbing, electrical, priorities
):
    hostel = factories.make_facility(nrb, "Mekatilili", factories.make_facility_type("hostel", "Hostel"))
    tap = factories.make_service_item(plumbing, "Leaking tap")
    for place in ("Room 1", "Room 2", "Room 3"):
        _job(requester, nrb, plumbing, facility=hostel, place=place, item=tap)
    _job(msa_requester, msa, plumbing, item=tap)
    _job(requester, nrb, electrical)

    cards = _page(api, manager)["cards"]

    assert cards["busiest"] == {"name": "Mekatilili", "campus": "Nairobi", "jobs": 3}
    assert cards["issue"] == {"name": "Leaking tap", "jobs": 4, "facilities": 2}
    assert (cards["facilities_with_jobs"], cards["facilities_with_repeats"], cards["repeat_pct"]) == (3, 0, 0)


def test_a_facility_row_has_its_type_top_issue_repeats_and_four_months(
    api, manager, requester, nrb, plumbing, priorities
):
    tap = factories.make_service_item(plumbing, "Leaking tap")
    for days in (20, 10, 2):
        _job(requester, nrb, plumbing, days_ago=days, place="Room 12", item=tap)
    _job(requester, nrb, plumbing, days_ago=5)

    (row,) = _page(api, manager)["facilities"]

    assert (row["name"], row["type"], row["campus"], row["jobs"]) == ("Administration Block", "Building", "Nairobi", 4)
    assert row["issue"] == {"name": "Leaking tap", "count": 3} and row["repeats"] == 2
    assert len(row["trend"]) == 4 and sum(row["trend"]) == 4


def test_the_grid_counts_jobs_by_kind_of_work_and_facility_type(api, manager, requester, nrb, plumbing, electrical, priorities):
    hostel = factories.make_facility(nrb, "Mekatilili", factories.make_facility_type("hostel", "Hostel"))
    _job(requester, nrb, plumbing, facility=hostel)
    _job(requester, nrb, plumbing, facility=hostel)
    _job(requester, nrb, electrical)

    grid = _page(api, manager)["grid"]

    # The busiest trade and type first.
    assert grid["types"] == ["Hostel", "Building"]
    assert grid["rows"] == [{"trade": "Plumbing", "jobs": {"Hostel": 2}}, {"trade": "Electrical", "jobs": {"Building": 1}}]


def test_a_trade_narrows_the_tab(api, manager, requester, nrb, plumbing, electrical, priorities):
    _job(requester, nrb, plumbing)
    _job(requester, nrb, electrical)

    assert _page(api, manager, trade=electrical.pk)["cards"]["issue"]["jobs"] == 1


def test_the_ticket_list_narrows_to_one_facility_and_never_past_scope(
    api, manager, nrb_hos, requester, msa_requester, nrb, msa, plumbing, priorities
):
    here = _job(requester, nrb, plumbing)
    there = _job(msa_requester, msa, plumbing)

    api.force_authenticate(manager)
    rows = api.get(reverse("ticket-list"), {"facility": here.facility_id}).json()["results"]
    assert [r["ticket_no"] for r in rows] == [here.ticket_no]
    for junk in ("abc", "9" * 20):
        assert api.get(reverse("ticket-list"), {"facility": junk}).json()["count"] == 0

    # An HOS at Nairobi asking for Mombasa's facility gets nothing: the filter narrows after scope.
    api.force_authenticate(nrb_hos)
    assert api.get(reverse("ticket-list"), {"facility": there.facility_id}).json()["count"] == 0


def test_the_management_downloads_carry_the_facilities(api, manager, requester, nrb, plumbing, priorities):
    from io import BytesIO

    from openpyxl import load_workbook

    for days in (70, 30, 2):
        _job(requester, nrb, plumbing, days_ago=days, place="Room 12")
    api.force_authenticate(manager)

    wb = load_workbook(BytesIO(api.get(reverse("analytics:export-management-xlsx"), {"days": 30}).content))

    assert [c.value for c in wb["5 Facilities"][2]][:4] == ["Administration Block", "Building", "Nairobi", 1]
    assert [c.value for c in wb["6 Same issue, same place"][2]][4:6] == [3, "3 times in 68 days"]
    summary = [[c for c in row if c is not None] for row in wb["1 Summary"].iter_rows(values_only=True)]
    assert ["Facilities with repeats", "1", "of 1 with any job"] in summary


def test_each_run_of_repeats_at_one_place_is_its_own_case(requester, nrb, plumbing, priorities):
    for days in (300, 290, 280, 40, 30, 20):
        _job(requester, nrb, plumbing, days_ago=days, place="Room 12")
    window = metrics.resolve_window({"days": "365"})

    cases = metrics.repeats(Ticket.objects.all(), window, 3)["cases"]

    assert [c["count"] for c in cases] == [3, 3]


def test_three_repairs_on_one_day_are_said_to_be_on_one_day(api, manager, requester, nrb, plumbing, priorities):
    # 08:00, 10:00 and 12:00 yesterday in Kenya, each repaired within the hour: one calendar day, whatever the hour now.
    morning = timezone.localtime(timezone.now(), metrics.REPORT_TZ).replace(hour=8, minute=0) - timedelta(days=1)
    for at in (morning, morning + timedelta(hours=2), morning + timedelta(hours=4)):
        job = _job(requester, nrb, plumbing, place="Room 12")
        Ticket.objects.filter(pk=job.pk).update(created_at=at, clock_started_at=at, resolved_at=at + timedelta(hours=1))

    (case,) = _page(api, manager)["cases"]

    assert case["span"] == "3 times on one day"


def test_reports_of_one_fault_before_it_is_repaired_are_one_occurrence_not_repeats(
    api, manager, requester, nrb, plumbing, priorities
):
    # Three people report the same burst pipe one morning; the first job is still open when the others come in.
    _job(requester, nrb, plumbing, days_ago=2, hours=3, place="Kitchen", repaired=False)
    _job(requester, nrb, plumbing, days_ago=2, hours=2, place="Kitchen", repaired=False)
    _job(requester, nrb, plumbing, days_ago=2, hours=1, place="Kitchen")

    page = _page(api, manager)

    assert page["cases"] == [] and page["cards"]["repeat_pct"] == 0


def test_the_page_shows_six_cases_and_says_how_many_there_are_and_the_workbook_lists_all(
    api, manager, requester, nrb, plumbing, priorities
):
    from io import BytesIO

    from openpyxl import load_workbook

    for room in range(8):
        for days in (20, 10, 2):
            _job(requester, nrb, plumbing, days_ago=days, place=f"Room {room}")

    page = _page(api, manager)
    wb = load_workbook(BytesIO(api.get(reverse("analytics:export-management-xlsx"), {"days": 30}).content))

    assert (len(page["cases"]), page["case_count"]) == (6, 8)
    assert len(list(wb["6 Same issue, same place"].iter_rows())) == 1 + 8


def test_the_trend_is_named_by_its_months(api, manager, requester, nrb, plumbing, priorities):
    _job(requester, nrb, plumbing)

    page = _page(api, manager)

    now = timezone.localtime(timezone.now(), metrics.REPORT_TZ)
    assert len(page["trend_months"]) == 4 and page["trend_months"][-1] == f"{now:%B}"
