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

from apps.accounts.identity import display_name
from apps.notifications import mailing
from apps.notifications.models import Notification
from apps.notifications.notify import emit_ticket_created
from apps.tickets.models import Ticket
from tests import factories

CURRENT, NEW, TYPED = factories.a_password(), factories.a_password(), factories.a_password()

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
                       {"email": "brian.ochieng@ksg.ac.ke", "password": TYPED, "campus_id": nrb.pk},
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


def test_a_refused_account_is_emailed_nothing(api, admin_user, nrb, requester, commits):
    api.force_authenticate(admin_user)
    response = commits(api.post, reverse("user-list"),
                       {"email": requester.email, "password": TYPED, "campus_id": nrb.pk}, format="json")

    assert response.status_code == 400
    assert mail.outbox == []


def test_changing_a_password_tells_its_owner(api, requester, commits):
    requester.set_password(CURRENT)
    requester.save()
    api.force_authenticate(requester)

    response = commits(api.post, reverse("auth-password-change"),
                       {"current_password": CURRENT, "new_password": NEW},
                       format="json")

    assert response.status_code == 200
    [notice] = mail.outbox
    assert notice.to == [requester.email]
    assert notice.subject == "Your Resolver password was changed"
    assert "Kenyan time" in notice.body and "/forgot-password" in notice.body


def test_a_wrong_current_password_sends_no_notice(api, requester, commits):
    api.force_authenticate(requester)
    response = commits(api.post, reverse("auth-password-change"),
                       {"current_password": f"not-{CURRENT}", "new_password": NEW}, format="json")

    assert response.status_code == 400
    assert mail.outbox == []


def test_every_email_carries_an_html_copy_of_the_same_link(api, requester, commits):
    commits(api.post, reverse("auth-password-reset"), {"email": requester.email}, format="json")

    [message] = mail.outbox
    link = re.search(r"https?://\S+/reset-password\?uid=[\w-]+&token=[\w-]+", message.body).group()
    assert link.replace("&", "&amp;") in _html(message)


def test_the_plain_text_says_what_the_html_says_with_each_links_address():
    from apps.common.mail import compose

    message = compose(
        "notification", "brian.ochieng@ksg.ac.ke", "Job assigned", preview="Leaking tap",
        name="Brian", heading="A job for you", note="Bring a ladder\nand tape & gloves", note_title="Note",
        jobs=[{"no": "/1", "item": "Leaking tap", "place": "Hostel, Room 12"}], facts=[("Priority", "High")],
        button_url="https://resolver.ksg.ac.ke/technician/jobs/1", button_label="Open the job",
    )

    text = message.body
    assert "<" not in text and "&amp;" not in text
    assert "Hello Brian,\n\nA job for you" in text
    assert "/1\nLeaking tap, Hostel, Room 12" in text and "Priority\nHigh" in text
    # A note keeps its own lines, under what it is.
    assert "Note\n\nBring a ladder\nand tape & gloves" in text
    # The button is its words and its address, once.
    assert "Open the job (https://resolver.ksg.ac.ke/technician/jobs/1)" in text
    assert text.count("https://resolver.ksg.ac.ke/technician/jobs/1") == 1
    # The page's title, the inbox preview and the mark are not part of the message.
    assert text.startswith("Resolver\n")


def test_a_link_in_the_prose_keeps_its_address_in_the_plain_text():
    from apps.common.mail import compose

    message = compose(
        "welcome", "brian.ochieng@ksg.ac.ke", "Welcome", name="Brian", campus="Nairobi",
        email="brian.ochieng@ksg.ac.ke", minutes=60, setup_url="https://resolver.ksg.ac.ke/forgot-password?first=1",
        button_url="https://resolver.ksg.ac.ke/reset-password?uid=1&token=2", button_label="Choose your password",
    )

    assert "open Set up your password (https://resolver.ksg.ac.ke/forgot-password?first=1) on the sign-in page" \
        in message.body


def test_a_break_is_one_line_and_cells_stay_apart():
    from apps.common.mail import plain_text

    assert plain_text("<p>a<br/>b</p><table><tr><td>c</td><td>d</td></tr></table>") == "a\nb\n\nc\n\nd\n"


def test_an_html_only_line_hides_itself_and_nothing_after_it():
    from apps.common.mail import plain_text

    assert plain_text("<p data-html-only>hidden<div>shown</div><p>after</p>") == "shown\n\nafter\n"
    assert plain_text("<div>before<p data-html-only>hidden</div>after") == "before\nafter\n"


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


def test_the_technician_gets_the_handover_and_the_requester_does_not(
    api, nrb_hos, nrb_electrician, requester, nrb_electrical_ticket, commits
):
    commits(factories.assign_ok, api, nrb_hos, nrb_electrical_ticket, nrb_electrician, note="Bring a ladder")

    [to_tech] = _to(nrb_electrician)
    [to_requester] = _to(requester)
    assert "Bring a ladder" in to_tech.body and "Bring a ladder" in _html(to_tech)
    assert "Bring a ladder" not in to_requester.body
    no, pk = nrb_electrical_ticket.ticket_no, nrb_electrical_ticket.pk
    assert to_tech.subject == f"{no} has been assigned to you"
    assert f"/tech/jobs/{pk}" in to_tech.body and "Finish by" in to_tech.body
    assert to_requester.subject == f"{no} has been assigned to a technician"
    assert "Your ticket has been assigned to a technician" in to_requester.body
    assert f"/user/jobs/{pk}" in to_requester.body and "Finish by" not in to_requester.body
    for person in (nrb_electrician, nrb_hos):
        assert display_name(person) not in to_requester.body + _html(to_requester)


def test_a_held_job_says_its_reason_and_names_its_technician_to_the_hos_only(
    api, nrb_hos, nrb_electrician, requester, nrb_electrical_ticket, commits
):
    factories.hand_to(nrb_electrical_ticket, nrb_electrician, "in_progress")

    commits(factories.move, api, nrb_electrician, nrb_electrical_ticket, "pending",
            pending_reason="material_not_in_store", reason="Expected Tuesday")

    [to_requester], [to_hos] = _to(requester), _to(nrb_hos)
    technician = f"Technician\n{display_name(nrb_electrician)}"
    assert technician in to_hos.body and "Technician" not in to_requester.body
    for email in (to_requester, to_hos):
        assert "Reason\nMaterial not in store" in email.body


def test_a_rating_emails_the_technician_and_the_hos_the_stars_and_the_comment(
    api, nrb_hos, nrb_electrician, requester, nrb_electrical_ticket, commits
):
    factories.hand_to(nrb_electrical_ticket, nrb_electrician, "resolved")
    api.force_authenticate(requester)

    commits(api.post, reverse("ticket-feedback", args=[nrb_electrical_ticket.pk]),
            {"rating": 4, "comment": "Quick and tidy."}, format="json")

    [to_tech], [to_hos] = _to(nrb_electrician), _to(nrb_hos)
    for email in (to_tech, to_hos):
        assert "★★★★☆ 4 out of 5" in email.body and "Comment\n\nQuick and tidy." in email.body
    assert "/tech/feedback" in to_tech.body
    assert f"/hos/jobs/{nrb_electrical_ticket.pk}" in to_hos.body
    assert _to(requester) == []


def test_an_escalation_emails_the_hod_a_link_to_the_ticket(
    nrb_hod, nrb_electrician, nrb_electrical_ticket, commits
):
    from apps.notifications.notify import emit_ticket_escalated

    factories.hand_to(nrb_electrical_ticket, nrb_electrician, "in_progress")
    nrb_electrical_ticket.current_level = "hod"
    nrb_electrical_ticket.save(update_fields=["current_level"])
    commits(emit_ticket_escalated, nrb_electrical_ticket, nrb_hod)

    assert "Now with\nThe HOD" in _to(nrb_electrician)[0].body
    [email] = _to(nrb_hod)
    assert email.subject == f"{nrb_electrical_ticket.ticket_no} has been escalated to you"
    assert "It has been open longer than its priority allows." in email.body
    assert f"/hod/jobs/{nrb_electrical_ticket.pk}" in email.body


def test_staff_follow_their_own_request_under_their_own_address(nrb_hos, nrb_electrician, nrb, electrical, priorities, commits):
    from apps.notifications.notify import emit_ticket_resolved

    own = factories.make_ticket(nrb_hos, nrb, electrical)
    factories.hand_to(own, nrb_electrician, "resolved")
    commits(emit_ticket_resolved, own, nrb_electrician)

    [email] = _to(nrb_hos)
    assert "Your ticket has been resolved" in email.body and "Rate the work" in email.body
    assert f"/hos/jobs/{own.pk}" in email.body


@pytest.fixture
def technicians_own_card(nrb, electrical, nrb_electrician, priorities):
    """Two jobs on one card, raised by the technician who works them."""
    first = factories.make_ticket(nrb_electrician, nrb, electrical)
    second = factories.make_ticket(nrb_electrician, nrb, electrical, job_card=first.job_card,
                                   ticket_no=f"{first.job_card.card_no}/2")
    return first, second


def test_a_technician_who_raised_the_card_is_emailed_as_its_technician(
    api, nrb_hos, nrb_electrician, technicians_own_card, commits
):
    def both():
        for job in technicians_own_card:
            factories.assign_ok(api, nrb_hos, job, nrb_electrician)
    commits(both)

    email = _to(nrb_electrician)[-1]
    assert "assigned to you" in email.subject
    assert "You do not need to do anything" not in email.body and "/tech/cards/" not in email.body


@pytest.mark.parametrize("theirs_first", [True, False])
def test_the_job_given_to_its_requester_and_the_one_given_to_another_are_two_messages(
    api, nrb, electrical, nrb_hos, nrb_electrician, technicians_own_card, theirs_first
):
    from apps.notifications.notify import emit_ticket_assigned

    another = factories.make_technician("nrb_electrician_two", nrb, [electrical])
    theirs, others = technicians_own_card
    theirs.assigned_to, others.assigned_to = nrb_electrician, another
    for job in (theirs, others) if theirs_first else (others, theirs):
        emit_ticket_assigned(job, nrb_hos)

    titles = set(Notification.objects.filter(user=nrb_electrician).values_list("title", flat=True))
    assert titles == {f"{theirs.ticket_no} has been assigned to you",
                      f"{others.ticket_no} has been assigned to a technician"}


def test_the_hos_is_told_how_many_jobs_still_wait_not_how_many_the_message_lists(
    api, requester, nrb_hos, nrb_electrician, card_jobs, priorities, commits
):
    api.force_authenticate(requester)
    card_no = commits(api.post, reverse("job-card-create"), {"jobs": card_jobs[:2]}, format="json").json()["card_no"]
    Ticket.objects.filter(job_card__card_no=card_no).update(status="assigned", assigned_to=nrb_electrician)
    commits(api.post, reverse("job-card-jobs", args=[card_no]), {"jobs": card_jobs[2:]}, format="json")

    assert f"{card_no} has 1 job waiting to be assigned." in _to(nrb_hos)[-1].body


def test_an_email_keeps_what_its_message_said_when_the_job_has_moved_on(
    api, nrb_hos, nrb_electrician, requester, nrb_electrical_ticket
):
    factories.hand_to(nrb_electrical_ticket, nrb_electrician, "in_progress")
    factories.move(api, nrb_electrician, nrb_electrical_ticket, "pending",
                   pending_reason="material_not_in_store", reason="Tuesday")
    factories.move(api, nrb_electrician, nrb_electrical_ticket, "resolved", reason="Done")
    api.force_authenticate(requester)
    api.post(reverse("ticket-feedback", args=[nrb_electrical_ticket.pk]), {"rating": 2}, format="json")
    factories.move(api, requester, nrb_electrical_ticket, "open", reason="Still broken")

    mailing.send_due(list(Notification.objects.filter(user=nrb_hos).values_list("pk", flat=True)))

    [held] = [m for m in _to(nrb_hos) if "put on hold" in m.subject]
    [rated] = [m for m in _to(nrb_hos) if "rated" in m.subject]
    assert "Reason\nMaterial not in store" in held.body
    assert "★★☆☆☆ 2 out of 5" in rated.body


def test_a_feedback_reply_is_emailed_with_what_was_said(admin_user, requester, commits):
    from apps.notifications.models import SystemFeedback
    from apps.notifications.notify import emit_feedback_replied

    said = SystemFeedback.objects.create(author=requester, author_role="user", category="idea",
                                         message="Add a map", reply="Good idea.")
    commits(emit_feedback_replied, said, admin_user)

    [email] = _to(requester)
    assert "Add a map" in email.body and "Reply\n\nGood idea." in email.body
    assert "/user/notifications" in email.body


def test_a_hold_emails_the_requester_and_the_hos_its_reason(
    api, nrb_hos, nrb_electrician, requester, nrb_electrical_ticket, commits
):
    factories.assign_ok(api, nrb_hos, nrb_electrical_ticket, nrb_electrician)
    factories.move(api, nrb_electrician, nrb_electrical_ticket, "in_progress", reason="On site")

    commits(factories.move, api, nrb_electrician, nrb_electrical_ticket, "pending",
            pending_reason="material_not_in_store", reason="Stores expect it Tuesday")

    for person in (requester, nrb_hos):
        [email] = _to(person)
        assert "on hold" in email.subject
        assert "Stores expect it Tuesday" in email.body


def test_work_starting_is_left_to_the_feed(api, nrb_hos, nrb_electrician, requester, nrb_electrical_ticket, commits):
    factories.assign_ok(api, nrb_hos, nrb_electrical_ticket, nrb_electrician)

    commits(factories.move, api, nrb_electrician, nrb_electrical_ticket, "in_progress", reason="On site")

    assert Notification.objects.filter(user=requester, to_status="in_progress").exists()
    assert mail.outbox == []


def test_a_bulk_assignment_emails_only_once_its_undo_window_has_passed(
    api, nrb_hos, nrb_electrician, requester, nrb, electrical, priorities, django_capture_on_commit_callbacks
):
    jobs = [factories.make_ticket(requester, nrb, electrical) for _ in range(2)]
    api.force_authenticate(nrb_hos)
    with django_capture_on_commit_callbacks() as waiting:
        response = api.post(reverse("ticket-bulk-assign"),
                            {"jobs": [{"id": t.pk, "holder": None, "assigned_to": nrb_electrician.pk} for t in jobs]},
                            format="json")
    held = Notification.objects.filter(batch=response.json()["undo_token"])

    mailing.send_due(list(held.values_list("pk", flat=True)))
    assert mail.outbox == [], "still inside the undo window"

    held.update(held_until=timezone.now() - timedelta(seconds=1))
    for callback in waiting:
        callback()
    assert len(_to(nrb_electrician)) == 2
    assert held.filter(emailed=False).count() == 0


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


def test_a_job_added_to_a_card_emails_the_card_as_it_now_stands(
    api, requester, nrb_hos, card_jobs, priorities, commits
):
    api.force_authenticate(requester)
    card_no = commits(api.post, reverse("job-card-create"), {"jobs": card_jobs[:2]}, format="json").json()["card_no"]
    commits(api.post, reverse("job-card-jobs", args=[card_no]), {"jobs": card_jobs[2:]}, format="json")

    first, second = _to(nrb_hos)
    assert "has 2 jobs waiting" in first.body and "has 3 jobs waiting" in second.body
    assert "Room 16" in second.body
    assert first.subject == second.subject == f"{card_no} A new job card has been raised"


def test_jobs_added_after_the_hos_read_of_the_card_are_not_called_a_new_card(
    api, requester, nrb_hos, card_jobs, priorities, commits
):
    api.force_authenticate(requester)
    card_no = commits(api.post, reverse("job-card-create"), {"jobs": card_jobs[:1]}, format="json").json()["card_no"]
    Notification.objects.filter(user=nrb_hos).update(read=True)
    commits(api.post, reverse("job-card-jobs", args=[card_no]), {"jobs": card_jobs[1:]}, format="json")

    assert _to(nrb_hos)[-1].subject == f"{card_no} 2 jobs have been added"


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


@pytest.fixture
def broken_templates(monkeypatch):
    def broken(*args, **kwargs):
        raise RuntimeError("template missing")
    monkeypatch.setattr("apps.common.mail.render_to_string", broken)


def test_a_broken_template_never_fails_a_password_or_account_request(
    api, admin_user, requester, nrb, commits, broken_templates
):
    requester.set_password(CURRENT)
    requester.save()

    reset = commits(api.post, reverse("auth-password-reset"), {"email": requester.email}, format="json")
    api.force_authenticate(requester)
    changed = commits(api.post, reverse("auth-password-change"),
                      {"current_password": CURRENT, "new_password": NEW},
                      format="json")
    api.force_authenticate(admin_user)
    created = commits(api.post, reverse("user-list"),
                      {"email": "brian.ochieng@ksg.ac.ke", "password": TYPED, "campus_id": nrb.pk},
                      format="json")

    assert (reset.status_code, changed.status_code, created.status_code) == (200, 200, 201)
    assert mail.outbox == []


def test_one_email_that_cannot_be_sent_stops_no_other(requester, nrb_hos, nrb_electrical_ticket, commits,
                                                       monkeypatch):
    from django.core.mail.backends.locmem import EmailBackend

    sent = EmailBackend.send_messages

    def refuses_the_hos(self, messages):
        if messages[0].to == [nrb_hos.email]:
            raise ConnectionResetError("dropped")
        return sent(self, messages)

    monkeypatch.setattr(EmailBackend, "send_messages", refuses_the_hos)
    commits(emit_ticket_created, nrb_electrical_ticket)

    assert [m.to for m in mail.outbox] == [[requester.email]]
    assert Notification.objects.get(user=nrb_hos).emailed is False, "left for the retry"
    assert Notification.objects.get(user=requester).emailed is True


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


def test_a_claim_whose_sender_died_before_sending_is_taken_again(requester, nrb_hos, nrb_electrical_ticket, commits):
    with mailing.muted():
        commits(emit_ticket_created, nrb_electrical_ticket)
    row = Notification.objects.get(user=nrb_hos)
    Notification.objects.filter(pk=row.pk).update(emailed=False, emailed_at=timezone.now())
    mailing.send_unsent()
    assert mail.outbox == []

    _claim_lapses(row)
    mailing.send_unsent()

    assert len(_to(nrb_hos)) == 1


def test_a_failing_escalation_check_still_sends_what_was_left(
    requester, nrb_hos, nrb_electrical_ticket, commits, monkeypatch
):
    from django.core.management import call_command

    with monkeypatch.context() as down:
        _send_fails(down)
        commits(emit_ticket_created, nrb_electrical_ticket)
    _claim_lapses(Notification.objects.get(user=nrb_hos))

    def broken(**kwargs):
        raise RuntimeError("escalation broke")
    monkeypatch.setattr("apps.tickets.management.commands.process_auto_escalations.record_run", broken)

    with pytest.raises(RuntimeError):
        call_command("process_auto_escalations", "--scheduled", stdout=io.StringIO())
    assert len(_to(nrb_hos)) == 1


def test_the_retry_leaves_a_held_message_until_well_past_its_hold(requester, nrb_hos):
    row = Notification.objects.create(user=nrb_hos, event_type="ticket_assigned", title="t", body="b",
                                      held_until=timezone.now() - timedelta(seconds=30))

    mailing.send_unsent()
    assert mail.outbox == []

    Notification.objects.filter(pk=row.pk).update(held_until=timezone.now() - mailing.HELD_MARGIN - timedelta(seconds=1))
    mailing.send_unsent()
    assert len(_to(nrb_hos)) == 1


def test_the_retry_leaves_out_what_is_a_day_old_and_what_was_muted(
    requester, nrb_hos, nrb_electrical_ticket, commits
):
    stale = Notification.objects.create(user=nrb_hos, event_type="ticket_created", title="t", body="b")
    Notification.objects.filter(pk=stale.pk).update(created_at=timezone.now() - mailing.RETRY_FOR - timedelta(minutes=1))
    with mailing.muted():
        commits(emit_ticket_created, nrb_electrical_ticket)

    mailing.send_unsent()

    assert Notification.objects.filter(user=nrb_hos).count() == 2
    assert mail.outbox == []


def test_an_escalation_check_sends_its_emails_as_one_batch(
    requester, nrb, electrical, nrb_hos, priorities, monkeypatch, django_capture_on_commit_callbacks
):
    from apps.tickets.escalation import record_run

    for _ in range(3):
        ticket = factories.make_ticket(requester, nrb, electrical)
        Ticket.objects.filter(pk=ticket.pk).update(clock_started_at=timezone.now() - timedelta(days=30))
    batches = []
    monkeypatch.setattr("apps.common.mail.in_background",
                        lambda fn, *args, **kwargs: batches.append(args) or fn(*args))

    with django_capture_on_commit_callbacks(execute=True):
        run = record_run()

    assert run.to_hos == 3
    assert len(batches) == 1
    assert len(_to(nrb_hos)) == 3


def test_a_card_of_many_jobs_is_emailed_from_one_batch(
    api, requester, nrb_hos, card_jobs, priorities, commits, monkeypatch
):
    batches = []
    monkeypatch.setattr("apps.common.mail.in_background",
                        lambda fn, *args, **kwargs: batches.append(args) or fn(*args))
    api.force_authenticate(requester)

    commits(api.post, reverse("job-card-create"), {"jobs": card_jobs}, format="json")

    assert len(batches) == 1


def test_a_dropped_mail_server_connection_is_reopened_for_the_next_message(monkeypatch):
    from django.core.mail import EmailMessage
    from django.core.mail.backends.locmem import EmailBackend

    opened = []

    class DropsOnce(EmailBackend):
        def open(self):
            opened.append(self)
            self.dead = False

        def send_messages(self, messages):
            if self.dead or messages[0].to == ["first@example.test"]:
                self.dead = True
                raise ConnectionResetError("server went away")
            return super().send_messages(messages)

    monkeypatch.setattr("apps.common.mail.get_connection", DropsOnce)
    from apps.common import mail as sending

    failed = sending.deliver([EmailMessage("a", "b", to=[f"{who}@example.test"]) for who in ("first", "second", "third")],
                             "test email(s)")

    assert [m.to for m in failed] == [["first@example.test"]]
    assert [m.to for m in mail.outbox] == [["second@example.test"], ["third@example.test"]]
    assert len(opened) == 2


@pytest.mark.parametrize("refusal", ["no such mailbox", "message too large", "a newline in the subject"])
def test_an_email_that_can_never_go_is_dropped_not_retried(requester, nrb_hos, nrb_electrical_ticket, commits,
                                                             monkeypatch, refusal):
    from smtplib import SMTPDataError, SMTPRecipientsRefused

    from django.core.mail.backends.locmem import EmailBackend

    def refuses(self, messages):
        if refusal == "no such mailbox":
            raise SMTPRecipientsRefused({nrb_hos.email: (550, b"no such mailbox")})
        if refusal == "a newline in the subject":
            raise ValueError("Header values may not contain linefeed or carriage return characters")
        raise SMTPDataError(552, b"message too large")

    monkeypatch.setattr(EmailBackend, "send_messages", refuses)
    commits(emit_ticket_created, nrb_electrical_ticket)

    assert Notification.objects.get(user=nrb_hos).emailed is True


def test_an_unreachable_mail_server_is_tried_once_per_batch(monkeypatch):
    from django.core.mail import EmailMessage
    from apps.common import mail as sending

    tries = []

    def unreachable(*args, **kwargs):
        tries.append(1)
        raise ConnectionRefusedError("no mail server")

    monkeypatch.setattr("apps.common.mail.get_connection", unreachable)
    failed = sending.deliver([EmailMessage("a", "b", to=[f"p{n}@example.test"]) for n in range(5)], "test email(s)")

    assert len(failed) == 5 and len(tries) == 1


def test_a_thread_that_cannot_start_fails_no_request(api, requester, nrb_hos, nrb_electrical_ticket, commits,
                                                    monkeypatch):
    def no_threads(*args, **kwargs):
        raise RuntimeError("can't start new thread")

    monkeypatch.setattr("apps.common.mail.in_background", no_threads)

    assert commits(api.post, reverse("auth-password-reset"), {"email": requester.email}, format="json").status_code == 200
    commits(emit_ticket_created, nrb_electrical_ticket)
    assert Notification.objects.filter(user=nrb_hos).exists()


def test_a_bulk_assignment_emails_from_one_batch(
    api, nrb_hos, nrb_electrician, requester, nrb, electrical, priorities, monkeypatch,
    django_capture_on_commit_callbacks
):
    batches = []
    monkeypatch.setattr("apps.common.mail.in_background",
                        lambda fn, *args, **kwargs: batches.append(args))
    jobs = [factories.make_ticket(requester, nrb, electrical) for _ in range(3)]
    api.force_authenticate(nrb_hos)

    with django_capture_on_commit_callbacks(execute=True):
        api.post(reverse("ticket-bulk-assign"),
                 {"jobs": [{"id": t.pk, "holder": None, "assigned_to": nrb_electrician.pk} for t in jobs]}, format="json")

    assert len(batches) == 1


def test_a_job_joining_a_message_while_it_is_emailed_leaves_that_version_to_its_own_email(
    requester, nrb_hos, nrb_electrical_ticket, commits, monkeypatch
):
    with mailing.muted():
        commits(emit_ticket_created, nrb_electrical_ticket)
    row = Notification.objects.get(user=nrb_hos)
    Notification.objects.filter(pk=row.pk).update(emailed=False)
    built = mailing.emails.compose

    def merged_meanwhile(message_row):
        Notification.objects.filter(pk=message_row.pk).update(emailed_at=None)
        return built(message_row)

    monkeypatch.setattr(mailing.emails, "compose", merged_meanwhile)
    mailing.send_due([row.pk])

    row.refresh_from_db()
    assert row.emailed is False, "the merged version is still to be emailed"


def test_jobs_on_a_card_resolved_one_request_after_another_reach_the_requester_as_one_email(
    api, requester, nrb_hos, nrb_electrician, card_jobs, priorities, commits, monkeypatch
):
    from apps.notifications.notify import emit_ticket_resolved

    api.force_authenticate(requester)
    card_no = commits(api.post, reverse("job-card-create"), {"jobs": card_jobs}, format="json").json()["card_no"]
    mail.outbox.clear()
    # What would go at once goes at once; what waits runs once every job has moved.
    waiting = []
    monkeypatch.setattr("apps.common.mail.in_background", lambda fn, *args, **kwargs: (
        waiting.append((fn, args)) if fn is mailing._send_when_due else fn(*args)))

    for ticket in Ticket.objects.filter(job_card__card_no=card_no).order_by("pk"):
        commits(emit_ticket_resolved, ticket, nrb_electrician)
    for fn, args in waiting:
        fn(*args)

    [email] = _to(requester)
    for room in ("Room 12", "Room 14", "Room 16"):
        assert room in email.body


@pytest.mark.parametrize("refusal", ["greylisted", "daily limit", "sender refused"])
def test_a_refusal_that_may_pass_later_leaves_the_email_for_the_retry(
    requester, nrb_hos, nrb_electrical_ticket, commits, monkeypatch, refusal
):
    from smtplib import SMTPDataError, SMTPRecipientsRefused, SMTPSenderRefused

    from django.core.mail.backends.locmem import EmailBackend

    tries = []

    def refuses(self, messages):
        tries.append(messages[0].to)
        if refusal == "greylisted":
            raise SMTPRecipientsRefused({messages[0].to[0]: (451, b"try again later")})
        if refusal == "daily limit":
            raise SMTPDataError(550, b"5.4.5 Daily user sending limit exceeded")
        raise SMTPSenderRefused(553, b"not allowed to send as this address", "resolver@example.test")

    monkeypatch.setattr(EmailBackend, "send_messages", refuses)
    with mailing.together():
        emit_ticket_created(nrb_electrical_ticket)
    mailing.send_due(list(Notification.objects.values_list("pk", flat=True)))

    assert not Notification.objects.filter(emailed=True).exists()
    if refusal != "greylisted":
        assert len(tries) == 1, "the batch stops at the first refusal of the sender"


def test_a_cards_message_waits_until_no_job_has_joined_it_for_a_while(
    requester, nrb_hos, nrb_electrical_ticket, monkeypatch
):
    row = Notification.objects.create(user=nrb_hos, event_type="ticket_created", title="t", body="b")
    waits = []

    def time_passes(seconds):
        waits.append(seconds)
        if len(waits) == 1:
            # A job joins while the first wait runs.
            Notification.objects.filter(pk=row.pk).update(created_at=timezone.now())
        else:
            Notification.objects.filter(pk=row.pk).update(created_at=timezone.now() - mailing.CARD_SETTLE)

    monkeypatch.setattr(mailing, "_wait", time_passes)
    mailing._send_when_due([row.pk], timezone.now(), settle=True)

    assert len(waits) == 2
    assert len(_to(nrb_hos)) == 1
