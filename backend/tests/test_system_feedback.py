"""System feedback: anyone signed in sends it, only the admin reads it."""

import pytest
from django.core.cache import cache
from django.urls import reverse

from apps.notifications.models import Notification
from apps.system_feedback.models import SystemFeedback

pytestmark = pytest.mark.django_db

LIST = "system-feedback-list"


@pytest.fixture(autouse=True)
def _fresh_throttle():
    # The throttle counts in the cache, which outlives a test's database.
    cache.clear()
    yield
    cache.clear()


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


def test_a_sender_cannot_answer_or_close_their_own_feedback(api, requester):
    _send(api, requester, status="closed", reply="All sorted")
    row = SystemFeedback.objects.get()
    assert (row.status, row.reply) == ("new", "")


@pytest.mark.parametrize("category", ["idea", "problem", "praise", "question"])
def test_each_kind_the_dialog_offers_is_accepted(api, requester, category):
    assert _send(api, requester, category=category).status_code == 201


def test_the_device_it_was_sent_from_is_kept(api, requester):
    _send(api, requester, device="phone")
    assert SystemFeedback.objects.get().device == "phone"


def test_staff_feedback_keeps_the_role_it_was_sent_under(api, nrb_hos):
    _send(api, nrb_hos)
    assert SystemFeedback.objects.get().author_role == "hos"


@pytest.mark.parametrize(
    "body, field",
    [
        ({"message": "   hi  "}, "message"),
        ({"message": "x" * (SystemFeedback.MESSAGE_MAX + 1)}, "message"),
        ({"category": "complaint"}, "category"),
        ({"category": "other"}, "category"),
        ({"device": "tablet"}, "device"),
    ],
)
def test_bad_feedback_is_refused_by_field(api, requester, body, field):
    response = _send(api, requester, **body)
    assert response.status_code == 400
    assert field in response.json()
    assert not SystemFeedback.objects.exists()


@pytest.mark.parametrize("who", ["requester", "nrb_hos", "nrb_hod", "manager"])
def test_only_the_admin_reads_the_list(api, request, who, admin_user):
    _send(api, admin_user)
    api.force_authenticate(request.getfixturevalue(who))
    assert api.get(reverse(LIST)).status_code == 403


def test_the_admin_reads_who_sent_it_and_from_where(api, admin_user, requester, nrb):
    _send(api, requester, category="problem", message="The wizard lost my photo")
    api.force_authenticate(admin_user)

    [row] = api.get(reverse(LIST)).json()["results"]

    assert row["category"] == "problem"
    assert row["message"] == "The wizard lost my photo"
    assert row["author_campus"] == nrb.name
    assert row["author_role"] == "user"


def test_status_narrows_the_list(api, admin_user, requester):
    for message in ("first one", "second one", "third one"):
        _send(api, requester, message=message)
    SystemFeedback.objects.filter(message="first one").update(status="answered")
    SystemFeedback.objects.filter(message="third one").update(status="closed")
    api.force_authenticate(admin_user)

    def listed(status=None):
        return [r["message"] for r in api.get(reverse(LIST), {"status": status} if status else {}).json()["results"]]

    assert listed("new") == ["second one"]
    assert listed("answered") == ["first one"]
    assert listed("closed") == ["third one"]
    assert len(listed()) == 3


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
    assert (row.status, row.reply, row.replied_by) == ("answered", "Fixed in today's update.", admin_user)
    assert row.replied_at is not None
    [message] = Notification.objects.filter(user=requester)
    assert message.event_type == "feedback_replied"
    assert message.note == "Fixed in today's update."
    assert "The Rate all button does nothing" in message.body
    assert not Notification.objects.filter(user=admin_user).exists()


def test_closing_without_a_reply_tells_nobody(api, admin_user, requester):
    _send(api, requester)
    row = SystemFeedback.objects.get()
    api.force_authenticate(admin_user)

    assert _answer(api, row, {"status": "closed"}).status_code == 200
    row.refresh_from_db()
    assert (row.status, row.reply) == ("closed", "")
    assert not Notification.objects.exists()


@pytest.mark.parametrize("body", [{}, {"reply": "   "}, {"reply": "Both", "status": "closed"}, {"status": "new"}])
def test_an_answer_is_a_reply_or_a_close_and_never_both_or_neither(api, admin_user, requester, body):
    _send(api, requester)
    row = SystemFeedback.objects.get()
    api.force_authenticate(admin_user)

    assert _answer(api, row, body).status_code == 400
    row.refresh_from_db()
    assert row.status == "new"


def test_answering_cannot_rewrite_what_was_said(api, admin_user, requester):
    _send(api, requester, message="original words")
    row = SystemFeedback.objects.get()
    api.force_authenticate(admin_user)

    _answer(api, row, {"message": "edited words", "status": "closed"})

    row.refresh_from_db()
    assert row.message == "original words"


@pytest.mark.parametrize("who", ["requester", "nrb_hos", "manager"])
def test_only_the_admin_answers(api, request, who, requester):
    _send(api, requester)
    row = SystemFeedback.objects.get()
    api.force_authenticate(request.getfixturevalue(who))

    assert _answer(api, row, {"reply": "I can answer it"}).status_code == 403
    row.refresh_from_db()
    assert row.status == "new"


def _png(size=(40, 30)):
    from io import BytesIO

    from PIL import Image

    out = BytesIO()
    Image.new("RGB", size, "#a1a1aa").save(out, format="PNG")
    out.seek(0)
    out.name = "shot.png"
    return out


def test_a_screenshot_goes_with_it_and_the_admin_opens_it_by_a_signed_link(api, admin_user, requester):
    api.force_authenticate(requester)
    sent = api.post(reverse(LIST), {"category": "problem", "message": "It broke here", "screenshot": _png()}, format="multipart")
    assert sent.status_code == 201, sent.json()
    assert "screenshot" not in sent.json()

    api.force_authenticate(admin_user)
    [row] = api.get(reverse(LIST)).json()["results"]
    assert row["screenshot_url"]
    api.force_authenticate(None)
    shown = api.get(row["screenshot_url"])
    assert shown.status_code == 200
    assert shown["Content-Type"] == "image/png"


def test_a_tampered_screenshot_link_shows_nothing(api, admin_user, requester):
    api.force_authenticate(requester)
    api.post(reverse(LIST), {"category": "problem", "message": "It broke here", "screenshot": _png()}, format="multipart")
    api.force_authenticate(admin_user)
    [row] = api.get(reverse(LIST)).json()["results"]

    api.force_authenticate(None)
    assert api.get(row["screenshot_url"].rstrip("/")[:-3] + "abc/").status_code == 404


def test_a_screenshot_must_be_an_image(api, requester):
    from django.core.files.uploadedfile import SimpleUploadedFile

    api.force_authenticate(requester)
    pdf = SimpleUploadedFile("notes.pdf", b"%PDF-1.4 hello", content_type="application/pdf")
    response = api.post(reverse(LIST), {"category": "problem", "message": "It broke here", "screenshot": pdf}, format="multipart")

    assert response.status_code == 400
    assert "screenshot" in response.json()
    assert not SystemFeedback.objects.exists()


def test_without_a_screenshot_there_is_no_link(api, admin_user, requester):
    _send(api, requester)
    api.force_authenticate(admin_user)
    [row] = api.get(reverse(LIST)).json()["results"]
    assert row["screenshot_url"] is None


def test_feedback_outlives_its_author(api, requester, admin_user):
    _send(api, requester)
    requester.delete()
    api.force_authenticate(admin_user)

    [row] = api.get(reverse(LIST)).json()["results"]

    assert row["author_name"] == "Deleted account"


def test_signed_out_callers_can_neither_send_nor_read(api):
    assert api.post(reverse(LIST), {"category": "idea", "message": "hello there"}).status_code == 401
    assert api.get(reverse(LIST)).status_code == 401


def test_an_unknown_status_is_a_400(api, admin_user):
    api.force_authenticate(admin_user)
    assert api.get(reverse(LIST), {"status": "bogus"}).status_code == 400


def test_one_senders_limit_does_not_block_another(api, requester, nrb_hos):
    for _ in range(10):
        _send(api, requester)
    assert _send(api, requester).status_code == 429
    assert _send(api, nrb_hos).status_code == 201


def test_reading_the_list_is_never_throttled(api, admin_user):
    api.force_authenticate(admin_user)
    for _ in range(15):
        assert api.get(reverse(LIST)).status_code == 200
