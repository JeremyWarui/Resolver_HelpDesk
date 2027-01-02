"""Notifications: which events write them, to whom, and the feed that reads them."""

import pytest
from django.urls import reverse

from apps.notifications.models import Notification
from tests import factories

pytestmark = pytest.mark.django_db


def _for(user, event=None):
    qs = Notification.objects.filter(user=user)
    return qs.filter(event_type=event) if event else qs


def test_the_feed_is_the_callers_own(api, requester, nrb_hos, nrb_electrical_ticket):
    Notification.objects.create(
        user=nrb_hos, event_type="ticket_created", title="t", body="b"
    )
    api.force_authenticate(requester)
    body = api.get(reverse("notifications-list")).json()
    assert body["results"] == []
    assert body["unread_count"] == 0


def test_another_users_notification_cannot_be_marked_read(api, requester, nrb_hos):
    theirs = Notification.objects.create(
        user=nrb_hos, event_type="ticket_created", title="t", body="b"
    )
    api.force_authenticate(requester)
    # reverse(), not a literal path: a slashless literal asserts against
    # APPEND_SLASH's 301 instead of the 404 the view returns.
    url = reverse("notification-mark-read", args=[theirs.pk])
    assert api.patch(url).status_code == 404
    theirs.refresh_from_db()
    assert theirs.read is False


@pytest.mark.parametrize(
    "status, requester_told",
    [
        ("assigned", False),
        ("in_progress", False),
        ("pending", True),
        ("resolved", True),
    ],
)
def test_a_comment_reaches_the_requester_only_when_they_may_read_it(
    nrb_electrical_ticket, nrb_electrician, nrb_hos, requester, status, requester_told
):
    """The requester is told of a comment exactly when the comments endpoint
    would show it to them; the assignee is told whenever someone else posts."""
    from apps.notifications.notify import emit_comment_added
    from apps.tickets.models import TicketComment

    factories.hand_to(nrb_electrical_ticket, nrb_electrician, status)
    comment = TicketComment.objects.create(
        ticket=nrb_electrical_ticket, author=nrb_hos, body="Parts ordered"
    )

    emit_comment_added(nrb_electrical_ticket, comment)

    assert _for(requester, "comment_added").exists() is requester_told
    assert _for(nrb_electrician, "comment_added").count() == 1


def test_a_requester_is_shown_a_new_comment_only_while_they_can_read_it(
    api, nrb_electrical_ticket, nrb_electrician, nrb_hos, requester
):
    from apps.notifications.notify import emit_comment_added
    from apps.tickets.models import Ticket, TicketComment

    factories.hand_to(nrb_electrical_ticket, nrb_electrician, "pending")
    emit_comment_added(nrb_electrical_ticket, TicketComment.objects.create(
        ticket=nrb_electrical_ticket, author=nrb_hos, body="Parts ordered"))
    api.force_authenticate(requester)
    new = lambda: api.get(reverse("ticket-list"), {"mine": 1}).json()["results"][0]["new_comments"]  # noqa: E731

    assert new() == 1
    Ticket.objects.filter(pk=nrb_electrical_ticket.pk).update(status="in_progress", pending_reason="", paused_at=None)
    assert new() == 0


def test_a_failing_notification_never_breaks_the_action(
    monkeypatch, nrb_electrical_ticket, nrb_electrician, nrb_hos
):
    """The row is the courtesy, the ticket is the work. The guard sits at the
    emitter boundary, so it has to hold for an error raised before the insert
    as well as inside it."""
    from apps.notifications import notify
    from apps.tickets.lifecycle import assign_ticket, transition_status

    def explode(*args, **kwargs):
        raise RuntimeError("the feed is down")

    monkeypatch.setattr(notify, "_notify_users", explode)

    assign_ticket(nrb_electrical_ticket, nrb_electrician, nrb_hos)
    transition_status(nrb_electrical_ticket, "in_progress", nrb_electrician)

    nrb_electrical_ticket.refresh_from_db()
    assert nrb_electrical_ticket.status == "in_progress"
    assert nrb_electrical_ticket.assigned_to_id == nrb_electrician.pk
    assert Notification.objects.count() == 0


def _note(user, event="ticket_status_changed", read=False):
    return Notification.objects.create(
        user=user, event_type=event, title="t", body="b", read=read
    )


def test_the_feed_pages_with_before_and_says_when_there_is_more(api, requester):
    notes = [_note(requester) for _ in range(53)]
    api.force_authenticate(requester)

    first = api.get(reverse("notifications-list")).json()
    assert len(first["results"]) == 50
    assert first["has_more"] is True
    assert first["results"][0]["id"] == notes[-1].pk

    second = api.get(
        reverse("notifications-list"), {"before": first["results"][-1]["id"]}
    ).json()
    assert [n["id"] for n in second["results"]] == [n.pk for n in reversed(notes[:3])]
    assert second["has_more"] is False


def test_unread_count_ignores_the_type_and_paging_filters(api, requester):
    _note(requester, "ticket_assigned")
    newest = _note(requester, "comment_added")
    _note(requester, "comment_added", read=True)
    api.force_authenticate(requester)
    url = reverse("notifications-list")

    by_type = api.get(url, {"event_type": "comment_added"}).json()
    paged = api.get(url, {"before": newest.pk}).json()

    assert by_type["unread_count"] == 2
    assert paged["unread_count"] == 2


# ─── One message per job card per update ────────────────────────────────────


@pytest.fixture
def card_jobs(api, requester, nrb, electrical, somewhere, priorities):
    """Three jobs on one card, raised through the API."""
    item = factories.make_service_item(electrical, "Lighting fault")
    api.force_authenticate(requester)
    body = api.post(
        reverse("job-card-create"),
        {"jobs": [{"service_item": item.pk, "location": {**somewhere, "detail": f"Room {n}"}} for n in (1, 2, 3)]},
        format="json",
    ).json()
    from apps.tickets.models import Ticket

    return body["card_no"], [Ticket.objects.get(pk=j["id"]) for j in body["jobs"]]


def _feed(api, user):
    api.force_authenticate(user)
    return api.get(reverse("notifications-list")).json()["results"]


def test_jobs_resolved_on_one_card_arrive_as_one_message(api, requester, nrb_electrician, card_jobs):
    card_no, jobs = card_jobs
    factories.resolve(jobs[0], nrb_electrician, "Replaced the bulb holder.", notify=False)
    factories.resolve(jobs[2], nrb_electrician, "Socket rewired.", notify=False)

    (message,) = [n for n in _feed(api, requester) if n["event_type"] == "ticket_resolved"]

    assert message["card_no"] == card_no
    assert message["title"] == f"{card_no} 2 jobs have been resolved"
    assert message["jobs"] == [
        {"no": "/1", "item": "Lighting fault", "where": "Room 1", "note": "Replaced the bulb holder."},
        {"no": "/3", "item": "Lighting fault", "where": "Room 3", "note": "Socket rewired."},
    ]
    assert message["to_rate"] == 2
