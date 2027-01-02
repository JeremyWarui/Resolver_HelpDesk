"""Notifications as messages: the job, what happened to it, and what was written.

Each typed note reaches the people it was written for: the HOS's handover
note the technician, a progress note the requester, a hold's reason and note
the requester and the HOS, a resolution note the requester and the HOS. One
action sends one message to each recipient, and nobody hears of their own act.
"""

import pytest
from django.urls import reverse

from apps.accounts.identity import display_name
from apps.notifications.models import Notification
from tests import factories

pytestmark = pytest.mark.django_db


def _inbox(user):
    return list(Notification.objects.filter(user=user).order_by("pk"))


@pytest.fixture
def working(api, nrb_hos, nrb_electrician, nrb_electrical_ticket):
    """A ticket assigned and started, with every inbox emptied."""
    factories.assign_ok(api, nrb_hos, nrb_electrical_ticket, nrb_electrician)
    factories.move(api, nrb_electrician, nrb_electrical_ticket, "in_progress", reason="On site now")
    Notification.objects.all().delete()
    return nrb_electrical_ticket


def test_the_handover_note_reaches_the_technician_and_not_the_requester(
    api, nrb_hos, nrb_electrician, nrb_electrical_ticket, requester
):
    factories.assign_ok(api, nrb_hos, nrb_electrical_ticket, nrb_electrician, note="Check the breaker first")

    [to_tech] = _inbox(nrb_electrician)
    assert to_tech.note == "Check the breaker first"
    assert to_tech.actor == nrb_hos
    [to_requester] = _inbox(requester)
    assert to_requester.note == ""
    assert to_requester.title == f"{nrb_electrical_ticket.ticket_no} has been assigned to a technician"
    assert to_tech.title == f"{nrb_electrical_ticket.ticket_no} has been assigned to you"
    assert _inbox(nrb_hos) == []


def test_a_hold_reaches_the_requester_and_the_hos_with_its_reason_and_note(
    api, working, nrb_electrician, nrb_hos, requester
):
    factories.move(
        api, nrb_electrician, working, "pending",
        reason="Socket out of stock; requisition raised.",
        pending_reason="material_not_in_store",
    )

    for person in (requester, nrb_hos):
        [message] = _inbox(person)
        assert message.title == f"{working.ticket_no} has been put on hold"
        assert "Material not in store" in message.body
        assert message.note == "Socket out of stock; requisition raised."
    assert _inbox(nrb_electrician) == []


def test_a_resolution_note_reaches_the_requester_and_the_hos(
    api, working, nrb_electrician, nrb_hos, requester
):
    factories.move(api, nrb_electrician, working, "resolved", reason="New socket fitted and tested")

    [to_requester] = _inbox(requester)
    assert to_requester.event_type == "ticket_resolved"
    assert to_requester.note == "New socket fitted and tested"
    [to_hos] = _inbox(nrb_hos)
    assert to_hos.note == "New socket fitted and tested"
    assert _inbox(nrb_electrician) == []


def test_a_rating_reaches_the_technician_and_the_hos_in_one_message_each(
    api, working, nrb_electrician, nrb_hos, nrb_hod, requester
):
    factories.move(api, nrb_electrician, working, "resolved", reason="Done")
    Notification.objects.all().delete()

    api.force_authenticate(requester)
    response = api.post(
        reverse("ticket-feedback", args=[working.pk]), {"rating": 4, "comment": "Quick and tidy."}, format="json"
    )

    assert response.status_code == 204, response.json()
    [to_tech] = _inbox(nrb_electrician)
    [to_hos] = _inbox(nrb_hos)
    assert to_tech.title == f"{working.ticket_no} Your work has been rated"
    assert to_hos.title == f"{working.ticket_no} has been rated"
    for message in (to_tech, to_hos):
        assert message.event_type == "ticket_rated"
        assert message.body.startswith("4 out of 5 · ") and message.note == "Quick and tidy."
    assert _inbox(requester) == [] and _inbox(nrb_hod) == []


def test_a_reopen_tells_the_hos_and_the_technician_who_had_it(
    api, working, nrb_electrician, nrb_hos, requester
):
    factories.move(api, nrb_electrician, working, "resolved", reason="Done")
    Notification.objects.all().delete()

    factories.move(api, requester, working, "open", reason="It still leaks.")

    for person in (nrb_hos, nrb_electrician):
        [message] = _inbox(person)
        assert "reopened" in message.title
        assert message.actor == requester
    assert _inbox(requester) == []


def test_other_campuses_and_the_hod_hear_nothing_of_a_hold_or_a_resolve(
    api, working, nrb_electrician, msa_hos, nrb_hod
):
    factories.move(api, nrb_electrician, working, "pending", reason="x",
          pending_reason="material_not_in_store")
    factories.move(api, nrb_electrician, working, "in_progress", reason="back")
    factories.move(api, nrb_electrician, working, "resolved", reason="done")

    assert _inbox(msa_hos) == []
    assert _inbox(nrb_hod) == []


def test_the_requesters_log_hides_the_handover_note_and_staff_see_it(
    api, nrb_hos, nrb_electrician, nrb_electrical_ticket, requester
):
    factories.assign_ok(api, nrb_hos, nrb_electrical_ticket, nrb_electrician, note="Requester is difficult")
    url = reverse("ticket-logs", args=[nrb_electrical_ticket.pk])

    def assigned_reasons(user):
        api.force_authenticate(user)
        return [r["reason"] for r in api.get(url).json()["results"] if r["event_type"] == "assigned"]

    assert assigned_reasons(requester) == [""]
    assert assigned_reasons(nrb_electrician) == ["Requester is difficult"]


def test_no_message_to_a_requester_names_anyone(working, nrb_hos, nrb_electrician, requester):
    from apps.notifications import notify
    from apps.tickets.models import TicketComment

    working.refresh_from_db()
    notify.emit_ticket_created(working)
    notify.emit_ticket_assigned(working, nrb_hos)
    notify.emit_ticket_status_changed(working, nrb_electrician, "in_progress", "pending", hold_reason="Waiting")
    notify.emit_ticket_resolved(working, nrb_electrician)
    working.status = "resolved"
    notify.emit_comment_added(working, TicketComment.objects.create(ticket=working, author=nrb_hos, body="Hello"))

    texts = [f"{n.title} {n.body}" for n in _inbox(requester)]
    assert len(texts) == 5
    for person in (nrb_hos, nrb_electrician):
        assert not [text for text in texts if display_name(person) in text]
