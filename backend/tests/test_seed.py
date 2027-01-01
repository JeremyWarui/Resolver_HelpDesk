"""The demo data `seed` writes follows the same routing rules as the API."""

import io
import os
from unittest import mock

import pytest
from django.core.management import call_command
from django.test import override_settings
from django.db.models import F

from apps.org.models import ServiceItem
from apps.tickets.models import Ticket
from tests import factories

SEED_PASSWORD = factories.a_password()

pytestmark = pytest.mark.django_db


@pytest.fixture(scope="module")
def seeded(django_db_setup, django_db_blocker, tmp_path_factory):
    """Seed once for the module; every test reads the same demo data, then it goes."""
    media = tmp_path_factory.mktemp("media")
    seed_env = {"SEED_DEFAULT_PASSWORD": SEED_PASSWORD}
    with django_db_blocker.unblock(), override_settings(MEDIA_ROOT=str(media)), \
            mock.patch.dict(os.environ, seed_env):
        call_command("seed", stdout=io.StringIO())
    yield
    with django_db_blocker.unblock():
        call_command("flush", interactive=False, stdout=io.StringIO())


def test_every_seeded_account_signs_in_with_the_seed_password(seeded):
    from django.contrib.auth import get_user_model

    users = get_user_model().objects.all()
    assert users.count() > 40
    for user in users:
        assert user.check_password(SEED_PASSWORD), user.email
        assert not user.check_password("wrong-password"), user.email


def test_most_seeded_accounts_have_a_phone_of_their_own_some_none_and_cards_carry_it(seeded):
    from django.contrib.auth import get_user_model

    from apps.tickets.models import JobCard

    phones = list(get_user_model().objects.values_list("phone", flat=True))
    given = [p for p in phones if p]
    assert 0 < len(phones) - len(given) < len(given)
    assert len(set(given)) == len(given)
    assert get_user_model().objects.get(email="caroline.wafula@ksg.ac.ke").phone, "the e2e requester has one"
    assert not JobCard.objects.exclude(contact_phone=F("raised_by__phone")).exists()
    assert JobCard.objects.filter(contact_phone="").exists()


def test_every_demo_ticket_is_raised_on_a_card_and_some_cards_carry_several(seeded):
    from collections import Counter

    from apps.common.demo_data import DEMO_TICKET_COUNT

    tickets = Ticket.objects.all()
    assert tickets.count() == DEMO_TICKET_COUNT
    assert not tickets.filter(job_card__isnull=True).exists()
    sizes = Counter(tickets.values_list("job_card", flat=True))
    assert any(n > 1 for n in sizes.values())
    for ticket in tickets.filter(job_card__isnull=False).select_related("job_card"):
        assert ticket.ticket_no.startswith(f"{ticket.job_card.card_no}/"), ticket.ticket_no


def test_every_demo_ticket_is_at_its_requesters_own_campus(seeded):
    tickets = Ticket.objects.all()

    assert not tickets.exclude(requester_campus=F("raised_by__campus")).exists()
    assert not tickets.exclude(facility__campus=F("requester_campus")).exists()
    assert not tickets.exclude(ticket_no__contains=F("requester_campus__code")).exists()


def test_every_rated_demo_ticket_is_closed(seeded):
    rated = Ticket.objects.filter(rated_at__isnull=False)
    assert rated.exists()
    assert set(rated.values_list("status", flat=True)) == {"closed"}


def test_a_demo_requester_hears_of_a_comment_only_once_they_may_read_it(seeded):
    """Requesters read comments while held or resolved, so that is when they hear."""
    from apps.notifications.models import Notification

    told = Notification.objects.filter(event_type="comment_added").select_related("ticket")
    to_requesters = [n for n in told if n.ticket and n.user_id == n.ticket.raised_by_id]
    assert to_requesters, "the seed holds requester-readable comments"
    for n in to_requesters:
        held = n.ticket.paused_at is not None and n.created_at >= n.ticket.paused_at
        settled = n.ticket.resolved_at is not None and n.created_at >= n.ticket.resolved_at
        assert held or settled, n.ticket.ticket_no


def test_some_settled_demo_jobs_were_held_once_with_their_clock_moved_out_by_the_hold(seeded):
    from apps.notifications.models import Notification
    from apps.tickets.models import TERMINAL_STATUSES, TicketLog

    placed = TicketLog.objects.filter(to_value="pending")
    assert not placed.filter(hold_reason="").exists(), "every hold names its reason"
    past = placed.filter(ticket__status__in=TERMINAL_STATUSES).select_related("ticket")
    assert past.count() >= 5 and len({h.hold_reason for h in past}) >= 3
    for hold in past:
        ticket = hold.ticket
        out = TicketLog.objects.get(ticket=ticket, from_value="pending")
        assert ticket.accumulated_pause == out.created_at - hold.created_at, ticket.ticket_no
        assert ticket.resolved_at > out.created_at
        # The hold moves the resolution target out and leaves the response target, as `transition_status` does.
        response_due, resolution_due = ticket.priority.due_dates(ticket.clock_started_at)
        assert (ticket.response_due_at, ticket.resolution_due_at) == (
            response_due, resolution_due + ticket.accumulated_pause), ticket.ticket_no
        # The requester hears of the hold and of work resuming: a card's message lists each job it covers.
        told = Notification.objects.filter(user=ticket.raised_by, event_type="ticket_status_changed")
        for to in ("pending", "in_progress"):
            assert any(ticket.pk in {j["id"] for j in n.jobs} for n in told.filter(to_status=to)), (ticket.ticket_no, to)
        # Nobody comments on a job while it is held without the requester hearing of it.
        assert not ticket.comments.filter(created_at__gte=hold.created_at, created_at__lt=out.created_at).exists()


def test_a_demo_escalation_message_is_dated_as_its_step_on_the_trail(seeded):
    from apps.notifications.models import Notification
    from apps.tickets.models import TicketLog

    steps = TicketLog.objects.filter(event_type="escalated")
    assert steps.exists()
    for step in steps:
        told = Notification.objects.filter(ticket=step.ticket, event_type="ticket_escalated", user=step.level_user)
        assert [n.created_at for n in told] == [step.created_at], step.ticket.ticket_no


def test_demo_comments_are_on_their_thread_and_not_the_trail(seeded):
    from apps.tickets.models import TicketComment, TicketLog

    assert TicketComment.objects.exists()
    assert not TicketLog.objects.filter(event_type="comment_added").exists()


def test_a_demo_handover_note_reaches_the_technician_only(seeded):
    from apps.notifications.models import Notification

    handed = Notification.objects.filter(event_type="ticket_assigned").exclude(note="")
    assert handed.exists()
    for n in handed.select_related("ticket"):
        assert n.user_id == n.ticket.assigned_to_id, n.ticket.ticket_no


def test_every_demo_priority_above_low_was_set_by_the_hos_as_they_assigned_it(seeded):
    """`assign_ticket` writes the priority change just before the assignment."""
    from datetime import timedelta

    from apps.tickets.models import TicketLog

    raised = Ticket.objects.exclude(priority__name="Low").exclude(status="open")
    assert raised.exists()
    for ticket in raised:
        change = TicketLog.objects.get(ticket=ticket, event_type="priority_changed")
        assert (change.from_value, change.to_value) == ("Low", ticket.priority.name)
        assert change.actor.role_assignment.role == "hos", ticket.ticket_no
        assigned = TicketLog.objects.get(ticket=ticket, event_type="assigned")
        assert assigned.actor_id == change.actor_id, ticket.ticket_no
        assert assigned.created_at - change.created_at == timedelta(seconds=1)


def test_a_demo_claim_is_one_moment_that_ends_in_progress(seeded):
    """`claim_ticket` logs the assignment and both hops together, and never stops at assigned."""
    from apps.tickets.models import TicketLog

    # A claim is the one assignment its own technician makes.
    assignments = TicketLog.objects.filter(event_type="assigned").select_related("ticket")
    claims = [a for a in assignments if a.actor_id == a.ticket.assigned_to_id]
    assert claims
    for claim in claims:
        hops = TicketLog.objects.filter(
            ticket=claim.ticket, event_type="status_changed", created_at=claim.created_at,
        ).values_list("from_value", "to_value")
        assert set(hops) == {("open", "assigned"), ("assigned", "in_progress")}, claim.ticket.ticket_no
        assert claim.ticket.status != "assigned"
        assert claim.ticket.priority.name == "Low"


def test_every_demo_trail_runs_in_the_order_the_app_writes_it(seeded):
    """Raised, then assigned, then started, then held or resolved, then closed;
    every comment before the ticket settled."""
    from apps.tickets.models import TicketComment, TicketLog

    for ticket in Ticket.objects.all():
        logs = TicketLog.objects.filter(ticket=ticket)
        # The first row of each kind: a held job that resumed has two rows into in_progress.
        at = lambda **kw: logs.filter(**kw).order_by("created_at").values_list("created_at", flat=True).first()  # noqa: E731
        created = at(event_type="created")
        assigned = at(event_type="assigned")
        started = at(event_type="status_changed", to_value="in_progress")
        held = at(event_type="status_changed", to_value="pending")
        resolved = at(event_type="resolved")
        closed = at(event_type="closed")
        steps = [t for t in (created, assigned, started, held or resolved, closed) if t]
        assert steps == sorted(steps), ticket.ticket_no
        if ticket.status == "pending":
            assert started and held, ticket.ticket_no
        if ticket.resolved_at:
            assert started and ticket.resolved_at > started, ticket.ticket_no
            late = TicketComment.objects.filter(ticket=ticket, created_at__gt=ticket.resolved_at)
            assert not late.exists(), ticket.ticket_no


def test_the_demo_has_work_waiting_for_a_technician(seeded):
    # The dashboard's Waiting stage is drawn from these; a demo without any never shows it.
    waiting = Ticket.objects.filter(status="open")
    assert waiting.exists()
    assert all(t.assigned_to_id is None for t in waiting)


def test_every_demo_job_is_on_a_catalogue_problem_offered_where_it_is(seeded):
    # The New Ticket form lists only these, so a demo job on anything else is one no requester could raise.
    assert not ServiceItem.objects.filter(item__isnull=True).exists()
    for ticket in Ticket.objects.select_related("service_item__item", "facility__facility_type"):
        problem = ticket.service_item
        assert problem.is_active, ticket.ticket_no
        offered = set(problem.item.facility_types.values_list("code", flat=True))
        assert ticket.facility.facility_type.code in offered, ticket.ticket_no
