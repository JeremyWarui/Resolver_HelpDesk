"""A message as an email: its own words, where the ticket stands, its facts, and a button to it."""

from urllib.parse import urlencode

from django.utils import timezone
from django.utils.html import format_html

from apps.accounts.identity import display_name
from apps.analytics.metrics import REPORT_TZ
from apps.common import mail
from apps.tickets.models import Ticket

# What `compose` follows from the message, for its query to fetch at once.
READS = ("user__role_assignment", "actor", "job_card")

# The first part of each role's addresses: `ROLE_BASE` in the frontend's `constants/roles.ts`.
ROLE_BASE = {
    "technician": "/tech", "hos": "/hos", "hod": "/hod", "manager": "/director", "admin": "/dashboard",
}

BLUE, TEAL, VIOLET = ("#e8f0fe", "#1e4fb0"), ("#e0f2f7", "#0e5e73"), ("#efe9fb", "#5b2a9e")
GREEN, AMBER, RED, GREY = ("#e3f1e8", "#0b5d3b"), ("#fef3c7", "#92400e"), ("#fee2e2", "#b91c1c"), ("#eeeef0", "#3f3f46")

# The word at the top of the card with its ground and ink, by event, or by where a status change moved the job.
PILLS = {
    "ticket_created": ("New", BLUE),
    "ticket_assigned": ("Assigned", TEAL),
    "assigned": ("Reassigned", GREY),
    "pending": ("On hold", VIOLET),
    "cancelled": ("Cancelled", GREY),
    "ticket_resolved": ("Resolved", GREEN),
    "ticket_rated": ("Rated", AMBER),
    "ticket_escalated": ("Escalated", RED),
    "comment_added": ("Comment", GREY),
}

# What the box holding someone's own words is called; "Note" otherwise.
NOTE_TITLES = {
    "ticket_resolved": "What was done",
    "ticket_rated": "Comment",
    "ticket_escalated": "Why",
    "cancelled": "Why",
    "comment_added": "Comment",
    "feedback_replied": "Reply",
}

# How far along the requester's four steps each update is.
STEPS = ("Received", "Assigned", "Resolved", "Rated")
STEP = {"ticket_created": 1, "ticket_assigned": 2, "pending": 2, "ticket_resolved": 3}


def compose(row):
    """The email for one message, its subject the message's title."""
    user = row.user
    kind = row.to_status if row.event_type == "ticket_status_changed" else row.event_type
    parts = _of_jobs(row, kind) if row.job_card else {
        "heading": row.title, "lead": row.body,
        "button_url": mail.app_url(f"{_base(user)}/notifications"), "button_label": "Open Resolver",
    }
    parts.setdefault("pill", PILLS.get(kind))
    return mail.compose(
        "notification", user.email, row.title, name=user.first_name or display_name(user),
        preview=row.body, note=row.note, note_title=NOTE_TITLES.get(kind, "Note"), **parts,
    )


def _of_jobs(row, kind) -> dict:
    """What an email about one job or several says besides the message's own words."""
    user, listed = row.user, row.jobs
    tickets = Ticket.objects.select_related("service_item__item", "facility", "priority", "assigned_to").in_bulk(
        [job["id"] for job in listed])
    ticket = tickets[listed[0]["id"]] if len(listed) == 1 else None
    # Someone who raised the job may be told of it as its technician, or as the level it climbed to.
    as_staff = kind == "ticket_escalated" or (kind == "ticket_assigned" and not row.to_status)
    mine = row.job_card.raised_by_id == user.pk and not as_staff
    # The words after the number: "has been resolved", or a sentence of their own.
    words = row.title.split(" ", 1)[1]
    technicians = {t.assigned_to for t in tickets.values() if t.assigned_to and t.assigned_to_id != user.pk}
    parts = {
        "heading": f"{'Your' if mine else 'A'} ticket {words}" if words[0].islower() else words,
        "lead": (_lead_to_requester if mine else _lead_to_staff)(row, kind, [t.status for t in tickets.values()]),
        "facts": _facts(row, kind, ticket, mine) if ticket else [],
        "jobs": [] if ticket else [
            {**job, "place": tickets[job["id"]].place} for job in listed
        ],
        **_button(row, kind, ticket, mine),
    }
    if technicians and not mine and kind != "ticket_assigned":
        names = ", ".join(sorted(display_name(t) for t in technicians))
        parts["facts"].append(("Technician" if len(technicians) == 1 else "Technicians", names))
    if mine:
        if kind == "ticket_created":
            parts["pill"] = ("Received", BLUE)
        if kind in STEP:
            parts["steps"] = _steps(STEP[kind], held=kind == "pending")
    return parts


def _lead_to_requester(row, kind, statuses) -> str:
    if kind == "ticket_created":
        return f"Your job card is {row.job_card.card_no}. We shall keep you updated on its progress."
    if kind == "ticket_assigned":
        if set(statuses) == {"assigned"}:
            return "Work will start soon. You do not need to do anything."
        return "Work has started. You do not need to do anything." if set(statuses) == {"in_progress"} else ""
    return {
        "pending": "Work will continue once this is sorted out.",
        "ticket_resolved": "Please rate the work. Your rating closes the ticket.",
    }.get(kind, "")


def _lead_to_staff(row, kind, statuses) -> str:
    if kind == "ticket_created" and "open" in statuses:
        n = statuses.count("open")
        return f"{row.job_card.card_no} has {n} job{'' if n == 1 else 's'} waiting to be assigned."
    if kind == "ticket_escalated" and row.actor_id is None:
        return "It has been open longer than its priority allows."
    return "Nobody needs to go." if kind == "cancelled" else ""


def _facts(row, kind, ticket, mine) -> list:
    """The rows under the heading for a message about one job, as (name, value)."""
    facts = [("Ticket", ticket.ticket_no), ("Problem", ticket.service_item.label), ("Where", ticket.place)]
    said = row.jobs[0].get("said")
    if kind == "ticket_rated":
        stars = int(said[0])
        facts.insert(0, ("Rating", format_html(
            '<span style="font-size:17px;color:#d97706;">{}</span> {}', "★" * stars + "☆" * (5 - stars), said)))
    if kind == "pending" and said:
        facts.append(("Reason", said))
    if kind == "ticket_escalated" and row.user_id == ticket.assigned_to_id:
        facts.append(("Now with", f"The {ticket.current_level.upper()}"))
    if kind == "comment_added" and row.actor and not mine:
        facts.append(("From", display_name(row.actor)))
    if kind == "ticket_assigned" and not mine:
        facts += [("Priority", ticket.priority.name), ("Finish by", _when(ticket.resolution_due_at))]
    return facts


def _button(row, kind, ticket, mine) -> dict:
    """Where the button goes: the job itself, the card, or for staff their tickets on that card."""
    base, card_no = _base(row.user), row.job_card.card_no
    on_card = urlencode({"search": card_no})
    technician = base == ROLE_BASE["technician"]
    if mine:
        label = {"ticket_created": "Follow your ticket", "ticket_resolved": "Rate the work"}.get(kind, "View ticket")
        path = f"/jobs/{ticket.pk}" if ticket and kind != "ticket_created" else f"/cards/{card_no}"
    elif kind == "ticket_created":
        path, label = f"/tickets?{on_card}", f"Assign the job{'' if ticket else 's'}"
    elif kind == "ticket_rated" and technician:
        path, label = "/feedback", "See your ratings"
    elif ticket:
        path, label = f"/jobs/{ticket.pk}", "Open ticket"
    else:
        path, label = f"{'' if technician else '/tickets'}?{on_card}", "Open the jobs"
    return {"button_url": mail.app_url(base + path), "button_label": label}


def _steps(done, held) -> list:
    """The requester's progress bar: each step's name and ink, and whether it is the one they are at."""
    steps = []
    for i, name in enumerate(STEPS, start=1):
        now = i == done
        ink = VIOLET[1] if held and now else GREEN[1] if i <= done else "#dcdce0"
        steps.append({"name": "On hold" if held and now else name, "ink": ink, "now": now})
    return steps


def _base(user) -> str:
    return ROLE_BASE.get(user.role, "/user")


def _when(moment) -> str:
    """ "Friday 4 December, 5:00 pm", Kenyan time."""
    local = timezone.localtime(moment, REPORT_TZ)
    return f"{local:%A} {local.day} {local:%B}, {local.hour % 12 or 12}:{local:%M} {'am' if local.hour < 12 else 'pm'}"
