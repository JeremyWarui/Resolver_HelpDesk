"""Reporting: whose figures they are, and the rules the engine keeps."""

from datetime import timedelta

import pytest
from django.urls import reverse
from django.utils import timezone

from apps.analytics.metrics import SLA_TARGET_PCT, bottlenecks, group, holds, totals, trend
from apps.analytics.role_config import resolve_group_by
from apps.org.models import Facility
from apps.tickets.lifecycle import claim_ticket, transition_status
from apps.tickets.models import Ticket, TicketLog
from apps.tickets.scope import scoped_ticket_qs
from tests import factories

pytestmark = pytest.mark.django_db


@pytest.fixture
def window():
    """A 30-day window that stays open for the length of the test.

    `to` sits slightly ahead of now because a test creates and settles its
    tickets *after* this fixture runs, whereas in production the window closes
    at request time with everything it counts already in place.
    """
    now = timezone.now()
    return {"from": now - timedelta(days=30), "to": now + timedelta(minutes=5)}


def _figures(user, role, window):
    return totals(scoped_ticket_qs(user, role), window)


def _rows(user, role, window, *dimensions):
    return group(scoped_ticket_qs(user, role), window, dimensions)


# ─── Scope: the figures belong to the caller ────────────────────────────────


def test_an_hods_numbers_exclude_another_campus(
    nrb_hod, nrb_electrical_ticket, msa_electrical_ticket, window
):
    figures = _figures(nrb_hod, "hod", window)
    assert figures["total"] == 1
    assert figures["open_backlog"] == 1


def test_a_breakdown_of_an_empty_scope_is_empty_not_everything(
    msa_hos, nrb_electrical_ticket, nrb_plumbing_ticket, window
):
    """Fail-closed: a scope with nothing in it returns nothing, never the lot."""
    assert _rows(msa_hos, "hos", window, "trade") == []


@pytest.mark.parametrize(
    "params",
    [
        {"days": "abc"},
        {"days": "-5"},
        {"date_from": "not-a-date", "date_to": "also-not"},
        # Backwards: a window that ends before it starts is not a window.
        {"date_from": "2030-01-01", "date_to": "2020-01-01"},
        {"group_by": "trade,trade"},
        {"group_by": "nonsense"},
        {"bucket": "fortnight"},
    ],
)
def test_a_bad_query_param_falls_back_rather_than_breaking(
    api, nrb_hos, nrb_electrical_ticket, params
):
    """These arrive straight off the query string. A client should not be able
    to 500 the page by typing a date wrong."""
    api.force_authenticate(nrb_hos)
    response = api.get(reverse("analytics:analytics"), params)

    assert response.status_code == 200
    assert response.json()["totals"]["open_backlog"] == 1


@pytest.mark.parametrize(
    "role,requested,expected",
    [
        # A technician is never ranked against a peer, however they ask.
        ("technician", "technician", []),
        # No screen ranks technicians through /analytics/; their load is on /technicians/.
        ("hos", "technician", []),
        # A requester has nothing to be compared against.
        ("user", "trade", []),
        ("user", "status", []),
        # A technician reads their own work by issue, and by nothing else.
        ("technician", "service_item", ["service_item"]),
        ("technician", "trade", []),
        ("technician", "status", []),
        # On-time work by priority is the admin's, for SLA Rules.
        ("admin", "priority", ["priority"]),
        ("hos", "priority", []),
        ("manager", "priority", []),
        # Fail closed: an unknown role gets nothing.
        ("director_of_everything", "status", []),
        # An allowed dimension is honoured, and so is an allowed pair.
        ("hos", "trade", ["trade"]),
        ("hos", "facility,trade", ["facility", "trade"]),
        # One bad half poisons the pair rather than being quietly dropped.
        ("hos", "facility,campus", []),
        # Nothing asked, nothing drawn.
        ("manager", None, []),
    ],
)
def test_a_role_cannot_widen_its_own_view_with_a_query_param(role, requested, expected):
    """The dimensions a role may be compared on are the server's decision. A
    stale or hostile client asking for one it is not served gets no breakdown,
    never the dimension."""
    assert resolve_group_by(role, requested) == expected


# ─── Volume and status ──────────────────────────────────────────────────────


def test_the_reported_volume_agrees_with_the_ticket_list(
    api, nrb_hos, nrb_electrical_ticket, nrb_plumbing_ticket, msa_electrical_ticket
):
    api.force_authenticate(nrb_hos)
    listed = api.get(reverse("ticket-list")).data["count"]
    reported = api.get(reverse("analytics:analytics")).data["totals"]["open_backlog"]
    assert listed == reported == 2


def test_the_status_split_counts_each_ticket_once(
    nrb_hos, nrb_electrical_ticket, nrb_plumbing_ticket, window
):
    rows = _rows(nrb_hos, "hos", window, "status")
    assert sum(row["total"] for row in rows) == 2


def test_a_bucket_is_one_row_however_the_tickets_in_it_differ(
    nrb_hos, nrb, electrical, requester, nrb_electrician, priorities, window
):
    """Two tickets, one trade, claimed at different moments. Two things could
    split that single row into two: the `-updated_at` the scoped queryset
    carries, and the first-assignment timestamp annotated for response time.
    Both join the GROUP BY unless the query clears them."""
    early = factories.age_ticket(
        factories.make_ticket(requester, nrb, electrical), hours=5
    )
    late = factories.age_ticket(
        factories.make_ticket(requester, nrb, electrical), hours=1
    )
    claim_ticket(early, nrb_electrician)
    claim_ticket(late, nrb_electrician)

    rows = _rows(nrb_hos, "hos", window, "trade")
    assert [(r["label"], r["total"]) for r in rows] == [("Electrical", 2)]
    # And the average is over both of them, not one row each.
    assert 10000 <= rows[0]["response_seconds_avg"] <= 11000


# ─── Trade and facility ─────────────────────────────────────────────────────


def test_trade_breakdown_splits_by_craft(
    nrb_hos, nrb_electrical_ticket, nrb_plumbing_ticket, window
):
    rows = _rows(nrb_hos, "hos", window, "trade")
    assert {r["label"]: r["total"] for r in rows} == {"Electrical": 1, "Plumbing": 1}


def test_facility_health_is_one_row_per_facility_and_trade(
    nrb_hos, nrb, electrical, plumbing, requester, facility_types, priorities, window
):
    """Facility health is tickets by facility *and* trade: which building keeps
    breaking, and which craft it keeps breaking for."""
    lab = Facility.objects.create(
        campus=nrb, facility_type=facility_types["office_block"], name="Science Lab"
    )
    hall = Facility.objects.create(
        campus=nrb, facility_type=facility_types["office_block"], name="Great Hall"
    )
    for _ in range(3):
        factories.make_ticket(requester, nrb, electrical, facility=lab)
    factories.make_ticket(requester, nrb, plumbing, facility=lab)
    factories.make_ticket(requester, nrb, electrical, facility=hall)

    rows = _rows(nrb_hos, "hos", window, "facility", "trade")
    assert {(r["label"], r["label_2"]): r["total"] for r in rows} == {
        ("Science Lab", "Electrical"): 3,
        ("Science Lab", "Plumbing"): 1,
        ("Great Hall", "Electrical"): 1,
    }


# ─── Response and resolution time ───────────────────────────────────────────


def test_response_time_runs_from_raising_to_the_first_assignment(
    nrb_hos, nrb_electrical_ticket, nrb_electrician, window
):
    """Response is creation to the moment a technician takes it, whether they
    claimed it or an HOS handed it over. Both write the same log row."""
    ticket = factories.age_ticket(nrb_electrical_ticket, hours=3)
    claim_ticket(ticket, nrb_electrician)

    figures = _figures(nrb_hos, "hos", window)
    assert 10750 <= figures["response_seconds_avg"] <= 10900
    assert figures["response_sla_pct"] == 100.0


def test_a_response_after_its_target_counts_against_the_rate(
    nrb_hos, nrb_electrical_ticket, nrb_electrician, window
):
    nrb_electrical_ticket.response_due_at = timezone.now() - timedelta(hours=1)
    nrb_electrical_ticket.save(update_fields=["response_due_at"])
    claim_ticket(nrb_electrical_ticket, nrb_electrician)

    assert _figures(nrb_hos, "hos", window)["response_sla_pct"] == 0.0


def test_a_reopen_leaves_a_late_response_late(
    nrb_hos, nrb_electrical_ticket, nrb_electrician, requester, window
):
    """The response is the first one: a reopen sets no new response target for the old response to meet."""
    nrb_electrical_ticket.response_due_at = timezone.now() - timedelta(hours=1)
    nrb_electrical_ticket.save(update_fields=["response_due_at"])
    claim_ticket(nrb_electrical_ticket, nrb_electrician)
    transition_status(nrb_electrical_ticket, "resolved", nrb_electrician)

    transition_status(nrb_electrical_ticket, "open", requester)
    claim_ticket(nrb_electrical_ticket, nrb_electrician)

    figures = _figures(nrb_hos, "hos", window)
    assert figures["response_sla_pct"] == 0.0


def test_a_ticket_nobody_has_touched_has_no_response_time(
    nrb_hos, nrb_electrical_ticket, window
):
    figures = _figures(nrb_hos, "hos", window)
    assert figures["response_seconds_avg"] is None
    assert figures["response_sla_pct"] is None


def test_time_spent_on_hold_comes_out_of_the_resolution_time(
    nrb_hos, nrb_electrical_ticket, nrb_electrician, window
):
    """A job that waited two hours on a part nobody could supply did not take
    two hours of anybody's work."""
    ticket = factories.age_ticket(nrb_electrical_ticket, hours=3)
    claim_ticket(ticket, nrb_electrician)
    transition_status(
        ticket, "pending", nrb_electrician, pending_reason="material_not_in_store"
    )
    ticket.paused_at = timezone.now() - timedelta(hours=2)
    ticket.save(update_fields=["paused_at"])
    transition_status(ticket, "in_progress", nrb_electrician)
    transition_status(ticket, "resolved", nrb_electrician)

    # Three hours old, two of them on hold.
    assert 3500 <= _figures(nrb_hos, "hos", window)["resolution_seconds_avg"] <= 3700


def test_a_reopened_ticket_is_timed_on_its_latest_attempt(
    nrb_hos, nrb_electrical_ticket, nrb_electrician, requester, window
):
    """Raised two days ago, resolved, reopened, and fixed again within the
    hour: the figure is that hour, not the two days, as its SLA outcome is."""

    ticket = factories.age_ticket(nrb_electrical_ticket, days=2)
    claim_ticket(ticket, nrb_electrician)
    transition_status(ticket, "resolved", nrb_electrician)
    transition_status(ticket, "open", requester)

    Ticket.objects.filter(pk=ticket.pk).update(
        clock_started_at=timezone.now() - timedelta(hours=1)
    )
    ticket.refresh_from_db()
    claim_ticket(ticket, nrb_electrician)
    transition_status(ticket, "resolved", nrb_electrician)

    assert 3500 <= _figures(nrb_hos, "hos", window)["resolution_seconds_avg"] <= 3700


def test_a_closed_ticket_still_counts_as_settled(
    nrb_hos, nrb_electrical_ticket, nrb_plumbing_ticket, nrb_electrician, nrb_plumber,
    window,
):
    """Closed is the normal end state. Measuring only `resolved` drops every
    ticket that was seen through to the end."""
    factories.resolve(nrb_electrical_ticket, nrb_electrician, claimed=True)
    transition_status(factories.resolve(nrb_plumbing_ticket, nrb_plumber, claimed=True), "closed", nrb_hos)

    assert _figures(nrb_hos, "hos", window)["settled"] == 2


# ─── Overdue, missed and escalated ──────────────────────────────────────────


def test_a_paused_ticket_is_never_counted_as_overdue(
    nrb_hos, nrb_electrical_ticket, nrb_electrician, window
):
    """`pending` freezes the clock, so a ticket waiting on parts is blocked, not
    late. Counting it would make the number un-actionable."""
    ticket = nrb_electrical_ticket
    claim_ticket(ticket, nrb_electrician)
    transition_status(
        ticket, "pending", nrb_electrician, pending_reason="material_not_in_store"
    )
    ticket.resolution_due_at = timezone.now() - timedelta(hours=2)
    ticket.save(update_fields=["resolution_due_at"])

    assert _figures(nrb_hos, "hos", window)["overdue"] == 0


def test_a_settled_ticket_is_judged_against_resolved_at_not_the_clock(
    nrb_hos, nrb_electrical_ticket, nrb_electrician, window
):
    """A finished ticket keeps its verdict. Comparing its due date to "now"
    would mark every ticket ever closed as late once that date passed. Overdue
    and missed are different words for different things."""
    ticket = factories.resolve(nrb_electrical_ticket, nrb_electrician, claimed=True)
    ticket.resolution_due_at = timezone.now() - timedelta(hours=2)
    ticket.save(update_fields=["resolution_due_at"])

    figures = _figures(nrb_hos, "hos", window)
    assert figures["overdue"] == 0
    assert figures["missed"] == 1
    assert figures["resolution_sla_pct"] == 0.0


def test_the_ticket_badge_agrees_with_the_overdue_count(
    api, nrb_hos, nrb_electrical_ticket, window
):
    """One ticket, two readers: the list's `is_breaching` flag and the reported
    count must never disagree about what late means."""
    nrb_electrical_ticket.resolution_due_at = timezone.now() - timedelta(hours=2)
    nrb_electrical_ticket.save(update_fields=["resolution_due_at"])

    api.force_authenticate(nrb_hos)
    row = api.get(reverse("ticket-list")).data["results"][0]

    assert row["is_breaching"] is True
    assert _figures(nrb_hos, "hos", window)["overdue"] == 1


def test_escalated_tickets_are_counted(
    nrb_hos, nrb_electrical_ticket, nrb_plumbing_ticket, window
):
    nrb_electrical_ticket.current_level = "hos"
    nrb_electrical_ticket.save(update_fields=["current_level"])

    assert _figures(nrb_hos, "hos", window)["escalated"] == 1


# ─── Technician performance and ratings ─────────────────────────────────────


def test_technician_rows_carry_workload_and_rating(
    nrb_hos, nrb_electrical_ticket, nrb_plumbing_ticket, nrb_electrician, window
):
    factories.rate_ticket(factories.resolve(nrb_electrical_ticket, nrb_electrician, claimed=True), 4)

    rows = _rows(nrb_hos, "hos", window, "technician")
    # The unassigned plumbing ticket is a triage gap, not a technician's row.
    assert len(rows) == 1
    assert rows[0]["label"] == "nrb_electrician"
    assert rows[0]["settled"] == 1
    assert rows[0]["rating_avg"] == 4.0
    assert rows[0]["rating_count"] == 1


def test_a_technician_is_named_the_way_the_rest_of_the_system_names_them(
    nrb_hos, nrb, electrical, requester, priorities, window
):
    """A technician is labelled by display_name."""
    tech = factories.make_technician("jane.mwangi", nrb, [electrical])
    tech.first_name, tech.last_name = "Jane", "Mwangi"
    tech.save(update_fields=["first_name", "last_name"])
    factories.resolve(factories.make_ticket(requester, nrb, electrical), tech, claimed=True)

    (row,) = _rows(nrb_hos, "hos", window, "technician")
    assert row["label"] == "Jane Mwangi"


def test_ratings_are_scoped_like_the_tickets_they_belong_to(
    nrb_hos, msa_hos, nrb_electrical_ticket, msa_electrical_ticket,
    nrb_electrician, msa_electrician, window,
):
    factories.rate_ticket(factories.resolve(nrb_electrical_ticket, nrb_electrician, claimed=True), 5)
    factories.rate_ticket(factories.resolve(msa_electrical_ticket, msa_electrician, claimed=True), 3)

    assert _figures(nrb_hos, "hos", window)["rating_avg"] == 5.0
    assert _figures(msa_hos, "hos", window)["rating_avg"] == 3.0


# ─── Bottlenecks: what is on hold ───────────────────────────────────────────


def test_bottlenecks_report_what_is_on_hold_right_now(
    nrb_hos, nrb_electrical_ticket, nrb_electrician, window
):
    """One row per reason, with the oldest hold in it: a count on its own does
    not say whether this is routine or a supplier that has stopped answering."""
    ticket = nrb_electrical_ticket
    claim_ticket(ticket, nrb_electrician)
    transition_status(
        ticket, "pending", nrb_electrician, pending_reason="material_not_in_store"
    )

    rows = bottlenecks(scoped_ticket_qs(nrb_hos, "hos"))
    assert len(rows) == 1
    assert rows[0]["key"] == "material_not_in_store"
    assert rows[0]["label"] == "Material not in store"
    assert rows[0]["total"] == 1
    ticket.refresh_from_db()
    assert rows[0]["since"] == ticket.paused_at


def test_a_hold_reason_says_which_trades_its_tickets_are_in(
    nrb_hos, nrb, electrical, plumbing, requester, nrb_electrician, priorities
):
    plumber = factories.make_technician("plumber", nrb, [plumbing])
    for trade, technician, count in ((plumbing, plumber, 2), (electrical, nrb_electrician, 1)):
        for _ in range(count):
            ticket = factories.make_ticket(requester, nrb, trade)
            claim_ticket(ticket, technician)
            transition_status(ticket, "pending", technician, pending_reason="material_not_in_store")

    [row] = bottlenecks(scoped_ticket_qs(nrb_hos, "hos"))

    assert row["total"] == 3
    assert [(t["label"], t["code"], t["total"]) for t in row["trades"]] == [
        (plumbing.name, plumbing.code, 2),
        (electrical.name, electrical.code, 1),
    ]


def test_a_ticket_back_at_work_is_no_longer_a_bottleneck(
    nrb_hos, nrb_electrical_ticket, nrb_electrician, window
):
    """The snapshot is the whole contract. `pending_reason` is cleared when work
    resumes, so a lifted hold leaves no trace here — the generated report is
    what keeps the record of a period, not the database."""
    ticket = nrb_electrical_ticket
    claim_ticket(ticket, nrb_electrician)
    transition_status(
        ticket, "pending", nrb_electrician, pending_reason="material_not_in_store"
    )
    assert bottlenecks(scoped_ticket_qs(nrb_hos, "hos")) != []

    transition_status(ticket, "in_progress", nrb_electrician)
    assert bottlenecks(scoped_ticket_qs(nrb_hos, "hos")) == []


def test_two_reasons_are_two_rows_biggest_first(
    nrb_hos, nrb, electrical, requester, nrb_electrician, priorities
):
    """And `since` is the oldest hold in each group, not the newest: the row is
    there to say how long this has been going on."""
    held = {}
    for reason, count in (("material_not_in_store", 2), ("location_inaccessible", 1)):
        for _ in range(count):
            ticket = factories.make_ticket(requester, nrb, electrical)
            claim_ticket(ticket, nrb_electrician)
            transition_status(ticket, "pending", nrb_electrician, pending_reason=reason)
            ticket.refresh_from_db()
            held.setdefault(reason, []).append(ticket.paused_at)

    rows = bottlenecks(scoped_ticket_qs(nrb_hos, "hos"))
    assert [(r["key"], r["total"]) for r in rows] == [
        ("material_not_in_store", 2),
        ("location_inaccessible", 1),
    ]
    assert rows[0]["since"] == min(held["material_not_in_store"])
    assert rows[0]["since"] < max(held["material_not_in_store"])


# ─── Trend ──────────────────────────────────────────────────────────────────


def test_the_trend_buckets_volume_over_the_window(
    nrb_hos, nrb, electrical, requester, priorities, window
):
    factories.make_ticket(requester, nrb, electrical)
    factories.age_ticket(factories.make_ticket(requester, nrb, electrical), days=3)

    rows = trend(scoped_ticket_qs(nrb_hos, "hos"), window, "day")
    assert sum(r["total"] for r in rows) == 2
    assert len(rows) == 2
    assert rows[0]["bucket"] < rows[1]["bucket"]


# ─── The wire ───────────────────────────────────────────────────────────────


def test_durations_cross_the_wire_as_numbers(
    api, nrb_hos, nrb_electrical_ticket, nrb_electrician
):
    """A timedelta is not JSON. Every duration is reported in seconds so a
    client divides once and every client divides the same way."""
    claim_ticket(factories.age_ticket(nrb_electrical_ticket, hours=2), nrb_electrician)
    transition_status(nrb_electrical_ticket, "resolved", nrb_electrician)

    api.force_authenticate(nrb_hos)
    figures = api.get(reverse("analytics:analytics")).json()["totals"]

    for key in ("response_seconds_avg", "resolution_seconds_avg"):
        assert isinstance(figures[key], (int, float)), f"{key} is {figures[key]!r}"


def test_the_envelope_carries_every_reported_section(
    api, nrb_hos, nrb_electrical_ticket
):
    api.force_authenticate(nrb_hos)
    body = api.get(reverse("analytics:analytics")).json()

    assert set(body) == {"totals", "previous", "breakdown", "trend", "target_pct"}
    assert body["breakdown"] == []


def test_the_period_before_is_the_same_length_and_ends_where_this_one_starts(
    api, nrb_electrician, requester, nrb, electrical, priorities
):
    """My Reports sets each figure against the period before, read over the same scope."""
    now_job = factories.make_ticket(requester, nrb, electrical, assigned_to=nrb_electrician)
    before_job = factories.make_ticket(requester, nrb, electrical, assigned_to=nrb_electrician)
    factories.make_ticket(requester, nrb, electrical, assigned_to=nrb_electrician)
    Ticket.objects.filter(pk=before_job.pk).update(created_at=timezone.now() - timedelta(days=40))
    Ticket.objects.filter(pk__gt=now_job.pk).exclude(pk=before_job.pk).update(created_at=timezone.now() - timedelta(days=90))
    api.force_authenticate(nrb_electrician)

    body = api.get(reverse("analytics:analytics"), {"days": 30}).json()

    assert (body["totals"]["total"], body["previous"]["total"]) == (1, 1)


def test_my_reports_reads_the_same_on_time_target_as_every_other_report(api, nrb_electrician):
    """An issue under target reads red on My Reports at the line the HOS's reports draw."""
    api.force_authenticate(nrb_electrician)

    body = api.get(reverse("analytics:analytics")).json()

    assert body["target_pct"] == SLA_TARGET_PCT


def test_a_technician_reads_their_own_work_by_issue(api, nrb_electrician, requester, nrb, electrical, priorities):
    socket = factories.make_service_item(electrical, "Faulty socket")
    light = factories.make_service_item(electrical, "Lighting fault")
    factories.make_ticket(requester, nrb, electrical, service_item=socket, assigned_to=nrb_electrician)
    factories.make_ticket(requester, nrb, electrical, service_item=socket, assigned_to=nrb_electrician)
    factories.make_ticket(requester, nrb, electrical, service_item=light)
    api.force_authenticate(nrb_electrician)

    rows = api.get(reverse("analytics:analytics"), {"days": 30, "group_by": "service_item"}).json()["breakdown"]

    assert [(r["label"], r["total"]) for r in rows] == [("Faulty socket", 2)]


def test_the_admin_reads_on_time_work_by_priority(api, admin_user, requester, nrb, electrical, priorities, critical_priority):
    factories.make_ticket(requester, nrb, electrical, priority=critical_priority)
    factories.make_ticket(requester, nrb, electrical)
    api.force_authenticate(admin_user)

    rows = api.get(reverse("analytics:analytics"), {"days": 90, "group_by": "priority"}).json()["breakdown"]

    assert sorted((r["label"], r["total"]) for r in rows) == [("Critical", 1), ("Low", 1)]


# ─── The SLA verdict, days and the split by level ───────────────────────────


def test_sla_outcome_matches_the_query_definitions(nrb_electrical_ticket):
    from apps.tickets.sla import sla_outcome

    t = nrb_electrical_ticket
    now = timezone.now()
    t.status, t.resolution_due_at, t.resolved_at = "closed", now, now - timedelta(hours=1)
    assert sla_outcome(t) == "met"
    t.resolved_at = now + timedelta(hours=1)
    assert sla_outcome(t) == "missed"
    t.resolved_at = None
    assert sla_outcome(t) == "missed"
    t.status, t.resolution_due_at = "in_progress", now - timedelta(hours=1)
    assert sla_outcome(t, now) == "overdue"
    t.status = "pending"
    assert sla_outcome(t, now) is None


def test_trend_days_are_kenyan_days(api, manager, nrb, electrical, requester, priorities):
    """01:00 in Nairobi is still the previous day in UTC; it counts as today."""
    from datetime import datetime
    from zoneinfo import ZoneInfo

    ticket = factories.make_ticket(requester, nrb, electrical)
    nairobi_1am = datetime(2026, 10, 10, 1, 0, tzinfo=ZoneInfo("Africa/Nairobi"))
    Ticket.objects.filter(pk=ticket.pk).update(created_at=nairobi_1am)

    api.force_authenticate(manager)
    trend = api.get(
        reverse("analytics:analytics"),
        {"date_from": "2026-10-08T00:00:00+03:00", "date_to": "2026-10-12T00:00:00+03:00"},
    ).json()["trend"]
    assert [p["bucket"][:10] for p in trend] == ["2026-10-10"]


def test_analytics_reports_completion_and_escalation_split(
    api, manager, nrb_electrician, nrb_electrical_ticket, msa_electrical_ticket, nrb_plumbing_ticket
):
    factories.resolve(nrb_electrical_ticket, nrb_electrician)
    Ticket.objects.filter(pk=msa_electrical_ticket.pk).update(current_level="hod")
    Ticket.objects.filter(pk=nrb_plumbing_ticket.pk).update(current_level="hos")

    api.force_authenticate(manager)
    figures = api.get(reverse("analytics:analytics")).json()["totals"]

    assert figures["completion_pct"] == pytest.approx(100 / 3, abs=0.1)
    assert (figures["escalated_hos"], figures["escalated_hod"]) == (1, 1)


# ─── Holds: what was put on hold in a period ────────────────────────────────


def _held(ticket, technician, reason, at, then=None, after=None):
    """Put a working ticket on hold `at`, and release it to `then` `after` later; the trail is dated to match."""
    transition_status(ticket, "pending", technician, pending_reason=reason)
    held = TicketLog.objects.filter(ticket=ticket, to_value="pending").latest("id")
    TicketLog.objects.filter(pk=held.pk).update(created_at=at)
    if then:
        transition_status(ticket, then, technician)
        out = TicketLog.objects.filter(ticket=ticket, from_value="pending").latest("id")
        TicketLog.objects.filter(pk=out.pk).update(created_at=at + after)


@pytest.fixture
def plumber(nrb, plumbing):
    return factories.make_technician("plumber", nrb, [plumbing])


def _working(requester, nrb, trade, technician):
    ticket = factories.make_ticket(requester, nrb, trade)
    claim_ticket(ticket, technician)
    return ticket


def test_the_periods_holds_count_by_reason_with_how_long_the_released_ones_lasted(
    nrb_hos, nrb, electrical, plumbing, requester, nrb_electrician, plumber, priorities
):
    now = timezone.now()
    # Written fewest first, so the order the rows come out in is the sort's.
    _held(_working(requester, nrb, electrical, nrb_electrician), nrb_electrician, "requester_unavailable",
          now - timedelta(days=1))
    _held(_working(requester, nrb, electrical, nrb_electrician), nrb_electrician, "material_not_in_store",
          now - timedelta(days=10), "in_progress", timedelta(days=2))
    _held(_working(requester, nrb, plumbing, plumber), plumber, "material_not_in_store",
          now - timedelta(days=5), "resolved", timedelta(days=1))
    _held(_working(requester, nrb, plumbing, plumber), plumber, "material_not_in_store", now - timedelta(days=2))
    # Placed before the period, so it is not one of the period's holds.
    _held(_working(requester, nrb, electrical, nrb_electrician), nrb_electrician, "location_inaccessible",
          now - timedelta(days=40), "in_progress", timedelta(days=15))

    rows = holds(scoped_ticket_qs(nrb_hos, "hos"), {"from": now - timedelta(days=30), "to": now})

    assert [(r["key"], r["placed"], r["released"], r["still_held"], r["held_seconds_avg"]) for r in rows] == [
        ("material_not_in_store", 3, 2, 1, timedelta(days=1.5).total_seconds()),
        ("requester_unavailable", 1, 0, 1, None),
    ]
    assert rows[0]["label"] == "Material not in store"
    assert [(t["label"], t["total"]) for t in rows[0]["trades"]] == [(plumbing.name, 2), (electrical.name, 1)]


def test_a_hold_released_after_the_period_ends_was_still_held_in_it(
    nrb_hos, nrb, electrical, requester, nrb_electrician, priorities
):
    now = timezone.now()
    _held(_working(requester, nrb, electrical, nrb_electrician), nrb_electrician, "material_not_in_store",
          now - timedelta(days=10), "in_progress", timedelta(days=2))
    # Placed after the period, so not one of its holds.
    _held(_working(requester, nrb, electrical, nrb_electrician), nrb_electrician, "material_not_in_store",
          now - timedelta(days=5))

    [row] = holds(scoped_ticket_qs(nrb_hos, "hos"), {"from": now - timedelta(days=30), "to": now - timedelta(days=9)})

    assert (row["placed"], row["released"], row["still_held"], row["held_seconds_avg"]) == (1, 0, 1, None)


def test_a_new_reason_for_a_hold_is_a_second_hold_and_ends_the_first(
    nrb_hos, nrb, electrical, requester, nrb_electrician, priorities
):
    ticket = _working(requester, nrb, electrical, nrb_electrician)
    transition_status(ticket, "pending", nrb_electrician, pending_reason="material_not_in_store")
    transition_status(ticket, "pending", nrb_electrician, pending_reason="requester_unavailable")
    # The first hold ends in the instant the second begins.
    first = TicketLog.objects.get(ticket=ticket, hold_reason="material_not_in_store")
    TicketLog.objects.filter(ticket=ticket, created_at__gte=first.created_at).update(created_at=first.created_at)

    now = timezone.now()
    rows = {r["key"]: r for r in holds(scoped_ticket_qs(nrb_hos, "hos"), {"from": now - timedelta(days=1), "to": now})}

    assert (rows["material_not_in_store"]["released"], rows["material_not_in_store"]["held_seconds_avg"]) == (1, 0)
    assert (rows["requester_unavailable"]["released"], rows["requester_unavailable"]["still_held"]) == (0, 1)


def test_the_periods_holds_stay_inside_the_callers_scope(
    nrb_hos, msa, msa_requester, electrical, msa_electrician, priorities
):
    ticket = factories.make_ticket(msa_requester, msa, electrical)
    claim_ticket(ticket, msa_electrician)
    transition_status(ticket, "pending", msa_electrician, pending_reason="material_not_in_store")

    now = timezone.now()
    assert holds(scoped_ticket_qs(nrb_hos, "hos"), {"from": now - timedelta(days=1), "to": now}) == []


def test_each_hold_ends_at_the_ticket_s_next_move_out_of_hold_not_a_later_one(
    nrb_hos, nrb, electrical, requester, nrb_electrician, priorities
):
    ticket = _working(requester, nrb, electrical, nrb_electrician)
    now = timezone.now()
    _held(ticket, nrb_electrician, "material_not_in_store", now - timedelta(days=10), "in_progress", timedelta(hours=2))
    _held(ticket, nrb_electrician, "material_not_in_store", now - timedelta(days=5), "in_progress", timedelta(hours=6))

    [row] = holds(scoped_ticket_qs(nrb_hos, "hos"), {"from": now - timedelta(days=30), "to": now})

    assert (row["placed"], row["released"], row["held_seconds_avg"]) == (2, 2, timedelta(hours=4).total_seconds())

