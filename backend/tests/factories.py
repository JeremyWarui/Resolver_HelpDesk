"""Object builders for the test suite.

Plain functions. The org-level builders are get_or_create, so two tests
asking for `campus("NRB")` get the same row.
"""

import io
import secrets
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.urls import reverse
from django.utils import timezone

from apps.accounts.models import CAMPUS_ROLES, TechnicianTrade
from apps.accounts.posts import assign_role
from apps.org.models import Campus, ensure_priorities, Facility, FacilityType, Priority, ServiceItem, Trade
from apps.tickets.models import PENDING_REASON_CODES, JobCard, Ticket

User = get_user_model()


def make_campus(code, name=None):
    return Campus.objects.get_or_create(
        code=code, defaults={"name": name or f"{code} Campus"}
    )[0]


def make_trade(name="Electrical", code=None, **kwargs):
    """A trade. Global — every campus fields every trade."""
    return Trade.objects.get_or_create(
        name=name, defaults={"code": code or name[:3].upper(), **kwargs}
    )[0]


def make_service_item(trade, name="Faulty socket"):
    return ServiceItem.objects.get_or_create(trade=trade, name=name)[0]


def make_facility_type(code="building", name=None):
    return FacilityType.objects.get_or_create(
        code=code, defaults={"name": name or code.replace("_", " ").title()}
    )[0]


def make_facility(campus, name="Administration Block", facility_type=None):
    """A place on a campus. Every ticket carries one, so `make_ticket` defaults
    to this campus's block."""
    return Facility.objects.get_or_create(
        campus=campus,
        name=name,
        defaults={"facility_type": facility_type or make_facility_type()},
    )[0]


def an_image(name="photo.jpg", size=(60, 40), fmt="JPEG"):
    """A real encoded image; process_upload opens it with Pillow."""
    from PIL import Image

    buf = io.BytesIO()
    Image.new("RGB", size, (120, 30, 30)).save(buf, format=fmt)
    mime = "image/jpeg" if fmt == "JPEG" else f"image/{fmt.lower()}"
    return SimpleUploadedFile(name, buf.getvalue(), content_type=mime)


def a_password() -> str:
    """A fresh strong password, so no test writes one into the source."""
    return f"pw-{secrets.token_urlsafe(12)}"


def make_user(username, campus=None, role=None, trades=()):
    """Create a user at a campus and, optionally, give them their one post.

    A campus-scoped role is scoped to the campus they work at, which is what
    every fixture wants. The role goes through `assign_role`, so a fixture
    grants exactly the access production would.
    """
    user = User.objects.create_user(
        username=username,
        password="pw",
        email=f"{username}@example.test",
        campus=campus,
    )
    if role is not None:
        scope = {"campus": campus} if role in CAMPUS_ROLES else {}
        assign_role(user, role, trades=list(trades), **scope)
    return user


def make_technician(username, campus, trades):
    """A technician holding specific (campus, trade) pairs.

    For a technician working a *second* campus, call `link_technician` after:
    the role row names one campus, while scope matches on the pairs, and the
    difference between those two is the bug the multi-campus test exists to
    catch.
    """
    return make_user(
        username, campus=campus, role="technician", trades=list(trades)
    )


def link_technician(user, campus, trade):
    """One more (campus, trade) pair beside the ones `assign_role` wrote."""
    return TechnicianTrade.objects.get_or_create(user=user, campus=campus, trade=trade)[0]


def escalate(ticket, now):
    """Run the escalation check on one ticket, as a run would. Returns whether it moved."""
    from apps.tickets.escalation import _escalate_candidates

    moved = [reached for _, _, reached in _escalate_candidates([(ticket.pk, ticket.current_level)], now)]
    if moved:
        ticket.current_level = moved[0]
    return bool(moved)


def make_priorities():
    """Create the four priorities the system ships with.

    From `sla.PRIORITY_LEVELS`, the same table `seed` writes, so the suite
    exercises the SLA windows the product actually runs on. Low (rank 1) is
    what `Priority.default()` returns.
    """
    return list(ensure_priorities().values())


def make_ticket(raised_by, campus, trade, service_item=None, **kwargs):
    """A ticket in a specific (campus, trade) — the pair scope matches on.

    Opens at the default priority unless a test overrides it, mirroring
    production: the HOS sets priority at assignment, not the requester. It is
    the one job on a card of its own, numbered `<card_no>/1`.
    """
    kwargs.setdefault("priority", Priority.default())
    kwargs.setdefault("requester_campus", campus)
    kwargs.setdefault("facility", make_facility(kwargs["requester_campus"]))
    kwargs.setdefault("description", "test ticket")
    kwargs.setdefault("contact_phone", "+254700000000")
    if kwargs.get("status") == "pending":
        kwargs.setdefault("pending_reason", PENDING_REASON_CODES[0])
    if "job_card" not in kwargs:
        kwargs["job_card"] = JobCard.objects.create(
            raised_by=raised_by,
            requester_campus=kwargs["requester_campus"],
            contact_phone=kwargs["contact_phone"],
        )
    if "ticket_no" not in kwargs:
        kwargs["ticket_no"] = f"{kwargs['job_card'].card_no}/1"
    # Due dates come from the same helper production uses; leaving them null would
    # quietly disable every SLA assertion downstream.
    now = timezone.now()
    response_due, resolution_due = kwargs["priority"].due_dates(now)
    kwargs.setdefault("clock_started_at", now)
    kwargs.setdefault("response_due_at", response_due)
    kwargs.setdefault("resolution_due_at", resolution_due)
    return Ticket.objects.create(
        raised_by=raised_by,
        trade=trade,
        service_item=service_item or make_service_item(trade),
        **kwargs,
    )


def at_status(status):
    """The columns that put a ticket at `status` by a direct write; a hold gets the first reason."""
    return {"status": status, "pending_reason": PENDING_REASON_CODES[0] if status == "pending" else ""}


def hand_to(ticket, technician, status="assigned"):
    """Give `ticket` to `technician` at `status`, writing no trail or message; a hold gets the first reason."""
    ticket.assigned_to = technician
    ticket.status = status
    ticket.pending_reason = PENDING_REASON_CODES[0] if status == "pending" else ""
    ticket.save(update_fields=["assigned_to", "status", "pending_reason"])
    return ticket


def resolve(ticket, technician, note="", notify=True, claimed=False):
    """Carry an open ticket to resolved with `note`, and return it.

    By default the ticket is handed to `technician` with no assignment row, and
    `notify` says whether its moves to assigned and in progress send messages.
    With `claimed`, the technician claims it instead, as the claim button does.
    """
    from apps.tickets.lifecycle import claim_ticket, transition_status

    if claimed:
        claim_ticket(ticket, technician)
    else:
        ticket.assigned_to = technician
        ticket.save(update_fields=["assigned_to"])
        for status in ("assigned", "in_progress"):
            transition_status(ticket, status, technician, notify=notify)
    transition_status(ticket, "resolved", technician, reason=note)
    return ticket


def make_job_at(requester, campus, trade, *, days_ago=3, hours=0, place="", facility=None, item=None, repaired=True):
    """A job raised `days_ago` days and `hours` hours ago at `facility` (the campus's block unless given), `place`
    inside it, and repaired an hour later unless `repaired` is False."""
    ticket = make_ticket(
        requester, campus, trade, service_item=item, facility=facility or make_facility(campus),
        location_detail=place,
    )
    raised = timezone.now() - timedelta(days=days_ago, hours=hours)
    fields = {"created_at": raised, "clock_started_at": raised}
    if repaired:
        fields |= {"status": "resolved", "resolved_at": raised + timedelta(hours=1)}
    Ticket.objects.filter(pk=ticket.pk).update(**fields)
    return ticket


def raise_job(api, service_item, location=None, description="Needs fixing", **card):
    """POST a job card holding one job, which is how every ticket is raised."""
    job = {"service_item": service_item.pk, "description": description}
    if location is not None:
        job["location"] = location
    return api.post(reverse("job-card-create"), {"jobs": [job], **card}, format="json")


def job_id(response):
    """The ticket id of the one job `raise_job` raised."""
    return response.json()["jobs"][0]["id"]


def rate_ticket(ticket, rating, comment=""):
    """Rate a ticket the way `TicketFeedbackView` does, and return the ticket."""
    ticket.rating = rating
    ticket.rating_comment = comment
    ticket.rated_at = timezone.now()
    ticket.save(update_fields=["rating", "rating_comment", "rated_at"])
    return ticket


def age_past(ticket, threshold):
    """Backdate a ticket to just past one of its own priority's thresholds.

    The minutes are read off the priority, so retuning the SLA policy cannot
    quietly stop a test from testing escalation.
    """
    return age_ticket(ticket, minutes=getattr(ticket.priority, threshold) + 1)


def age_ticket(ticket, **delta):
    """Backdate a ticket so it has genuinely been waiting.

    `created_at` is auto_now_add and cannot be assigned, so this is an UPDATE
    followed by a refresh.
    """
    then = timezone.now() - timedelta(**delta)
    Ticket.objects.filter(pk=ticket.pk).update(created_at=then, clock_started_at=then)
    ticket.refresh_from_db()
    return ticket


def assign(api, supervisor, ticket, technician, **body):
    """Hand one job to `technician` as every screen does, through bulk assign, and let its undo window pass.

    Returns the response; `response.json()["jobs"][0]` says what became of the job.
    """
    from apps.notifications.models import Notification

    # Who has it now, as the table would show it, whatever the caller's copy of the ticket says.
    holder = Ticket.objects.filter(pk=ticket.pk).values_list("assigned_to_id", flat=True).first()
    api.force_authenticate(supervisor)
    response = api.post(
        reverse("ticket-bulk-assign"),
        {"jobs": [{"id": ticket.pk, "holder": holder}], "assigned_to": technician.pk, **body},
        format="json",
    )
    token = response.json().get("undo_token") if response.status_code == 200 else None
    if token:
        Notification.objects.filter(batch=token).update(held_until=None)
    return response


def assign_ok(api, supervisor, ticket, technician, note=""):
    """`assign`, failing the test unless the job was handed over."""
    response = assign(api, supervisor, ticket, technician, note=note)
    assert response.json()["jobs"][0]["ok"] is True, response.json()


def move(api, actor, ticket, status, **extra):
    """POST a status change as `actor`, failing the test unless it lands."""
    api.force_authenticate(actor)
    response = api.post(reverse("ticket-status", args=[ticket.pk]), {"status": status, **extra}, format="json")
    assert response.status_code == 204, response.json()
