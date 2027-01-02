"""Two writers at once, on a real PostgreSQL.

SQLite has no row locks, so these skip on the default suite. Run them with

    pytest tests/test_concurrency_postgres.py --ds=resolver.test_settings_postgres

Each test either holds a row (or a unique slot) and waits until PostgreSQL
reports the second writer blocked on it, or starts two writers at one barrier;
then it checks what the lock or the constraint protects.
"""

import threading
import time

import pytest
from django.db import connection, transaction
from django.urls import reverse
from rest_framework.test import APIClient

from apps.accounts.models import RoleAssignment
from apps.accounts.posts import PostRefused, assign_role
from apps.tickets.lifecycle import assign_ticket
from apps.tickets.models import Ticket
from tests import factories

pytestmark = [
    pytest.mark.django_db(transaction=True),
    pytest.mark.skipif(
        connection.vendor != "postgresql", reason="row locks need PostgreSQL"
    ),
]

def someone_waits_on_a_lock(timeout=10, count=1):
    """Whether `count` other connections are blocked on a lock, polling until `timeout`.

    Read from PostgreSQL itself, so a writer that is merely slow to start is
    never mistaken for one waiting on the row. The statistics are re-read on
    each poll, since a transaction otherwise keeps its first view of them.
    """
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        with connection.cursor() as cursor:
            cursor.execute("SELECT pg_stat_clear_snapshot()")
            cursor.execute(
                "SELECT count(*) FROM pg_stat_activity"
                " WHERE wait_event_type = 'Lock' AND datname = current_database()"
            )
            if cursor.fetchone()[0] >= count:
                return True
        time.sleep(0.05)
    return False


def in_thread(fn):
    """Run `fn` on its own database connection; the dict gets its result or error."""
    out = {}

    def run():
        try:
            out["value"] = fn()
        except Exception as exc:  # noqa: BLE001 — the test inspects it
            out["error"] = exc
        finally:
            connection.close()

    thread = threading.Thread(target=run)
    thread.start()
    return thread, out


def client_for(user):
    api = APIClient()
    api.force_authenticate(user)
    return api


def at_once(*fns):
    """Start every function on its own thread at the same moment; return their results."""
    barrier = threading.Barrier(len(fns))

    def waiting(fn):
        def go():
            barrier.wait()
            return fn()
        return go

    started = [in_thread(waiting(fn)) for fn in fns]
    for thread, _ in started:
        thread.join(timeout=30)
    return [out for _, out in started]


def test_a_status_change_waits_for_an_escalation_and_keeps_its_level(
    nrb_electrical_ticket, nrb_electrician, nrb_hos
):
    """The escalation run holds the row and moves it to the HOS. The technician's
    status change, arriving meanwhile, must not write the old level back."""
    assign_ticket(nrb_electrical_ticket, nrb_electrician, nrb_hos)
    locked, release = threading.Event(), threading.Event()

    def escalate():
        with transaction.atomic():
            ticket = Ticket.objects.select_for_update().get(pk=nrb_electrical_ticket.pk)
            locked.set()
            ticket.current_level = "hos"
            ticket.save(update_fields=["current_level"])
            release.wait(10)

    escalation, _ = in_thread(escalate)
    locked.wait(10)
    change, result = in_thread(
        lambda: client_for(nrb_electrician).post(
            reverse("ticket-status", args=[nrb_electrical_ticket.pk]),
            {"status": "in_progress"},
            format="json",
        )
    )
    assert someone_waits_on_a_lock(), "the status change never reached the row"
    release.set()
    escalation.join(10)
    change.join(10)

    assert result["value"].status_code == 204, result["value"].json()
    stored = Ticket.objects.get(pk=nrb_electrical_ticket.pk)
    assert stored.status == "in_progress"
    assert stored.current_level == "hos"


def test_two_technicians_claiming_at_once_one_wins(
    nrb_electrical_ticket, nrb_electrician, nrb
):
    other = factories.make_technician("elec_two", nrb, [nrb_electrical_ticket.trade])
    url = reverse("ticket-claim", args=[nrb_electrical_ticket.pk])

    results = at_once(
        lambda: client_for(nrb_electrician).post(url),
        lambda: client_for(other).post(url),
    )

    assert sorted(r["value"].status_code for r in results) == [204, 409], results
    assert Ticket.objects.get(pk=nrb_electrical_ticket.pk).status == "in_progress"


def test_two_admins_filling_one_post_leave_one_holder():
    """Both read the post as vacant; the database keeps one holder, and the
    other admin is told to reload."""
    campus = factories.make_campus("KSM", "Kisumu")
    first = factories.make_user("first.hos", campus=campus)
    second = factories.make_user("second.hos", campus=campus)

    results = at_once(
        lambda: assign_role(first, "hos", campus=campus),
        lambda: assign_role(second, "hos", campus=campus),
    )

    assert RoleAssignment.objects.filter(role="hos", campus=campus).count() == 1
    errors = [r["error"] for r in results if "error" in r]
    assert all(isinstance(e, PostRefused) for e in errors), errors


def test_a_cancel_and_an_assignment_at_once_leave_one_of_them(
    requester, nrb_hos, nrb_electrician, nrb_electrical_ticket
):
    """The requester withdraws the job as the HOS hands it out: one wins, never both."""
    pk = nrb_electrical_ticket.pk
    cancel, assign = at_once(
        lambda: client_for(requester).post(reverse("ticket-cancel", args=[pk]), {}, format="json").status_code,
        lambda: client_for(nrb_hos).post(
            reverse("ticket-bulk-assign"), {"jobs": [{"id": pk, "holder": None, "assigned_to": nrb_electrician.pk}]}, format="json"
        ).json()["jobs"][0]["ok"],
    )

    ticket = Ticket.objects.get(pk=pk)
    # Exactly one of them happened.
    assert (cancel["value"] == 204) != assign["value"]
    assert (ticket.status, ticket.assigned_to_id) in (("cancelled", None), ("assigned", nrb_electrician.pk))


def test_two_additions_to_one_card_at_once_take_different_numbers(
    api, requester, electrical, somewhere, priorities
):
    item = factories.make_service_item(electrical)
    job = {"service_item": item.pk, "location": somewhere}
    api.force_authenticate(requester)
    card_no = api.post(reverse("job-card-create"), {"jobs": [job]}, format="json").json()["card_no"]

    def add():
        return client_for(requester).post(reverse("job-card-jobs", args=[card_no]), {"jobs": [job]}, format="json").json()

    first, second = at_once(add, add)

    numbers = {first["value"]["jobs"][0]["ticket_no"], second["value"]["jobs"][0]["ticket_no"]}
    assert numbers == {f"{card_no}/2", f"{card_no}/3"}
