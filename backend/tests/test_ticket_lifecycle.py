"""Status transitions, the SLA clock, and who may drive them.

`open` means unassigned, so reopen clears the assignee — claim and assign both
rely on it. `pending` freezes the SLA clock.
"""

from datetime import timedelta

import pytest
from django.urls import reverse
from django.utils import timezone

from apps.tickets.models import Ticket, TicketLog
from tests import factories
from apps.tickets.lifecycle import (
    TransitionError,
    assign_ticket,
    transition_status,
)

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


def test_pending_reason_must_be_one_of_the_codes(assigned_ticket, nrb_electrician):
    """A hold names one of the six codes, never free prose."""
    advance(assigned_ticket, "in_progress", actor=nrb_electrician)
    with pytest.raises(TransitionError):
        transition_status(
            assigned_ticket,
            "pending",
            actor=nrb_electrician,
            pending_reason="waiting for the pump",
        )


def test_the_reason_is_cleared_when_work_resumes(assigned_ticket, nrb_electrician):
    """A stale reason on a running ticket would count as blocked work forever."""
    advance(assigned_ticket, "in_progress", actor=nrb_electrician)
    transition_status(
        assigned_ticket,
        "pending",
        actor=nrb_electrician,
        pending_reason="material_not_in_store",
    )
    assert assigned_ticket.pending_reason == "material_not_in_store"

    transition_status(assigned_ticket, "in_progress", actor=nrb_electrician)

    assigned_ticket.refresh_from_db()
    assert assigned_ticket.pending_reason == ""


@pytest.mark.parametrize("status, reason", [
    ("pending", ""),
    ("pending", "waiting for the pump"),
    ("in_progress", "material_not_in_store"),
])
def test_the_database_holds_a_job_only_with_one_of_the_six_reasons(assigned_ticket, status, reason):
    """A write that skips `lifecycle` still cannot leave a hold unexplained, or a reason on a running job."""
    from django.db import IntegrityError, transaction

    with pytest.raises(IntegrityError), transaction.atomic():
        Ticket.objects.filter(pk=assigned_ticket.pk).update(status=status, pending_reason=reason)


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


def test_resolving_stamps_resolved_at(assigned_ticket, nrb_electrician):
    advance(assigned_ticket, "in_progress", "resolved", actor=nrb_electrician)
    assert assigned_ticket.resolved_at is not None


def test_reopen_clears_the_assignee(assigned_ticket, nrb_electrician):
    """`open` is the unassigned state — claim and assign both depend on it."""
    advance(assigned_ticket, "in_progress", "resolved", actor=nrb_electrician)
    transition_status(assigned_ticket, "open", actor=nrb_electrician)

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

    transition_status(assigned_ticket, "open", actor=nrb_electrician)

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

    transition_status(assigned_ticket, "open", actor=nrb_electrician)
    assigned_ticket.refresh_from_db()

    assert assigned_ticket.current_level == "technician"
    assert factories.escalate(assigned_ticket, timezone.now()) is False


def test_a_reopened_ticket_escalates_on_its_new_clock_not_its_first(
    assigned_ticket, nrb_electrician, nrb_hos
):
    """Raised a week ago and reopened now: the escalation timer starts at the
    reopen, the same moment the SLA deadlines restart from."""
    advance(assigned_ticket, "in_progress", "resolved", actor=nrb_electrician)
    factories.age_ticket(assigned_ticket, days=7)

    transition_status(assigned_ticket, "open", actor=nrb_electrician)
    assigned_ticket.refresh_from_db()

    assert timezone.now() - assigned_ticket.clock_started_at < timedelta(minutes=1)
    assert factories.escalate(assigned_ticket, timezone.now()) is False

    hos_minutes = assigned_ticket.priority.escalate_to_hos_minutes
    later = timezone.now() + timedelta(minutes=hos_minutes + 1)
    assert factories.escalate(assigned_ticket, later) is True
    assert assigned_ticket.current_level == "hos"


def test_a_priority_set_after_a_reopen_measures_the_resolution_from_the_reopen(
    nrb_electrical_ticket, nrb_electrician, nrb_hos, critical_priority
):
    """Measured from the original raise, a week-old reopened ticket would get a
    resolution target already in the past. Its response was made the first time,
    so the response target is the first one still."""
    ticket = nrb_electrical_ticket
    assign_ticket(ticket, nrb_electrician, nrb_hos)
    advance(ticket, "in_progress", "resolved", actor=nrb_electrician)
    factories.age_ticket(ticket, days=7)
    ticket.refresh_from_db()
    first_response_due = ticket.response_due_at
    transition_status(ticket, "open", actor=nrb_electrician)
    ticket.refresh_from_db()
    assert ticket.response_due_at == first_response_due

    assign_ticket(ticket, nrb_electrician, nrb_hos, priority=critical_priority)

    assert ticket.resolution_due_at == ticket.clock_started_at + (
        timedelta(minutes=critical_priority.resolution_minutes)
    )
    assert ticket.resolution_due_at > timezone.now()
    assert ticket.response_due_at == first_response_due


def test_a_priority_set_after_a_hold_keeps_the_hold_time_and_the_response_target(
    assigned_ticket, nrb_electrician, nrb_hos, critical_priority
):
    """A new priority on a job already worked moves only its resolution target, and still owes nothing for the hold."""
    advance(assigned_ticket, "in_progress", actor=nrb_electrician)
    transition_status(assigned_ticket, "pending", actor=nrb_electrician, pending_reason="material_not_in_store")
    assigned_ticket.paused_at = timezone.now() - timedelta(days=2)
    assigned_ticket.save(update_fields=["paused_at"])
    transition_status(assigned_ticket, "in_progress", actor=nrb_electrician)
    response_due = assigned_ticket.response_due_at

    assign_ticket(assigned_ticket, nrb_electrician, nrb_hos, priority=critical_priority)
    assigned_ticket.refresh_from_db()

    assert assigned_ticket.resolution_due_at == (
        assigned_ticket.clock_started_at
        + timedelta(minutes=critical_priority.resolution_minutes)
        + assigned_ticket.accumulated_pause
    )
    assert assigned_ticket.response_due_at == response_due


def test_a_priority_set_during_a_hold_counts_the_hold_once_when_it_ends(
    assigned_ticket, nrb_electrician, nrb_hos, critical_priority
):
    advance(assigned_ticket, "in_progress", actor=nrb_electrician)
    transition_status(assigned_ticket, "pending", actor=nrb_electrician, pending_reason="material_not_in_store")
    held_for = timedelta(days=1)
    assigned_ticket.paused_at = timezone.now() - held_for
    assigned_ticket.save(update_fields=["paused_at"])

    assign_ticket(assigned_ticket, nrb_electrician, nrb_hos, priority=critical_priority)
    transition_status(assigned_ticket, "in_progress", actor=nrb_electrician)
    assigned_ticket.refresh_from_db()

    assert abs(assigned_ticket.accumulated_pause - held_for) < timedelta(seconds=5)
    assert assigned_ticket.resolution_due_at == (
        assigned_ticket.clock_started_at
        + timedelta(minutes=critical_priority.resolution_minutes)
        + assigned_ticket.accumulated_pause
    )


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


def test_requester_may_close_their_own_resolved_ticket(
    api,
    assigned_ticket,
    nrb_electrician,
    requester,
):
    advance(assigned_ticket, "in_progress", "resolved", actor=nrb_electrician)
    api.force_authenticate(requester)
    assert _post_status(api, assigned_ticket, "closed").status_code == 204


def test_requester_may_reopen_their_own_ticket(
    api,
    assigned_ticket,
    nrb_electrician,
    requester,
):
    advance(assigned_ticket, "in_progress", "resolved", actor=nrb_electrician)
    api.force_authenticate(requester)
    assert _post_status(api, assigned_ticket, "open").status_code == 204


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


def test_a_posted_comment_keeps_its_text(api, assigned_ticket, nrb_electrician):
    api.force_authenticate(nrb_electrician)
    response = _post_comment(api, assigned_ticket, "  Isolated the circuit  ")

    assert response.status_code == 201
    assert response.json()["body"] == "Isolated the circuit"
    rows = api.get(reverse("ticket-comments", args=[assigned_ticket.pk])).json()["results"]
    assert [r["body"] for r in rows] == ["Isolated the circuit"]


@pytest.mark.parametrize("body", ["", "   "])
def test_an_empty_comment_is_refused(api, assigned_ticket, nrb_electrician, body):
    api.force_authenticate(nrb_electrician)
    assert _post_comment(api, assigned_ticket, body).status_code == 400
    assert assigned_ticket.comments.count() == 0


def test_comments_are_closed_until_a_technician_is_assigned(
    api, nrb_electrical_ticket, nrb_hos
):
    """The thread is the working log of a job in hand. Before anyone holds the
    job there is no work to log, and the HOS is the caller who could otherwise
    open it: they may comment on any ticket at their campus."""
    api.force_authenticate(nrb_hos)
    assert _post_comment(api, nrb_electrical_ticket).status_code == 400
    assert nrb_electrical_ticket.comments.count() == 0


def test_comments_close_permanently_when_the_ticket_closes(
    api,
    assigned_ticket,
    nrb_electrician,
):
    advance(assigned_ticket, "in_progress", "resolved", "closed", actor=nrb_electrician)
    api.force_authenticate(nrb_electrician)
    assert _post_comment(api, assigned_ticket).status_code == 400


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


def test_a_technician_who_raised_and_claimed_a_job_keeps_its_working_log(
    api, nrb, electrical, nrb_electrician, priorities
):
    """Reporting a fault in your own trade does not lock you out of fixing it."""
    own = factories.make_ticket(nrb_electrician, nrb, electrical)
    api.force_authenticate(nrb_electrician)
    assert api.post(reverse("ticket-claim", args=[own.pk])).status_code == 204

    assert _post_comment(api, own, "Isolated the circuit").status_code == 201
    response = api.get(reverse("ticket-comments", args=[own.pk]))
    assert response.status_code == 200
    assert api.get(reverse("ticket-detail", args=[own.pk])).json()[
        "viewer_is_requester"
    ] is False


def test_an_hos_who_raised_a_ticket_on_their_campus_reads_its_log(
    api, nrb, electrical, nrb_hos, nrb_electrician, priorities
):
    own = factories.make_ticket(nrb_hos, nrb, electrical, assigned_to=nrb_electrician, status="in_progress")

    api.force_authenticate(nrb_hos)
    assert api.get(reverse("ticket-comments", args=[own.pk])).status_code == 200
    assert _post_comment(api, own, "Chase stores").status_code == 201


def test_a_technician_who_raised_a_job_outside_their_trade_is_its_requester(
    api, nrb, plumbing, nrb_electrician, nrb_plumber, priorities
):
    """Out of their scope, the electrician is just the person who reported it."""
    own = factories.make_ticket(nrb_electrician, nrb, plumbing, assigned_to=nrb_plumber, status="in_progress")

    api.force_authenticate(nrb_electrician)
    assert api.get(reverse("ticket-comments", args=[own.pk])).status_code == 403
    assert _post_comment(api, own).status_code == 403
    assert api.get(reverse("ticket-detail", args=[own.pk])).json()[
        "viewer_is_requester"
    ] is True


def test_the_requester_sees_the_trail_of_their_own_ticket(
    api, assigned_ticket, nrb_electrician, requester
):
    """The timeline shows the requester what happened to the job, at every status."""
    advance(assigned_ticket, "in_progress", "resolved", actor=nrb_electrician)

    api.force_authenticate(requester)
    response = api.get(reverse("ticket-logs", args=[assigned_ticket.pk]))

    assert response.status_code == 200
    rows = response.json()["results"]
    assert {row["event_type"] for row in rows} == {"status_changed", "resolved"}
    # Who did the work, not just that it happened.
    assert all(row["actor"]["id"] == nrb_electrician.pk for row in rows)


def test_a_comment_is_kept_on_its_thread_and_writes_no_trail_row(api, assigned_ticket, nrb_electrician):
    before = TicketLog.objects.filter(ticket=assigned_ticket).count()

    api.force_authenticate(nrb_electrician)
    response = api.post(
        reverse("ticket-comments", args=[assigned_ticket.pk]), {"body": "Valve ordered."}, format="json"
    )

    assert response.status_code == 201
    assert assigned_ticket.comments.get().body == "Valve ordered."
    assert TicketLog.objects.filter(ticket=assigned_ticket).count() == before


def test_the_migration_drops_the_trails_comment_rows_and_keeps_everything_else(assigned_ticket, nrb_electrician):
    from importlib import import_module

    from django.apps import apps

    from apps.tickets.models import TicketComment

    comment = TicketComment.objects.create(ticket=assigned_ticket, author=nrb_electrician, body="Valve ordered.")
    TicketLog.objects.create(ticket=assigned_ticket, actor=nrb_electrician, event_type="comment_added",
                             to_value=str(comment.pk))
    TicketLog.objects.create(ticket=assigned_ticket, actor=nrb_electrician, event_type="status_changed",
                             from_value="assigned", to_value="in_progress")
    kept = set(TicketLog.objects.exclude(event_type="comment_added").values_list("pk", flat=True))

    import_module("apps.tickets.migrations.0008_comment_events_off_the_trail").drop_comment_rows(apps, None)

    assert set(TicketLog.objects.values_list("pk", flat=True)) == kept
    assert TicketComment.objects.filter(pk=comment.pk).exists()


def test_a_hold_records_its_reason_code_on_the_row_that_starts_it(assigned_ticket, nrb_electrician):
    advance(assigned_ticket, "in_progress", actor=nrb_electrician)
    transition_status(assigned_ticket, "pending", nrb_electrician, pending_reason="material_not_in_store")
    transition_status(assigned_ticket, "pending", nrb_electrician, pending_reason="requester_unavailable")
    transition_status(assigned_ticket, "in_progress", nrb_electrician)

    rows = TicketLog.objects.filter(ticket=assigned_ticket, event_type="status_changed").order_by("id")
    assert [(r.from_value, r.to_value, r.hold_reason) for r in rows] == [
        ("assigned", "in_progress", ""),
        ("in_progress", "pending", "material_not_in_store"),
        ("pending", "in_progress", ""),
        ("in_progress", "pending", "requester_unavailable"),
        ("pending", "in_progress", ""),
    ]


def test_the_migration_reads_each_old_holds_reason_code_from_its_words(assigned_ticket, nrb_electrician):
    from importlib import import_module

    from django.apps import apps

    def hold(reason):
        return TicketLog.objects.create(ticket=assigned_ticket, actor=nrb_electrician, event_type="status_changed",
                                        from_value="in_progress", to_value="pending", reason=reason)

    with_note = hold("Awaiting material — request placed — LPO raised — supplier has not delivered.")
    bare = hold("Requestor was not available")
    unknown = hold("Something else")

    import_module("apps.tickets.migrations.0009_hold_reason_on_the_trail").fill_hold_reasons(apps, None)

    assert [TicketLog.objects.get(pk=r.pk).hold_reason for r in (with_note, bare, unknown)] == [
        "awaiting_material_requested", "requester_unavailable", "",
    ]


def test_the_trail_lists_events_written_in_one_instant_newest_first(api, assigned_ticket, nrb_electrician):
    """A claim writes several rows at one time; the feed keeps them in the order they happened, reversed."""
    when = timezone.now()
    first, second = (
        TicketLog.objects.create(ticket=assigned_ticket, actor=nrb_electrician, event_type="status_changed", to_value=v)
        for v in ("assigned", "in_progress")
    )
    TicketLog.objects.filter(pk__in=[first.pk, second.pk]).update(created_at=when)

    api.force_authenticate(nrb_electrician)
    rows = api.get(reverse("ticket-logs", args=[assigned_ticket.pk])).json()["results"]
    ids = [row["id"] for row in rows if row["id"] in (first.pk, second.pk)]

    assert ids == [second.pk, first.pk]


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


def test_a_ticket_closed_without_a_rating_can_still_be_rated(
    api, requester, nrb_electrician, nrb_electrical_ticket
):
    t = factories.resolve(nrb_electrical_ticket, nrb_electrician)
    transition_status(t, "closed", requester)

    api.force_authenticate(requester)
    assert _rate(api, t, rating=3).status_code == 204
    t.refresh_from_db()
    assert (t.status, t.rating) == ("closed", 3)


def test_a_failed_close_leaves_no_rating_behind(
    api, requester, nrb_electrician, nrb_electrical_ticket, monkeypatch
):
    """The rating and the close are one transaction."""
    from apps.tickets import lifecycle

    t = factories.resolve(nrb_electrical_ticket, nrb_electrician)

    def broken_close(*args, **kwargs):
        raise RuntimeError("close failed")

    monkeypatch.setattr(lifecycle, "transition_status", broken_close)
    api.force_authenticate(requester)
    api.raise_request_exception = False
    assert _rate(api, t, rating=5).status_code == 500

    t.refresh_from_db()
    assert (t.status, t.rated_at) == ("resolved", None)
    assert not TicketLog.objects.filter(ticket=t, event_type="rated").exists()


def test_reopening_clears_the_rating_so_the_next_fix_can_be_rated(
    api, requester, nrb_electrician, nrb_electrical_ticket
):
    t = factories.resolve(nrb_electrical_ticket, nrb_electrician)
    api.force_authenticate(requester)
    assert _rate(api, t, rating=2).status_code == 204

    t.refresh_from_db()
    transition_status(t, "open", requester)
    t.refresh_from_db()
    assert (t.rating, t.rated_at) == (None, None)
    assert TicketLog.objects.filter(ticket=t, event_type="rated").count() == 1

    factories.resolve(t, nrb_electrician)
    assert _rate(api, t, rating=5).status_code == 204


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


def test_an_unresolved_ticket_cannot_be_rated(api, requester, nrb_electrical_ticket):
    """Rating open work would measure an outcome that has not happened."""
    api.force_authenticate(requester)
    assert _rate(api, nrb_electrical_ticket, rating=5).status_code == 400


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



@pytest.mark.parametrize(
    "status, resolved_offset, due_offset, outcome",
    [
        ("closed", -2, -1, "met"),  # finished an hour before the target
        ("closed", -1, -2, "missed"),  # finished an hour after it
        ("in_progress", None, -1, "overdue"),
        ("in_progress", None, 5, None),
    ],
)
def test_the_detail_carries_the_sla_verdict_from_tickets_sla(
    api, requester, nrb, electrical, priorities, status, resolved_offset, due_offset, outcome
):
    now = timezone.now()
    ticket = factories.make_ticket(requester, nrb, electrical)
    Ticket.objects.filter(pk=ticket.pk).update(
        status=status,
        resolution_due_at=now + timedelta(hours=due_offset),
        resolved_at=None if resolved_offset is None else now + timedelta(hours=resolved_offset),
    )
    api.force_authenticate(requester)

    assert api.get(reverse("ticket-detail", args=[ticket.pk])).json()["sla_outcome"] == outcome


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


def test_only_the_requester_cancels(api, nrb_hos, nrb_electrical_ticket):
    assert _cancel(api, nrb_hos, nrb_electrical_ticket).status_code == 403
    assert Ticket.objects.get(pk=nrb_electrical_ticket.pk).status == "open"


def test_a_cancelled_job_is_final(nrb_electrical_ticket, requester, nrb_hos, nrb_electrician):
    from apps.tickets.lifecycle import cancel_ticket, claim_ticket, rate_ticket

    cancel_ticket(nrb_electrical_ticket, requester)
    with pytest.raises(TransitionError):
        transition_status(nrb_electrical_ticket, "open", requester)
    with pytest.raises(TransitionError):
        assign_ticket(nrb_electrical_ticket, nrb_electrician, nrb_hos)
    with pytest.raises(TransitionError):
        claim_ticket(nrb_electrical_ticket, nrb_electrician)
    # A refused claim writes nothing before it is refused.
    assert Ticket.objects.get(pk=nrb_electrical_ticket.pk).assigned_to_id is None
    assert not TicketLog.objects.filter(ticket=nrb_electrical_ticket, event_type="assigned").exists()
    with pytest.raises(TransitionError):
        rate_ticket(nrb_electrical_ticket, requester, 5)


def test_a_cancelled_job_counts_in_no_figure_but_stays_on_the_list(
    api, requester, nrb_hos, nrb_electrical_ticket, nrb_plumbing_ticket
):
    from apps.tickets.lifecycle import cancel_ticket

    cancel_ticket(nrb_electrical_ticket, requester)
    api.force_authenticate(nrb_hos)

    assert api.get(reverse("analytics:analytics")).json()["totals"]["total"] == 1
    listed = {r["id"] for r in api.get(reverse("ticket-list")).json()["results"]}
    assert listed == {nrb_electrical_ticket.pk, nrb_plumbing_ticket.pk}
