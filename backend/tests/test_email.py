"""Email: who gets one, when, and what it says.

Emails go out after the transaction commits, so every test here runs the
commit callbacks (`django_capture_on_commit_callbacks`). A held message's
email does not wait out its window here (conftest); the tests move the clock.
"""

import io
import re
from datetime import timedelta

import pytest
from django.core import mail
from django.urls import reverse
from django.utils import timezone

from apps.notifications import mailing
from apps.notifications.models import Notification
from apps.notifications.notify import emit_ticket_created
from tests import factories

CURRENT, NEW = factories.a_password(), factories.a_password()

pytestmark = pytest.mark.django_db


@pytest.fixture
def commits(django_capture_on_commit_callbacks):
    """Run what waits on a commit, as production does once the request's transaction ends."""
    def run(fn, *args, **kwargs):
        with django_capture_on_commit_callbacks(execute=True):
            return fn(*args, **kwargs)
    return run


def _to(user):
    return [m for m in mail.outbox if m.to == [user.email]]


def _html(message):
    return message.alternatives[0][0]


# ─── Accounts ───────────────────────────────────────────────────────────────


def test_a_new_account_is_emailed_a_link_that_sets_its_first_password(api, admin_user, nrb, commits):
    api.force_authenticate(admin_user)
    response = commits(api.post, reverse("user-list"),
                       {"email": "brian.ochieng@ksg.ac.ke", "campus_id": nrb.pk},
                       format="json")
    assert response.status_code == 201, response.json()

    [welcome] = mail.outbox
    assert welcome.to == ["brian.ochieng@ksg.ac.ke"]
    assert welcome.subject == "Your Resolver account is ready"
    assert "Hello Brian," in welcome.body and nrb.name in welcome.body
    assert "/forgot-password?first=1" in welcome.body
    uid, token = re.search(r"/reset-password\?uid=([\w-]+)&token=([\w-]+)", welcome.body).groups()

    api.force_authenticate(None)
    chosen = api.post(reverse("auth-password-reset-confirm"),
                      {"uid": uid, "token": token, "password": NEW}, format="json")
    assert chosen.status_code == 200, chosen.json()


def test_every_email_carries_an_html_copy_of_the_same_link(api, requester, commits):
    commits(api.post, reverse("auth-password-reset"), {"email": requester.email}, format="json")

    [message] = mail.outbox
    link = re.search(r"https?://\S+/reset-password\?uid=[\w-]+&token=[\w-]+", message.body).group()
    assert link.replace("&", "&amp;") in _html(message)


# ─── Notifications ──────────────────────────────────────────────────────────


@pytest.fixture
def card_jobs(nrb, plumbing, facility_types):
    tap = factories.make_service_item(plumbing, "Leaking tap or pipe")
    hostel = factories.make_facility(nrb, "Mekatilili", facility_types["hostel"])
    return [{"service_item": tap.pk, "location": {"facility": hostel.pk, "detail": room}, "description": "Drips"}
            for room in ("Room 12", "Room 14", "Room 16")]


def test_a_new_card_is_one_email_to_its_requester_and_one_to_the_hos_listing_every_job(
    api, requester, nrb_hos, nrb_hod, card_jobs, priorities, commits
):
    api.force_authenticate(requester)
    response = commits(api.post, reverse("job-card-create"), {"jobs": card_jobs}, format="json")
    assert response.status_code == 201, response.json()

    card_no = response.json()["card_no"]
    for person, words, path in (
        (requester, "Your ticket has been received", f"/user/cards/{card_no}"),
        (nrb_hos, "A new job card has been raised", f"/hos/tickets?search={card_no}"),
    ):
        [email] = _to(person)
        assert email.subject == f"{card_no} {words}"
        assert path in email.body
        for room in ("Room 12", "Room 14", "Room 16"):
            assert room in email.body
    assert _to(nrb_hod) == [], "the HOD hears of what is escalated to them"


def test_what_someone_typed_is_read_in_the_app_and_never_emailed(
    api, nrb_hos, nrb_electrician, requester, nrb_electrical_ticket, commits
):
    ticket = nrb_electrical_ticket
    commits(factories.assign_ok, api, nrb_hos, ticket, nrb_electrician, note="Typed by the HOS")
    factories.move(api, nrb_electrician, ticket, "in_progress")
    commits(factories.move, api, nrb_electrician, ticket, "pending",
            pending_reason="material_not_in_store", reason="Typed on hold")
    commits(factories.move, api, nrb_electrician, ticket, "resolved", reason="Typed when done")
    api.force_authenticate(requester)
    commits(api.post, reverse("ticket-feedback", args=[ticket.pk]),
            {"rating": 4, "comment": "Typed with the stars"}, format="json")

    assert len(mail.outbox) == 8
    for email in mail.outbox:
        assert "Typed" not in email.body + _html(email), email.subject


def test_a_comment_and_a_new_note_email_nobody(
    api, nrb_hos, nrb_electrician, requester, nrb_electrical_ticket, commits
):
    ticket = nrb_electrical_ticket
    factories.hand_to(ticket, nrb_electrician, "pending")
    api.force_authenticate(nrb_hos)
    assert commits(api.post, reverse("ticket-comments", args=[ticket.pk]), {"body": "Any news?"},
                   format="json").status_code == 201
    commits(factories.assign_ok, api, nrb_hos, ticket, nrb_electrician, note="Use the back door")

    assert Notification.objects.filter(user=nrb_electrician).count() == 2
    assert Notification.objects.filter(user=requester, event_type="comment_added").count() == 1
    mailing.send_unsent()
    assert mail.outbox == []


def test_an_undone_bulk_assignment_emails_nobody(
    api, nrb_hos, nrb_electrician, requester, nrb, electrical, priorities, django_capture_on_commit_callbacks
):
    job = factories.make_ticket(requester, nrb, electrical)
    api.force_authenticate(nrb_hos)
    with django_capture_on_commit_callbacks() as waiting:
        token = api.post(reverse("ticket-bulk-assign"),
                         {"jobs": [{"id": job.pk, "holder": None, "assigned_to": nrb_electrician.pk}]},
                         format="json").json()["undo_token"]
        assert api.post(reverse("ticket-bulk-undo"), {"token": token}, format="json").status_code == 204

    for callback in waiting:
        callback()
    assert mail.outbox == []


def test_a_message_is_emailed_once_however_often_it_is_sent(requester, nrb_hos, nrb_electrical_ticket, commits):
    commits(emit_ticket_created, nrb_electrical_ticket)
    row = Notification.objects.get(user=nrb_hos)

    mailing.send_due([row.pk])
    mailing.send_due([row.pk])

    assert len(_to(nrb_hos)) == 1


def test_a_deactivated_account_is_not_emailed(requester, nrb_hos, nrb_electrical_ticket, commits):
    nrb_hos.is_active = False
    nrb_hos.save(update_fields=["is_active"])
    row = Notification.objects.create(user=nrb_hos, event_type="ticket_created", title="t", body="b")

    mailing.send_due([row.pk])

    assert mail.outbox == []


def test_a_mail_server_that_fails_never_fails_the_ticket_update(
    api, nrb_hos, nrb_electrician, requester, nrb_electrical_ticket, commits, monkeypatch
):
    def broken(*args, **kwargs):
        raise ConnectionRefusedError("no mail server")

    monkeypatch.setattr("apps.common.mail.get_connection", broken)
    monkeypatch.setattr("apps.notifications.mailing.mail.compose", broken)

    commits(factories.assign_ok, api, nrb_hos, nrb_electrical_ticket, nrb_electrician)

    nrb_electrical_ticket.refresh_from_db()
    assert nrb_electrical_ticket.assigned_to == nrb_electrician


# ─── Failures ───────────────────────────────────────────────────────────────


def _send_fails(monkeypatch):
    def broken(*args, **kwargs):
        raise ConnectionRefusedError("no mail server")
    monkeypatch.setattr("apps.common.mail.get_connection", broken)


def _claim_lapses(row):
    Notification.objects.filter(pk=row.pk).update(emailed_at=timezone.now() - mailing.CLAIM_FOR - timedelta(seconds=1))


def test_what_a_failed_send_left_is_emailed_by_a_scheduled_check_once_its_claim_lapses(
    requester, nrb_hos, nrb_electrical_ticket, commits, monkeypatch
):
    from django.core.management import call_command

    with monkeypatch.context() as down:
        _send_fails(down)
        commits(emit_ticket_created, nrb_electrical_ticket)
    row = Notification.objects.get(user=nrb_hos)

    mailing.send_unsent()
    assert mail.outbox == [], "the claim still stands"

    _claim_lapses(row)
    call_command("process_auto_escalations", "--scheduled", stdout=io.StringIO())
    call_command("process_auto_escalations", "--scheduled", stdout=io.StringIO())

    assert len(_to(nrb_hos)) == 1
