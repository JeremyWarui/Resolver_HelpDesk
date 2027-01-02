"""System feedback: anyone signed in sends it, only the admin reads it."""

import pytest
from django.urls import reverse

from apps.notifications.models import Notification, SystemFeedback

pytestmark = pytest.mark.django_db

LIST = "system-feedback-list"


def _send(api, user, **body):
    api.force_authenticate(user)
    payload = {"category": "idea", "message": "Show the queue on a phone", **body}
    return api.post(reverse(LIST), payload, format="json")


def test_a_requester_sends_feedback_and_it_records_who_from_the_request(
    api, requester, nrb_hos
):
    response = _send(api, requester, page="/user/tickets", author=nrb_hos.pk)

    assert response.status_code == 201, response.json()
    row = SystemFeedback.objects.get()
    assert row.author == requester
    assert row.author_role == "user"
    assert row.page == "/user/tickets"
    assert row.status == "new"


@pytest.mark.parametrize("who", ["requester", "nrb_hos", "nrb_hod", "manager"])
def test_only_the_admin_reads_the_list(api, request, who, admin_user):
    _send(api, admin_user)
    api.force_authenticate(request.getfixturevalue(who))
    assert api.get(reverse(LIST)).status_code == 403


def _answer(api, row, body):
    return api.patch(reverse("system-feedback-review", args=[row.pk]), body, format="json")


def test_a_reply_answers_it_and_tells_the_sender_with_what_they_said(api, admin_user, requester):
    _send(api, requester, message="The Rate all button does nothing on my phone.")
    row = SystemFeedback.objects.get()
    api.force_authenticate(admin_user)

    response = _answer(api, row, {"reply": "  Fixed in today's update.  "})

    assert response.status_code == 200
    assert response.json()["status"] == "answered"
    row.refresh_from_db()
    assert (row.status, row.reply) == ("answered", "Fixed in today's update.")
    assert row.replied_at is not None
    [message] = Notification.objects.filter(user=requester)
    assert message.event_type == "feedback_replied"
    assert message.note == "Fixed in today's update."
    assert "The Rate all button does nothing" in message.body
    assert not Notification.objects.filter(user=admin_user).exists()


@pytest.mark.parametrize("who", ["requester", "nrb_hos", "manager"])
def test_only_the_admin_answers(api, request, who, requester):
    _send(api, requester)
    row = SystemFeedback.objects.get()
    api.force_authenticate(request.getfixturevalue(who))

    assert _answer(api, row, {"reply": "I can answer it"}).status_code == 403
    row.refresh_from_db()
    assert row.status == "new"
