"""Bulk assign: several jobs to one technician, a result per job, and an undo while its window is open."""

from datetime import timedelta

import pytest
from django.urls import reverse
from django.utils import timezone

from apps.notifications.models import Notification
from apps.tickets.models import BulkAssignment, Ticket, TicketLog

from . import factories

pytestmark = pytest.mark.django_db

ASSIGN = "ticket-bulk-assign"
UNDO = "ticket-bulk-undo"


@pytest.fixture
def two_jobs(requester, nrb, electrical, priorities):
    return [factories.make_ticket(requester, nrb, electrical) for _ in range(2)]


def _assign(api, user, tickets, technician, **extra):
    api.force_authenticate(user)
    jobs = [{"id": t.pk, "holder": t.assigned_to_id, "assigned_to": technician.pk} for t in tickets]
    return api.post(reverse(ASSIGN), {"jobs": jobs, **extra}, format="json")


def _feed(api, user):
    api.force_authenticate(user)
    return api.get(reverse("notifications-list")).json()


def _release(token):
    """The undo window passes."""
    Notification.objects.filter(batch=token).update(held_until=timezone.now() - timedelta(seconds=1))


def test_each_job_is_assigned_and_said_back_in_order(api, nrb_hos, nrb_electrician, two_jobs, critical_priority):
    response = _assign(api, nrb_hos, two_jobs, nrb_electrician, priority=critical_priority.pk, note="Both on the 2nd floor.")

    assert response.status_code == 200, response.json()
    body = response.json()
    assert [(j["id"], j["ok"]) for j in body["jobs"]] == [(t.pk, True) for t in two_jobs]
    assert {j["assignee"]["id"] for j in body["jobs"]} == {nrb_electrician.pk}
    assert body["undo_seconds"] > 0 and body["undo_token"]
    for t in two_jobs:
        t.refresh_from_db()
        assert (t.assigned_to, t.status, t.priority) == (nrb_electrician, "assigned", critical_priority)
        assert TicketLog.objects.get(ticket=t, event_type="assigned").reason == "Both on the 2nd floor."


def test_the_messages_wait_out_the_undo_window(api, nrb_hos, nrb_electrician, two_jobs):
    token = _assign(api, nrb_hos, two_jobs, nrb_electrician).json()["undo_token"]

    before = _feed(api, nrb_electrician)
    _release(token)
    after = _feed(api, nrb_electrician)

    assert (before["results"], before["unread_count"]) == ([], 0)
    assert after["unread_count"] == 2


def test_a_job_someone_else_took_since_is_left_alone_unless_forced(
    api, nrb_hos, nrb, electrical, nrb_electrician, two_jobs
):
    other = factories.make_technician("other.sparky", nrb, [electrical])
    taken = two_jobs[1]
    stale_view = [two_jobs[0], Ticket.objects.get(pk=taken.pk)]
    Ticket.objects.filter(pk=taken.pk).update(assigned_to=other, status="assigned")

    jobs = _assign(api, nrb_hos, stale_view, nrb_electrician).json()["jobs"]

    assert [j["ok"] for j in jobs] == [True, False]
    assert jobs[1]["holder"]["id"] == other.pk
    taken.refresh_from_db()
    assert taken.assigned_to == other

    forced = _assign(api, nrb_hos, [stale_view[1]], nrb_electrician, force=True).json()["jobs"]
    assert forced[0]["ok"] is True


def test_a_technician_who_does_not_cover_a_job_is_refused_it_and_the_rest_go(
    api, nrb_hos, requester, nrb, plumbing, nrb_electrician, two_jobs
):
    pipe = factories.make_ticket(requester, nrb, plumbing)

    jobs = _assign(api, nrb_hos, [two_jobs[0], pipe], nrb_electrician).json()["jobs"]

    assert [j["ok"] for j in jobs] == [True, False]
    assert "does not cover Plumbing" in jobs[1]["reason"]
    pipe.refresh_from_db()
    assert pipe.assigned_to is None


def test_a_job_out_of_scope_is_refused_by_name(api, nrb_hos, msa_electrical_ticket, nrb_electrician, two_jobs):
    jobs = _assign(api, nrb_hos, [two_jobs[0], msa_electrical_ticket], nrb_electrician).json()["jobs"]

    assert [j["ok"] for j in jobs] == [True, False]
    assert jobs[1]["reason"] == "You cannot reach this job."
    msa_electrical_ticket.refresh_from_db()
    assert msa_electrical_ticket.assigned_to is None


@pytest.mark.parametrize("who", ["nrb_electrician", "requester", "manager"])
def test_only_a_section_head_assigns_in_bulk(api, request, nrb_electrician, two_jobs, who):
    assert _assign(api, request.getfixturevalue(who), two_jobs, nrb_electrician).status_code == 403
    assert not Ticket.objects.filter(assigned_to__isnull=False).exists()


def test_nothing_changed_has_nothing_to_undo(api, nrb_hos, requester, nrb, plumbing, nrb_electrician, priorities):
    pipe = factories.make_ticket(requester, nrb, plumbing)
    body = _assign(api, nrb_hos, [pipe], nrb_electrician).json()

    assert "undo_token" not in body
    assert not BulkAssignment.objects.exists() and not Notification.objects.exists()


# ─── Undo ───────────────────────────────────────────────────────────────────


def _undo(api, user, token):
    api.force_authenticate(user)
    return api.post(reverse(UNDO), {"token": token}, format="json")


def test_undo_puts_every_job_back_and_its_messages_are_never_seen(
    api, nrb_hos, nrb_electrician, requester, two_jobs, critical_priority
):
    was = [(t.priority_id, t.resolution_due_at) for t in two_jobs]
    token = _assign(api, nrb_hos, two_jobs, nrb_electrician, priority=critical_priority.pk).json()["undo_token"]

    response = _undo(api, nrb_hos, token)

    assert response.status_code == 204
    for t, (priority, due) in zip(two_jobs, was):
        t.refresh_from_db()
        assert (t.assigned_to, t.status, t.priority_id, t.resolution_due_at) == (None, "open", priority, due)
        assert TicketLog.objects.filter(ticket=t, event_type="unassigned", actor=nrb_hos).exists()
    assert not Notification.objects.filter(user__in=[nrb_electrician, requester]).exists()


def test_undo_puts_a_reassigned_job_back_with_whoever_had_it(api, nrb_hos, nrb, electrical, nrb_electrician, two_jobs):
    first = factories.make_technician("first.sparky", nrb, [electrical])
    Ticket.objects.filter(pk=two_jobs[0].pk).update(assigned_to=first, status="in_progress")
    job = Ticket.objects.get(pk=two_jobs[0].pk)
    token = _assign(api, nrb_hos, [job], nrb_electrician).json()["undo_token"]

    _undo(api, nrb_hos, token)

    job.refresh_from_db()
    assert (job.assigned_to, job.status) == (first, "in_progress")


def test_undo_changes_nothing_if_a_job_has_moved_on(api, nrb_hos, nrb_electrician, two_jobs):
    token = _assign(api, nrb_hos, two_jobs, nrb_electrician).json()["undo_token"]
    Ticket.objects.filter(pk=two_jobs[1].pk).update(status="in_progress")

    response = _undo(api, nrb_hos, token)

    assert response.status_code == 409
    assert two_jobs[1].ticket_no in response.json()["detail"]
    assert Ticket.objects.filter(assigned_to=nrb_electrician).count() == 2
    assert Notification.objects.filter(batch=token).exists()


def test_jobs_of_two_sections_go_to_their_own_technicians_and_one_undo_takes_all_back(
    api, nrb_hos, requester, nrb, electrical, plumbing, nrb_electrician, priorities
):
    plumber = factories.make_technician("the.plumber", nrb, [plumbing])
    light, pipe = (factories.make_ticket(requester, nrb, trade) for trade in (electrical, plumbing))
    api.force_authenticate(nrb_hos)
    jobs = [{"id": light.pk, "holder": None, "assigned_to": nrb_electrician.pk},
            {"id": pipe.pk, "holder": None, "assigned_to": plumber.pk}]

    body = api.post(reverse(ASSIGN), {"jobs": jobs}, format="json").json()

    assert [(j["ok"], j["assignee"]["id"]) for j in body["jobs"]] == [(True, nrb_electrician.pk), (True, plumber.pk)]
    assert _undo(api, nrb_hos, body["undo_token"]).status_code == 204
    assert not Ticket.objects.filter(assigned_to__isnull=False).exists()
    assert not Notification.objects.filter(user__in=[nrb_electrician, plumber]).exists()


def test_undo_keeps_a_priority_set_since(api, nrb_hos, nrb_electrician, two_jobs, critical_priority):
    token = _assign(api, nrb_hos, two_jobs, nrb_electrician).json()["undo_token"]
    api.post(reverse("ticket-priority", args=[two_jobs[0].pk]), {"priority": critical_priority.pk}, format="json")
    two_jobs[0].refresh_from_db()
    due = two_jobs[0].resolution_due_at

    assert _undo(api, nrb_hos, token).status_code == 204

    for job in two_jobs:
        job.refresh_from_db()
        assert (job.assigned_to, job.status) == (None, "open")
    assert (two_jobs[0].priority, two_jobs[0].resolution_due_at) == (critical_priority, due)
    assert two_jobs[1].priority != critical_priority


def test_an_undo_works_once_and_only_inside_its_window(api, nrb_hos, nrb_electrician, two_jobs):
    token = _assign(api, nrb_hos, two_jobs[:1], nrb_electrician).json()["undo_token"]
    assert _undo(api, nrb_hos, token).status_code == 204
    assert _undo(api, nrb_hos, token).status_code == 409

    late = _assign(api, nrb_hos, two_jobs[1:], nrb_electrician).json()["undo_token"]
    BulkAssignment.objects.filter(token=late).update(undo_until=timezone.now() - timedelta(seconds=1))
    assert _undo(api, nrb_hos, late).status_code == 409


def test_only_whoever_assigned_can_undo(api, nrb_hos, nrb_hod, nrb_electrician, two_jobs):
    token = _assign(api, nrb_hos, two_jobs, nrb_electrician).json()["undo_token"]

    assert _undo(api, nrb_hod, token).status_code == 404
    assert _undo(api, nrb_hos, "not-a-token").status_code == 404
    assert Ticket.objects.filter(assigned_to=nrb_electrician).count() == 2
