"""The Reports overview of the manager, HOD and HOS: who may read it, and what each section says."""

from datetime import timedelta

import pytest
from django.urls import reverse
from django.utils import timezone

from apps.accounts.identity import display_name
from apps.analytics import overview
from apps.analytics.quality import JUDGED_FROM
from apps.tickets.models import Ticket

from . import factories

pytestmark = pytest.mark.django_db

URL = "analytics:overview"


def _settle(ticket, late=False, days_ago=0):
    """Close a ticket raised `days_ago` days ago, on time or late."""
    raised = timezone.now() - timedelta(days=days_ago)
    due = raised + timedelta(hours=8)
    Ticket.objects.filter(pk=ticket.pk).update(
        status="closed",
        created_at=raised,
        clock_started_at=raised,
        resolution_due_at=due,
        resolved_at=due + timedelta(hours=2) if late else due - timedelta(hours=2),
    )
    return ticket


def _get(api, user, **params):
    api.force_authenticate(user)
    response = api.get(reverse(URL), params)
    assert response.status_code == 200, response.content[:300]
    return response.json()


@pytest.mark.parametrize("role", ["admin_user", "manager", "nrb_hod", "nrb_hos"])
def test_the_page_is_sent_only_the_sections_it_shows(api, request, role):
    assert set(_get(api, request.getfixturevalue(role), days=30)) == {
        "period_label", "previous_label", "target_pct", "current", "previous", "insights", "trades", "trend", "bottlenecks",
    }


def test_a_facility_whose_fault_keeps_coming_back_is_named(api, manager, requester, nrb, plumbing, priorities):
    pipe = factories.make_service_item(plumbing, "Burst pipe")
    hostel = factories.make_facility(nrb, "Wamalwa")
    for days_ago in range(1, overview.REPEAT_AT):  # each fixed before the next was raised
        factories.make_job_at(requester, nrb, plumbing, days_ago=days_ago, item=pipe, facility=hostel)
    assert _facility_insight(api, manager) is None  # one short of a pattern

    factories.make_job_at(requester, nrb, plumbing, days_ago=overview.REPEAT_AT, item=pipe, facility=hostel)

    assert _facility_insight(api, manager) == "Wamalwa, Nairobi: burst pipe 3 times in 2 days."


def _facility_insight(api, user):
    return next((i["text"] for i in _get(api, user, days=30)["insights"] if i["kind"] == "facility"), None)


def test_reports_count_a_fault_reported_again_before_its_fix_once_as_hotspots_do(
    api, manager, requester, nrb, plumbing, priorities
):
    pipe = factories.make_service_item(plumbing, "Burst pipe")
    hostel = factories.make_facility(nrb, "Wamalwa")
    for hours in range(overview.REPEAT_AT):  # all still open: one fault, reported three times
        factories.make_job_at(requester, nrb, plumbing, hours=hours, item=pipe, facility=hostel, repaired=False)

    assert _facility_insight(api, manager) is None


def test_a_repeat_counted_from_before_the_period_is_said_over_its_own_span_not_the_period(
    api, manager, requester, nrb, plumbing, priorities
):
    pipe = factories.make_service_item(plumbing, "Burst pipe")
    hostel = factories.make_facility(nrb, "Wamalwa")
    for days_ago in (60, 45, 5):  # two before the 30-day period, one in it
        factories.make_job_at(requester, nrb, plumbing, days_ago=days_ago, item=pipe, facility=hostel)

    assert _facility_insight(api, manager) == "Wamalwa, Nairobi: burst pipe 3 times in 55 days."


def test_the_insights_name_the_weakest_campus_and_a_trade_nobody_covers(
    api, manager, requester, msa_requester, nrb, msa, electrical, plumbing, priorities, nrb_electrician
):
    for late in [False] * JUDGED_FROM:
        _settle(factories.make_ticket(requester, nrb, electrical), late=late, days_ago=3)
    for late in [True] * 6 + [False] * 4:
        _settle(factories.make_ticket(msa_requester, msa, electrical), late=late, days_ago=3)
    factories.make_ticket(requester, nrb, plumbing)  # live, and Nairobi has no plumber

    texts = [i["text"] for i in _get(api, manager, days=30)["insights"]]

    assert "Mombasa resolved 40% on time, the lowest of 2 campuses with 10 or more resolved jobs." in texts
    assert "Nairobi has no plumbing technician and 1 open plumbing job." in texts


def test_nothing_below_target_raises_no_insight(
    api, manager, requester, msa_requester, nrb, msa, electrical, priorities, nrb_electrician, msa_electrician
):
    for user, campus in ((requester, nrb), (msa_requester, msa)):
        _settle(factories.make_ticket(user, campus, electrical), days_ago=2)

    assert _get(api, manager, days=30)["insights"] == []


@pytest.mark.parametrize("bad", ["abc", "999999", "", "²", "１"])
def test_a_campus_that_is_not_one_is_refused(api, manager, bad):
    api.force_authenticate(manager)
    assert api.get(reverse(URL), {"campus": bad}).status_code == 400


def test_the_trend_and_holds_follow_the_campus_too(
    api, manager, requester, msa_requester, nrb, msa, electrical, priorities
):
    factories.make_ticket(requester, nrb, electrical)
    held = factories.make_ticket(msa_requester, msa, electrical, status="pending", pending_reason="material_not_in_store")
    Ticket.objects.filter(pk=held.pk).update(paused_at=timezone.now())

    data = _get(api, manager, days=30, campus=nrb.pk)

    assert sum(p["total"] for p in data["trend"]) == 1
    assert data["bottlenecks"] == []


def test_a_campus_with_only_live_work_still_counts_what_is_with_the_hod(
    api, manager, requester, msa_requester, nrb, msa, electrical, priorities
):
    _settle(factories.make_ticket(requester, nrb, electrical), days_ago=2)
    old = factories.make_ticket(msa_requester, msa, electrical, status="in_progress")
    factories.age_ticket(old, days=60)
    Ticket.objects.filter(pk=old.pk).update(current_level="hod")

    assert any("Mombasa has 1 job with the HOD" in i["text"] for i in _get(api, manager, days=30)["insights"])


def test_a_ticket_on_the_seam_counts_in_one_period_only(manager, requester, nrb, electrical, priorities):
    from apps.analytics import metrics

    window = metrics.resolve_window({"days": 30})
    ticket = factories.make_ticket(requester, nrb, electrical)
    Ticket.objects.filter(pk=ticket.pk).update(created_at=window["from"])
    qs = Ticket.objects.all()

    assert metrics.totals(qs, window)["total"] == 1
    assert metrics.totals(qs, metrics.previous_window(window))["total"] == 0


def test_down_from_is_said_only_when_the_campus_fell_from_enough_jobs(
    api, manager, requester, msa_requester, nrb, msa, electrical, priorities
):
    for _ in range(JUDGED_FROM):
        _settle(factories.make_ticket(requester, nrb, electrical), days_ago=2)
        _settle(factories.make_ticket(msa_requester, msa, electrical), late=True, days_ago=2)
    _settle(factories.make_ticket(msa_requester, msa, electrical), days_ago=40)

    def text():
        return next(i["text"] for i in _get(api, manager, days=30)["insights"] if i["kind"] == "campus")

    said = "Mombasa resolved 0% on time, the lowest of 2 campuses with 10 or more resolved jobs"
    assert text() == f"{said}."
    for _ in range(JUDGED_FROM - 1):
        _settle(factories.make_ticket(msa_requester, msa, electrical), days_ago=40)
    assert text() == f"{said}, down from 100%."


def test_a_trade_is_named_only_on_enough_resolved_jobs(
    api, nrb_hos, requester, nrb, electrical, plumbing, priorities
):
    for _ in range(JUDGED_FROM):
        _settle(factories.make_ticket(requester, nrb, plumbing), days_ago=2)
    for _ in range(JUDGED_FROM - 1):
        _settle(factories.make_ticket(requester, nrb, electrical), late=True, days_ago=2)
    # Raised but not resolved, so it says nothing about lateness.
    factories.make_ticket(requester, nrb, electrical)

    def slow():
        return [i["text"] for i in _get(api, nrb_hos, days=30)["insights"] if i["kind"] == "trade"]

    assert slow() == []
    _settle(factories.make_ticket(requester, nrb, electrical), late=True, days_ago=2)
    assert len(slow()) == 1


def test_one_trade_measured_is_never_the_lowest_trade(
    api, manager, requester, msa_requester, nrb, msa, electrical, priorities
):
    _settle(factories.make_ticket(requester, nrb, electrical), late=True, days_ago=2)

    texts = [i["text"] for i in _get(api, manager, days=30)["insights"]]

    assert not any("trades with" in t for t in texts)


def test_a_campus_narrows_every_figure_and_insight(
    api, manager, requester, msa_requester, nrb, msa, electrical, plumbing, priorities, msa_electrician
):
    factories.make_ticket(requester, nrb, plumbing)  # Nairobi: live, no plumber, unassigned
    factories.make_ticket(msa_requester, msa, electrical, assigned_to=msa_electrician, status="assigned")

    data = _get(api, manager, days=30, campus=msa.pk)

    assert data["current"]["total"] == 1
    assert not any("Nairobi" in i["text"] for i in data["insights"])


def test_the_headline_reads_the_period_against_the_one_before(api, manager, requester, nrb, electrical, priorities):
    for late in (False, False, True):
        _settle(factories.make_ticket(requester, nrb, electrical), late=late, days_ago=2)
    _settle(factories.make_ticket(requester, nrb, electrical), late=True, days_ago=40)

    data = _get(api, manager, days=30)

    assert data["current"]["resolution_sla_pct"] == pytest.approx(66.7)
    assert data["previous"]["resolution_sla_pct"] == 0.0
    assert data["previous"]["resolution_seconds_avg"] is not None
    assert (data["current"]["total"], data["previous"]["total"]) == (3, 1)
    assert (data["current"]["settled"], data["previous"]["settled"]) == (3, 1)
    assert set(data["previous"]) == {"total", "settled", "resolution_sla_pct", "resolution_seconds_avg"}
    assert "change" not in data


# ─── The HOS and HOD ────────────────────────────────────────────────────────


@pytest.mark.parametrize("role", ["nrb_hos", "nrb_hod"])
def test_a_supervisor_cannot_narrow_to_a_campus(api, request, msa, role):
    api.force_authenticate(request.getfixturevalue(role))
    assert api.get(reverse(URL), {"campus": msa.pk}).status_code == 400


def _settled_by(technician, requester, campus, trade, late, days_ago=2):
    ticket = _settle(factories.make_ticket(requester, campus, trade), late=late, days_ago=days_ago)
    Ticket.objects.filter(pk=ticket.pk).update(assigned_to=technician)


def test_the_insights_name_the_weakest_technician_for_a_supervisor(
    api, nrb_hos, manager, requester, nrb, electrical, priorities, nrb_electrician
):
    steady = factories.make_technician("steady", nrb, [electrical])
    for n in range(JUDGED_FROM):
        _settled_by(nrb_electrician, requester, nrb, electrical, late=n < 6)
        _settled_by(steady, requester, nrb, electrical, late=False)

    def named(user):
        return [i["text"] for i in _get(api, user, days=30)["insights"] if i["kind"] == "technician"]

    assert named(nrb_hos) == [
        f"{display_name(nrb_electrician)}: 10 jobs, 40% on time, the lowest of 2 technicians with 10 or more resolved jobs."]
    assert named(manager) == []


def test_no_technician_is_named_when_everyone_meets_the_target(
    api, nrb_hos, requester, nrb, electrical, priorities, nrb_electrician
):
    steady = factories.make_technician("steady", nrb, [electrical])
    for _ in range(JUDGED_FROM):
        _settled_by(nrb_electrician, requester, nrb, electrical, late=False)
        _settled_by(steady, requester, nrb, electrical, late=False)

    assert not [i for i in _get(api, nrb_hos, days=30)["insights"] if i["kind"] == "technician"]


def test_a_technician_with_few_jobs_is_not_named(api, nrb_hos, requester, nrb, electrical, priorities, nrb_electrician):
    steady = factories.make_technician("steady", nrb, [electrical])
    for n in range(JUDGED_FROM - 1):
        _settled_by(nrb_electrician, requester, nrb, electrical, late=True)
    for _ in range(JUDGED_FROM):
        _settled_by(steady, requester, nrb, electrical, late=False)

    assert not [i for i in _get(api, nrb_hos, days=30)["insights"] if i["kind"] == "technician"]


def test_a_lone_technician_is_never_called_the_lowest(api, nrb_hos, requester, nrb, electrical, priorities, nrb_electrician):
    # A colleague with no jobs is in the table but measures nothing, so is no comparison.
    factories.make_technician("idle_one", nrb, [electrical])
    for _ in range(JUDGED_FROM):
        _settled_by(nrb_electrician, requester, nrb, electrical, late=True)

    assert not [i for i in _get(api, nrb_hos, days=30)["insights"] if i["kind"] == "technician"]


def test_a_technician_exactly_on_target_is_not_named(
    api, nrb_hos, requester, nrb, electrical, priorities, nrb_electrician
):
    steady = factories.make_technician("steady", nrb, [electrical])
    for n in range(12):  # 9 of 12 on time is the 75% target exactly
        _settled_by(nrb_electrician, requester, nrb, electrical, late=n < 3)
        _settled_by(steady, requester, nrb, electrical, late=False)

    assert not [i for i in _get(api, nrb_hos, days=30)["insights"] if i["kind"] == "technician"]


def test_the_admin_reads_the_managers_overview_over_every_campus(
    api, admin_user, manager, requester, msa_requester, nrb, msa, electrical, priorities
):
    factories.make_ticket(requester, nrb, electrical)
    factories.make_ticket(msa_requester, msa, electrical)

    admin = _get(api, admin_user, days=30)

    assert admin == _get(api, manager, days=30) and admin["current"]["total"] == 2
