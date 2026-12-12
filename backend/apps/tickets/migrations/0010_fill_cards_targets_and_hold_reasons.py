"""Give every job what 0011 requires of it: a job card, a number, both targets, and a hold reason while held.

A row the app wrote already has all four. An older one gets a card and a number. A job held with no reason
takes the reason its latest hold row recorded. A job with no target, or a hold no trail row explains, stops
the migration and is named: inventing either would change a report's figures.
"""

from django.db import migrations

REASONS = (
    "material_not_in_store",
    "awaiting_material_requested",
    "requester_unavailable",
    "location_inaccessible",
    "additional_labour_required",
    "technical_assistance_required",
)


def fill(apps, schema_editor):
    Ticket = apps.get_model("tickets", "Ticket")
    JobCard = apps.get_model("tickets", "JobCard")
    TicketLog = apps.get_model("tickets", "TicketLog")

    for ticket in Ticket.objects.filter(ticket_no__isnull=True).select_related("requester_campus"):
        Ticket.objects.filter(pk=ticket.pk).update(ticket_no=f"TKT-{ticket.requester_campus.code.upper()}-{ticket.pk:05d}")

    for ticket in Ticket.objects.filter(job_card__isnull=True).select_related("requester_campus"):
        card = JobCard.objects.create(
            raised_by_id=ticket.raised_by_id,
            requester_campus_id=ticket.requester_campus_id,
            contact_phone=ticket.contact_phone,
        )
        JobCard.objects.filter(pk=card.pk).update(
            card_no=f"JC-{ticket.requester_campus.code.upper()}-{card.pk:05d}", created_at=ticket.created_at
        )
        Ticket.objects.filter(pk=ticket.pk).update(job_card=card)

    problems = [
        f"no SLA target: {no}"
        for no in (
            Ticket.objects.filter(response_due_at__isnull=True) | Ticket.objects.filter(resolution_due_at__isnull=True)
        ).values_list("ticket_no", flat=True)
    ]

    Ticket.objects.exclude(status="pending").exclude(pending_reason="").update(pending_reason="")
    for ticket in Ticket.objects.filter(status="pending").exclude(pending_reason__in=REASONS):
        # The row that put it on hold this time; an earlier, finished hold says nothing about this one.
        latest = (
            TicketLog.objects.filter(ticket=ticket, to_value="pending")
            .order_by("-created_at", "-id")
            .values_list("hold_reason", flat=True)
            .first()
        )
        if latest in REASONS:
            Ticket.objects.filter(pk=ticket.pk).update(pending_reason=latest)
        else:
            problems.append(f"on hold with no reason: {ticket.ticket_no}")
    if problems:
        raise RuntimeError(
            "Fix these jobs by hand, then migrate again (a held job needs one of the six reasons in "
            f"pending_reason; a job with no target needs both due dates): {'; '.join(problems)}."
        )


class Migration(migrations.Migration):

    dependencies = [
        ("org", "0007_priorities_and_facilities_move_in"),
        ("tickets", "0009_hold_reason_on_the_trail"),
    ]

    operations = [migrations.RunPython(fill, migrations.RunPython.noop)]
