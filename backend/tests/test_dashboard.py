"""The dashboard of the admin, manager, HOD and HOS: who may read it, and what it says."""

from datetime import timedelta

import pytest
from django.urls import reverse
from django.utils import timezone

from apps.analytics import dashboard, metrics, overview
from apps.tickets.models import Ticket

from . import factories

pytestmark = pytest.mark.django_db

URL = "analytics:dashboard"


def _get(api, user, **params):
    api.force_authenticate(user)
    response = api.get(reverse(URL), params)
    assert response.status_code == 200, response.content[:300]
    return response.json()


def _raised(ticket, days_ago):
    when = timezone.now() - timedelta(days=days_ago)
    Ticket.objects.filter(pk=ticket.pk).update(created_at=when, clock_started_at=when)
    return ticket


@pytest.mark.parametrize("role", ["nrb_electrician", "requester"])
def test_a_technician_and_a_requester_have_no_dashboard(api, request, role):
    api.force_authenticate(request.getfixturevalue(role))
    assert api.get(reverse(URL)).status_code == 403


def test_the_dashboard_needs_a_signed_in_caller(api):
    assert api.get(reverse(URL)).status_code == 401


def test_live_work_splits_into_its_stages_and_adds_up(
    api, manager, requester, nrb, electrical, priorities, nrb_electrician
):
    factories.make_ticket(requester, nrb, electrical)  # waiting
    factories.make_ticket(requester, nrb, electrical, status="in_progress", assigned_to=nrb_electrician)
    held = factories.make_ticket(requester, nrb, electrical, status="pending", assigned_to=nrb_electrician)
    Ticket.objects.filter(pk=held.pk).update(current_level="hod")
    factories.make_ticket(requester, nrb, electrical, status="closed")  # not live

    data = _get(api, manager)
    live = data["live"]
    nairobi = next(c for c in data["open_work"] if c["label"] == "Nairobi")

    assert (live["open_now"], live["waiting"], live["with_technician"], live["on_hold"]) == (3, 1, 1, 1)
    assert live["at_hod"] == 1
    assert (nairobi["waiting"], nairobi["with_technician"], nairobi["on_hold"]) == (1, 1, 1)


def test_this_week_is_the_last_seven_kenyan_days_against_the_seven_before(
    api, manager, requester, nrb, electrical, priorities
):
    _raised(factories.make_ticket(requester, nrb, electrical), days_ago=2)
    _raised(factories.make_ticket(requester, nrb, electrical), days_ago=9)
    _raised(factories.make_ticket(requester, nrb, electrical), days_ago=20)

    data = _get(api, manager)

    assert (data["this_week"]["total"], data["last_week"]["total"]) == (1, 1)


def test_resolved_this_week_counts_the_weeks_tickets_that_are_settled(
    api, manager, requester, nrb, electrical, priorities
):
    done = _raised(factories.make_ticket(requester, nrb, electrical), days_ago=2)
    Ticket.objects.filter(pk=done.pk).update(status="closed", resolved_at=timezone.now())
    _raised(factories.make_ticket(requester, nrb, electrical), days_ago=3)
    _raised(factories.make_ticket(requester, nrb, electrical), days_ago=9)

    data = _get(api, manager)

    assert (data["this_week"]["total"], data["this_week"]["settled"]) == (2, 1)
    assert data["last_week"]["settled"] == 0


def test_a_day_counts_what_was_resolved_in_it_whenever_it_was_raised(
    api, manager, requester, nrb, electrical, priorities
):
    old = _raised(factories.make_ticket(requester, nrb, electrical), days_ago=30)
    Ticket.objects.filter(pk=old.pk).update(status="resolved", resolved_at=timezone.now())

    trend = _get(api, manager)["trend"]

    assert (trend["bucket"], len(trend["rows"])) == ("day", dashboard.DAYS)
    today = timezone.now().astimezone(metrics.REPORT_TZ).date().isoformat()
    assert trend["rows"][-1] == {"start": today, "raised": 0, "resolved": 1}
    assert sum(r["raised"] for r in trend["rows"]) == 0


def test_a_quarter_trend_is_cut_into_weeks_that_count_every_day(
    api, manager, requester, nrb, electrical, priorities
):
    for days_ago in (0, 6, 40, 89, 95):
        _raised(factories.make_ticket(requester, nrb, electrical), days_ago=days_ago)

    trend = _get(api, manager, trend_days=90)["trend"]

    assert (trend["bucket"], len(trend["rows"])) == ("week", 13)
    assert sum(r["raised"] for r in trend["rows"]) == 4


@pytest.mark.parametrize("bad", ["14", "abc", "-7", ""])
def test_a_period_that_is_not_offered_falls_back_to_the_week(
    api, manager, requester, nrb, electrical, priorities, bad
):
    _raised(factories.make_ticket(requester, nrb, electrical), days_ago=20)

    data = _get(api, manager, trend_days=bad)

    assert (data["trend"]["bucket"], len(data["trend"]["rows"])) == ("day", dashboard.DAYS)
    assert next(c for c in data["open_work"] if c["label"] == "Nairobi")["open_now"] == 1


def test_the_cards_and_campus_table_stay_on_the_week_whatever_the_charts_read(
    api, manager, requester, nrb, electrical, priorities
):
    factories.make_ticket(requester, nrb, electrical)
    _raised(factories.make_ticket(requester, nrb, electrical), days_ago=40)

    week = _get(api, manager)
    quarter = _get(api, manager, trend_days=90)

    for key in ("this_week", "last_week", "table"):
        assert quarter[key] == week[key], key
    assert quarter["this_week"]["total"] == 1


def test_every_campus_has_a_bar_even_when_calm(api, manager, requester, nrb, msa, electrical, priorities):
    factories.make_ticket(requester, nrb, electrical)

    rows = {c["label"]: c for c in _get(api, manager)["open_work"]}

    assert list(rows) == ["Mombasa", "Nairobi"]
    assert (rows["Nairobi"]["open_now"], rows["Mombasa"]["open_now"]) == (1, 0)


def test_the_campus_bars_add_up_to_the_cards(
    api, manager, requester, msa_requester, nrb, msa, electrical, priorities, nrb_electrician
):
    factories.make_ticket(requester, nrb, electrical)
    factories.make_ticket(msa_requester, msa, electrical, status="in_progress", assigned_to=nrb_electrician)
    factories.make_ticket(msa_requester, msa, electrical, status="pending", assigned_to=nrb_electrician)

    data = _get(api, manager)

    for key in ("open_now", "waiting", "with_technician", "on_hold"):
        assert sum(c[key] for c in data["open_work"]) == data["live"][key], key


@pytest.mark.parametrize("who", ["manager", "admin_user"])
def test_the_campus_table_is_the_reports_table_over_the_week(
    api, request, requester, nrb, electrical, priorities, who
):
    _raised(factories.make_ticket(requester, nrb, electrical), days_ago=2)
    _raised(factories.make_ticket(requester, nrb, electrical), days_ago=9)

    data = _get(api, request.getfixturevalue(who))
    window = dashboard.week()
    every = list(type(nrb).objects.values_list("id", flat=True))

    assert data["table"] == overview.figure_table(Ticket.objects.all(), window, "campus", every)
    assert [(r["label"], r["total"], r["open_now"]) for r in data["table"]] == [("Nairobi", 1, 2)]
    assert data["target_pct"] == metrics.SLA_TARGET_PCT


@pytest.mark.parametrize("role", ["nrb_hos", "nrb_hod"])
def test_a_supervisors_table_is_a_row_per_trade_on_their_campus(
    api, request, requester, msa_requester, nrb, msa, electrical, plumbing, priorities, nrb_electrician, role
):
    _raised(factories.make_ticket(requester, nrb, electrical), days_ago=2)
    factories.make_ticket(requester, nrb, plumbing, status="in_progress", assigned_to=nrb_electrician)
    factories.make_ticket(msa_requester, msa, plumbing)

    rows = {r["label"]: r for r in _get(api, request.getfixturevalue(role))["table"]}

    assert (rows["Electrical"]["total"], rows["Electrical"]["open_now"]) == (1, 1)
    assert (rows["Plumbing"]["total"], rows["Plumbing"]["open_now"]) == (1, 1)
    assert rows["Electrical"]["technicians"] == 1


@pytest.mark.parametrize("who", ["manager", "admin_user"])
def test_the_admin_and_manager_read_open_work_by_campus(api, request, who):
    data = _get(api, request.getfixturevalue(who))

    assert data["open_by"] == "campus"
    assert set(data) == {"live", "this_week", "last_week", "trend", "open_by", "open_work", "target_pct", "table"}


# ─── The HOS and HOD ────────────────────────────────────────────────────────


@pytest.mark.parametrize("role", ["nrb_hos", "nrb_hod"])
def test_a_supervisor_reads_open_work_by_trade_on_their_campus_only(
    api, request, requester, msa_requester, nrb, msa, electrical, plumbing, priorities, role
):
    factories.make_ticket(requester, nrb, electrical)
    factories.make_ticket(requester, nrb, plumbing, status="pending")
    factories.make_ticket(msa_requester, msa, plumbing)

    data = _get(api, request.getfixturevalue(role))
    rows = {r["label"]: r for r in data["open_work"]}

    assert data["open_by"] == "trade"
    assert (rows["Electrical"]["waiting"], rows["Plumbing"]["on_hold"], rows["Plumbing"]["waiting"]) == (1, 1, 0)
    assert data["live"]["open_now"] == 2


def test_every_active_trade_has_a_bar_for_a_supervisor(api, nrb_hos, electrical, plumbing):
    assert {r["label"] for r in _get(api, nrb_hos)["open_work"]} >= {"Electrical", "Plumbing"}


def test_a_supervisors_trade_bars_add_up_to_the_cards_even_with_a_trade_retired(
    api, nrb_hos, requester, nrb, electrical, plumbing, priorities, nrb_electrician
):
    factories.make_ticket(requester, nrb, electrical)
    factories.make_ticket(requester, nrb, plumbing, status="in_progress", assigned_to=nrb_electrician)
    factories.make_ticket(requester, nrb, plumbing, status="pending", assigned_to=nrb_electrician)
    type(plumbing).objects.filter(pk=plumbing.pk).update(is_active=False)

    data = _get(api, nrb_hos)

    for key in ("open_now", "waiting", "with_technician", "on_hold"):
        assert sum(r[key] for r in data["open_work"]) == data["live"][key], key
    assert "Plumbing" in {r["label"] for r in data["open_work"]}


def test_a_retired_trade_with_nothing_open_has_no_bar(api, nrb_hos, electrical, plumbing):
    type(plumbing).objects.filter(pk=plumbing.pk).update(is_active=False)

    assert "Plumbing" not in {r["label"] for r in _get(api, nrb_hos)["open_work"]}


@pytest.mark.parametrize("who", ["admin_user", "manager", "nrb_hos", "nrb_hod"])
def test_the_dashboard_refuses_a_campus_it_would_not_narrow_to(api, request, msa, who):
    api.force_authenticate(request.getfixturevalue(who))
    assert api.get(reverse(URL), {"campus": msa.pk}).status_code == 400


def test_the_week_starts_at_kenyan_midnight_six_days_back():
    now = timezone.now()
    window = dashboard.week(now)
    start = window["from"].astimezone(metrics.REPORT_TZ)

    assert (start.hour, start.minute) == (0, 0)
    assert (now.astimezone(metrics.REPORT_TZ).date() - start.date()).days == dashboard.DAYS - 1
