"""The escalation check as a scheduled job: each run recorded, and the admin's view of whether the schedule is alive."""

from datetime import timedelta

import pytest
from django.core.management import call_command
from django.test import override_settings
from django.urls import reverse
from django.utils import timezone

from apps.accounts.identity import display_name
from apps.tickets import escalation
from apps.tickets.models import EscalationRun, Ticket, TicketLog
from tests import factories

pytestmark = pytest.mark.django_db

STATUS, RUN = "escalation-status", "escalation-run"


@pytest.fixture
def two_due(nrb_electrical_ticket, nrb_plumbing_ticket, nrb_hos, nrb_hod):
    """One ticket due to climb to the HOS, one already with the HOS and due for the HOD."""
    factories.age_past(nrb_electrical_ticket, "escalate_to_hos_minutes")
    Ticket.objects.filter(pk=nrb_plumbing_ticket.pk).update(current_level="hos")
    factories.age_past(nrb_plumbing_ticket, "escalate_to_hod_minutes")
    return nrb_electrical_ticket, nrb_plumbing_ticket


# ─── A run ──────────────────────────────────────────────────────────────────


def test_the_scheduled_command_records_a_run_by_level(two_due):
    call_command("process_auto_escalations", "--scheduled")

    run = EscalationRun.objects.get()
    assert (run.scheduled, run.started_by, run.to_hos, run.to_hod, run.error) == (True, None, 1, 1, "")
    assert run.finished_at is not None
    levels = set(Ticket.objects.filter(pk__in=[t.pk for t in two_due]).values_list("current_level", flat=True))
    assert levels == {"hos", "hod"}


def test_a_second_run_moves_nothing_already_moved(two_due):
    call_command("process_auto_escalations")
    call_command("process_auto_escalations")

    second = EscalationRun.objects.first()
    assert (second.to_hos, second.to_hod) == (0, 0)
    assert TicketLog.objects.filter(event_type="escalated").count() == 2


def test_a_ticket_that_fails_is_skipped_and_named_and_the_rest_still_climb(monkeypatch, two_due):
    real = escalation.next_step
    bad = two_due[0].pk

    def fails_on_one(ticket, now):
        if ticket.pk == bad:
            raise RuntimeError("priority missing")
        return real(ticket, now)

    monkeypatch.setattr(escalation, "next_step", fails_on_one)

    run = escalation.record_run()

    assert run.finished_at is not None
    assert run.error == f"ticket {bad}: RuntimeError: priority missing"
    assert (run.to_hos, run.to_hod) == (0, 1)
    assert Ticket.objects.get(pk=bad).current_level == "technician"
    assert Ticket.objects.get(pk=two_due[1].pk).current_level == "hod"


# ─── Whether the schedule is alive ──────────────────────────────────────────


# Each run is (started, finished, error): minutes ago, None for a run that
# never finished. The answer is the state and which run it names, by position.
SCHEDULES = {
    "never ran": ([], ("never", None)),
    "first run still going": ([(0, None, "")], ("running", None)),
    "ran within four intervals": ([(59, 59, "")], ("running", 0)),
    "nothing for four intervals": ([(61, 61, "")], ("stale", 0)),
    "latest run failed": ([(30, 0, ""), (0, None, "RuntimeError: boom")], ("failing", 0)),
    "a success after a failure": ([(30, None, "RuntimeError: boom"), (0, 0, "")], ("running", 1)),
    # The hung run was stopped at four intervals; the one after it is going now.
    "a run killed at its time limit": ([(120, 120, ""), (70, None, ""), (5, None, "")], ("failing", 0)),
    "a finished run skipped a ticket": ([(0, 0, "ticket 7: RuntimeError: x")], ("failing", 0)),
    "an old killed run, then good runs": ([(4320, None, ""), (10, 10, ""), (1, None, "")], ("running", 1)),
    "failed, then stopped": ([(4320, 4320, "ticket 1: X")], ("stale", 0)),
    "stopped before any run finished": ([(180, None, "RuntimeError: x")], ("stale", None)),
}


@override_settings(ESCALATION_INTERVAL_MINUTES=15)
@pytest.mark.parametrize("runs, expected", SCHEDULES.values(), ids=SCHEDULES.keys())
def test_the_schedule_state_reads_the_scheduled_runs(db, runs, expected):
    now = timezone.now()
    made = [
        EscalationRun.objects.create(
            scheduled=True,
            started_at=now - timedelta(minutes=started),
            finished_at=None if finished is None else now - timedelta(minutes=finished),
            error=error,
        )
        for started, finished, error in runs
    ]
    state, index = expected

    assert escalation.schedule_state() == (state, None if index is None else made[index])


# ─── The admin's endpoints ──────────────────────────────────────────────────


@pytest.mark.parametrize("who", ["manager", "nrb_hod", "nrb_hos", "nrb_electrician", "requester"])
@pytest.mark.parametrize("name,method", [(STATUS, "get"), (RUN, "post")])
def test_only_the_admin_reaches_the_escalation_check(api, request, who, name, method):
    api.force_authenticate(request.getfixturevalue(who))
    assert getattr(api, method)(reverse(name)).status_code == 403
    assert not EscalationRun.objects.exists()


def test_run_now_records_the_admin_who_started_it(api, admin_user, two_due):
    api.force_authenticate(admin_user)

    response = api.post(reverse(RUN))

    assert response.status_code == 201
    row = response.json()
    assert (row["to_hos"], row["to_hod"]) == (1, 1)
    assert row["started_by"] == display_name(admin_user)
    assert EscalationRun.objects.get().started_by == admin_user
