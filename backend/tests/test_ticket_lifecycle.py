"""Status transitions, the SLA clock, and who may drive them.

`open` means unassigned, so reopen clears the assignee — claim and assign both
rely on it. `pending` freezes the SLA clock.
"""

from datetime import timedelta

import pytest
from django.urls import reverse
from django.utils import timezone

from apps.notifications.models import Notification
from apps.tickets.models import Ticket, TicketLog
from tests import factories
from apps.tickets.lifecycle import TransitionError, transition_status

pytestmark = pytest.mark.django_db


def advance(ticket, *statuses, actor=None, reason=""):
    for status in statuses:
        transition_status(ticket, status, actor=actor, reason=reason)
    return ticket


@pytest.mark.parametrize(
    "current,target",
    [
        ("open", "resolved"),  # cannot skip the work
        ("open", "in_progress"),
        ("assigned", "closed"),
        ("in_progress", "open"),  # reopen is only from resolved/closed
        ("closed", "resolved"),
        ("pending", "closed"),
    ],
)
def test_illegal_transitions_are_refused(assigned_ticket, current, target):
    for field, value in factories.at_status(current).items():
        setattr(assigned_ticket, field, value)
    assigned_ticket.save(update_fields=["status", "pending_reason"])
    with pytest.raises(TransitionError):
        transition_status(assigned_ticket, target, actor=None)


def test_pending_requires_a_reason(assigned_ticket, nrb_electrician):
    advance(assigned_ticket, "in_progress", actor=nrb_electrician)
    with pytest.raises(TransitionError):
        transition_status(assigned_ticket, "pending", actor=nrb_electrician)


def test_pending_freezes_the_clock(assigned_ticket, nrb_electrician):
    advance(assigned_ticket, "in_progress", actor=nrb_electrician)
    transition_status(
        assigned_ticket,
        "pending",
        actor=nrb_electrician,
        pending_reason="material_not_in_store",
    )
    assert assigned_ticket.paused_at is not None


def test_resuming_pushes_the_deadline_out_by_the_paused_time(
    assigned_ticket,
    nrb_electrician,
):
    """A ticket parked for two days must not owe those two days back."""
    advance(assigned_ticket, "in_progress", actor=nrb_electrician)
    transition_status(
        assigned_ticket,
        "pending",
        actor=nrb_electrician,
        pending_reason="material_not_in_store",
    )

    paused_for = timedelta(days=2)
    assigned_ticket.paused_at = timezone.now() - paused_for
    original_due = assigned_ticket.resolution_due_at
    response_due = assigned_ticket.response_due_at
    assigned_ticket.save(update_fields=["paused_at"])

    transition_status(assigned_ticket, "in_progress", actor=nrb_electrician)

    assert assigned_ticket.paused_at is None
    assert assigned_ticket.accumulated_pause >= paused_for
    # Within a second — `now` moves between the two calls.
    assert abs(
        (assigned_ticket.resolution_due_at - original_due) - paused_for
    ) < timedelta(seconds=5)
    # The job was assigned before it was held, so its response was made: that target stays.
    assert assigned_ticket.response_due_at == response_due


def test_reopen_clears_the_assignee(assigned_ticket, nrb_electrician):
    """`open` is the unassigned state — claim and assign both depend on it."""
    advance(assigned_ticket, "in_progress", "resolved", actor=nrb_electrician)
    transition_status(assigned_ticket, "open", actor=nrb_electrician, reason="Still broken.")

    assert assigned_ticket.status == "open"
    assert assigned_ticket.assigned_to_id is None


def test_reopen_restarts_the_sla_and_drops_stale_timestamps(
    assigned_ticket,
    nrb_electrician,
):
    """Leaving resolved_at set on a live ticket would corrupt both the breach
    flag and every resolved-time metric."""
    advance(assigned_ticket, "in_progress", "resolved", actor=nrb_electrician)
    resolved_due = assigned_ticket.resolution_due_at

    transition_status(assigned_ticket, "open", actor=nrb_electrician, reason="Still broken.")

    assert assigned_ticket.resolved_at is None
    assert assigned_ticket.paused_at is None
    assert assigned_ticket.accumulated_pause == timedelta(0)
    assert assigned_ticket.resolution_due_at > resolved_due


@pytest.mark.parametrize("settled", ["resolved", "closed"])
def test_reopen_drops_the_ticket_back_to_the_technician_level(
    assigned_ticket, nrb_electrician, nrb_hos, nrb_hod, settled
):
    """A reopened ticket starts over; one that had reached the HOD must not sit
    on the HOD's escalated list from the moment it reopens."""
    path = ("in_progress", "resolved") + (("closed",) if settled == "closed" else ())
    advance(assigned_ticket, *path, actor=nrb_electrician)
    Ticket.objects.filter(pk=assigned_ticket.pk).update(current_level="hod")
    assigned_ticket.refresh_from_db()

    transition_status(assigned_ticket, "open", actor=nrb_electrician, reason="Still broken.")
    assigned_ticket.refresh_from_db()

    assert assigned_ticket.current_level == "technician"
    assert factories.escalate(assigned_ticket, timezone.now()) is False


def _post_status(api, ticket, status, **extra):
    return api.post(
        reverse("ticket-status", args=[ticket.pk]),
        {"status": status, **extra},
        format="json",
    )


def _act(api, action, ticket):
    url, body, fmt = {
        "start": ("ticket-status", {"status": "in_progress"}, "json"),
        "resolve": ("ticket-status", {"status": "resolved"}, "json"),
        "claim": ("ticket-claim", {}, "json"),
        "comment": ("ticket-comments", {"body": "Any news?"}, "json"),
        "escalate": ("ticket-escalate", {"note": "Taking too long."}, "json"),
        "upload": ("ticket-attachments", {"files": factories.an_image()}, "multipart"),
    }[action]
    return api.post(reverse(url, args=[ticket.pk]), body, format=fmt)


@pytest.mark.parametrize(
    "who, action, status",
    [
        # The manager reads every job and acts on none.
        ("manager", "start", "assigned"),
        ("manager", "claim", "open"),
        ("manager", "comment", "in_progress"),
        ("manager", "escalate", "in_progress"),
        ("manager", "upload", "open"),
        # Campus scope grants sight of a job, not authority over it.
        ("bystander", "start", "assigned"),
        ("bystander", "comment", "assigned"),
        ("nrb_hos", "start", "assigned"),
        ("nrb_hod", "start", "assigned"),
        ("admin_user", "start", "assigned"),
        ("nrb_hos", "resolve", "in_progress"),
        ("nrb_hod", "resolve", "in_progress"),
        ("admin_user", "resolve", "in_progress"),
        # The requester closes and reopens, and never does the work.
        ("requester", "start", "assigned"),
        ("requester", "claim", "open"),
    ],
)
def test_only_the_assignee_drives_a_ticket(
    api, request, nrb, electrical, nrb_electrician, nrb_electrical_ticket, media, who, action, status
):
    ticket = nrb_electrical_ticket
    holder = None if status == "open" else nrb_electrician
    factories.hand_to(ticket, holder, status)
    actor = factories.make_technician("bystander", nrb, [electrical]) if who == "bystander" else request.getfixturevalue(who)
    api.force_authenticate(actor)

    assert _act(api, action, ticket).status_code == 403
    ticket.refresh_from_db()
    assert (ticket.status, ticket.assigned_to, ticket.current_level) == (status, holder, "technician")
    assert not ticket.comments.exists() and not ticket.attachments.exists()


def test_closing_is_the_requesters_not_the_technicians(api, nrb_electrical_ticket, nrb_electrician):
    factories.hand_to(nrb_electrical_ticket, nrb_electrician, "resolved")
    api.force_authenticate(nrb_electrician)

    url = reverse("ticket-status", args=[nrb_electrical_ticket.pk])
    assert api.post(url, {"status": "closed"}).status_code == 403


@pytest.mark.parametrize("settled", ["resolved", "closed"])
def test_an_hos_sends_unrated_work_back(api, nrb_hos, requester, nrb_electrician, assigned_ticket, settled):
    steps = ("in_progress", "resolved") if settled == "resolved" else ("in_progress", "resolved", "closed")
    advance(assigned_ticket, *steps, actor=nrb_electrician)
    api.force_authenticate(nrb_hos)
    assert _post_status(api, assigned_ticket, "open", reason="The leak is back.").status_code == 204

    assigned_ticket.refresh_from_db()
    assert (assigned_ticket.status, assigned_ticket.assigned_to) == ("open", None)
    for told in (requester, nrb_electrician):
        assert Notification.objects.filter(user=told, to_status="open").count() == 1


def test_an_hos_of_another_campus_sends_nothing_back(api, msa_hos, nrb_electrician, assigned_ticket):
    advance(assigned_ticket, "in_progress", "resolved", actor=nrb_electrician)
    api.force_authenticate(msa_hos)
    assert _post_status(api, assigned_ticket, "open", reason="Redo it.").status_code == 403


# ─── Claiming ───────────────────────────────────────────────────────────────


def _claim(api, user, ticket):
    api.force_authenticate(user)
    return api.post(reverse("ticket-claim", args=[ticket.pk]))


def test_claim_assigns_and_starts_work(api, nrb_electrician, nrb_electrical_ticket):
    assert _claim(api, nrb_electrician, nrb_electrical_ticket).status_code == 204

    nrb_electrical_ticket.refresh_from_db()
    assert nrb_electrical_ticket.assigned_to_id == nrb_electrician.pk
    assert nrb_electrical_ticket.status == "in_progress"


def test_second_claim_loses(api, nrb, electrical, nrb_electrical_ticket):
    """`claim_ticket` re-reads the row under its lock, so the second of two claims is a 409."""
    first = factories.make_technician("elec_one", nrb, [electrical])
    second = factories.make_technician("elec_two", nrb, [electrical])

    assert _claim(api, first, nrb_electrical_ticket).status_code == 204
    assert _claim(api, second, nrb_electrical_ticket).status_code == 409

    nrb_electrical_ticket.refresh_from_db()
    assert nrb_electrical_ticket.assigned_to_id == first.pk


# ─── Comments ───────────────────────────────────────────────────────────────


def _post_comment(api, ticket, body="hello"):
    return api.post(
        reverse("ticket-comments", args=[ticket.pk]), {"body": body}, format="json"
    )


def test_comments_are_closed_until_a_technician_is_assigned(
    api, nrb_electrical_ticket, nrb_hos
):
    """The thread is the working log of a job in hand. Before anyone holds the
    job there is no work to log, and the HOS is the caller who could otherwise
    open it: they may comment on any ticket at their campus."""
    api.force_authenticate(nrb_hos)
    assert _post_comment(api, nrb_electrical_ticket).status_code == 400
    assert nrb_electrical_ticket.comments.count() == 0


@pytest.mark.parametrize(
    "status", ["in_progress", "pending", "resolved", "closed"]
)
def test_the_requester_may_never_comment_on_their_own_ticket(
    api, assigned_ticket, requester, status
):
    Ticket.objects.filter(pk=assigned_ticket.pk).update(**factories.at_status(status))
    api.force_authenticate(requester)
    assert _post_comment(api, assigned_ticket).status_code == 403
    assert assigned_ticket.comments.count() == 0


@pytest.mark.parametrize(
    "status, readable",
    [
        ("open", False),
        ("assigned", False),
        ("in_progress", False),
        ("pending", True),
        ("resolved", True),
        ("closed", False),
    ],
)
def test_the_requester_reads_the_comments_only_while_pending_or_resolved(
    api, assigned_ticket, nrb_electrician, requester, status, readable
):
    from apps.tickets.models import TicketComment

    TicketComment.objects.create(
        ticket=assigned_ticket, author=nrb_electrician, body="Hinge set ordered"
    )
    Ticket.objects.filter(pk=assigned_ticket.pk).update(**factories.at_status(status))

    api.force_authenticate(requester)
    response = api.get(reverse("ticket-comments", args=[assigned_ticket.pk]))

    if readable:
        assert response.status_code == 200
        assert [c["body"] for c in response.json()["results"]] == ["Hinge set ordered"]
    else:
        assert response.status_code == 403


def _rate(api, ticket, **payload):
    return api.post(
        reverse("ticket-feedback", args=[ticket.pk]), payload, format="json"
    )


def test_rating_a_resolved_ticket_closes_it(
    api, requester, nrb_electrician, nrb_electrical_ticket
):
    """A rated ticket is never left resolved, so it is never offered for rating again."""
    t = factories.resolve(nrb_electrical_ticket, nrb_electrician)

    api.force_authenticate(requester)
    response = _rate(api, t, rating=4, comment="Same morning, sorted.")

    assert response.status_code == 204, response.content
    t.refresh_from_db()
    assert (t.status, t.rating) == ("closed", 4)
    events = list(
        TicketLog.objects.filter(ticket=t).order_by("created_at", "id")
        .values_list("event_type", flat=True)
    )
    assert events[-2:] == ["rated", "closed"]
    assert TicketLog.objects.get(ticket=t, event_type="rated").to_value == "4"
    assert _rate(api, t, rating=1).status_code == 409


def test_nobody_reopens_a_rated_ticket(api, requester, nrb_hos, nrb_electrician, nrb_electrical_ticket):
    t = factories.resolve(nrb_electrical_ticket, nrb_electrician)
    api.force_authenticate(requester)
    assert _rate(api, t, rating=2).status_code == 204

    for person in (requester, nrb_hos):
        api.force_authenticate(person)
        response = _post_status(api, t, "open", reason="Still broken.")
        assert response.status_code == 400 and "rated" in response.json()["detail"]
    t.refresh_from_db()
    assert (t.status, t.rating) == ("closed", 2)


def test_only_the_requester_may_rate_it(
    api,
    requester,
    nrb_electrician,
    nrb_hos,
    nrb_electrical_ticket,
):
    """The IDOR guard only refuses callers out of scope. The technician who did
    the work and the HOS who assigned it are both fully in scope, and neither
    may grade the job — a rating is worth having because exactly one person
    can give it."""
    t = factories.resolve(nrb_electrical_ticket, nrb_electrician)

    for actor in (nrb_electrician, nrb_hos):
        api.force_authenticate(actor)
        assert _rate(api, t, rating=5).status_code == 403


def test_a_settled_ticket_cannot_be_assigned(
    api,
    nrb_hos,
    nrb_electrician,
    nrb_electrical_ticket,
):
    """Assignment is for live work; a settled ticket is reopened first."""
    ticket = nrb_electrical_ticket
    ticket.status = "closed"
    ticket.save(update_fields=["status"])

    [job] = factories.assign(api, nrb_hos, ticket, nrb_electrician).json()["jobs"]

    assert job["ok"] is False
    assert "Reopen it first" in job["reason"]
    ticket.refresh_from_db()
    assert ticket.assigned_to_id is None
    assert ticket.status == "closed"
    assert not ticket.logs.filter(event_type__in=("assigned", "reassigned")).exists()


# ─── Cancelling ─────────────────────────────────────────────────────────────


def _cancel(api, user, ticket, note=""):
    api.force_authenticate(user)
    return api.post(reverse("ticket-cancel", args=[ticket.pk]), {"note": note}, format="json")


def test_the_requester_cancels_a_job_nobody_has(api, requester, nrb_hos, nrb_electrical_ticket):
    response = _cancel(api, requester, nrb_electrical_ticket, "  Fixed it myself.  ")

    assert response.status_code == 204, response.json()
    ticket = Ticket.objects.get(pk=nrb_electrical_ticket.pk)
    assert ticket.status == "cancelled"
    log = TicketLog.objects.get(ticket=ticket, event_type="cancelled")
    assert (log.actor, log.reason) == (requester, "Fixed it myself.")
    from apps.notifications.models import Notification

    told = Notification.objects.get(user=nrb_hos, ticket=ticket)
    assert told.note == "Fixed it myself."


def test_an_assigned_job_cannot_be_cancelled(api, requester, assigned_ticket):
    assert _cancel(api, requester, assigned_ticket).status_code == 409
    assert Ticket.objects.get(pk=assigned_ticket.pk).status == "assigned"


def test_a_cancelled_job_counts_in_no_figure_but_stays_on_the_list(
    api, requester, nrb_hos, nrb_electrical_ticket, nrb_plumbing_ticket
):
    from apps.tickets.lifecycle import cancel_ticket

    cancel_ticket(nrb_electrical_ticket, requester)
    api.force_authenticate(nrb_hos)

    assert api.get(reverse("analytics:overview")).json()["totals"]["total"] == 1
    listed = {r["id"] for r in api.get(reverse("ticket-list")).json()["results"]}
    assert listed == {nrb_electrical_ticket.pk, nrb_plumbing_ticket.pk}
