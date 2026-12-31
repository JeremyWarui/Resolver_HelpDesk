"""The Ticket querysets every read starts from, narrowed by role.

Scope derives server-side from the JWT role claim, never from client
params, and fails closed: a role with no rule sees nothing.
"""

from django.db.models import Exists, F, OuterRef, Subquery, TextField, Value
from django.db.models.functions import Coalesce

from apps.accounts.models import TechnicianTrade
from apps.accounts.scope import role_holds_campus


def ticket_base_qs():
    """The one Ticket queryset every read starts from, most recently updated first.

    Carries the relations `TicketReadSerializer` touches. A second copy
    elsewhere costs a query per row.
    """
    from apps.tickets.models import Ticket

    return Ticket.objects.select_related(
        "trade",
        "priority",
        "service_item__item",
        "assigned_to",
        "raised_by",
        "requester_campus",
        "job_card",
        "facility",
    ).order_by("-updated_at")


def with_handover_note(qs):
    """Annotate each ticket with what its holder was told when it was handed to them.

    A reopen restarts the clock, so a reopened ticket carries no old handover. An assignment that was
    undone hands nothing over, and neither does assigning it again to its holder with nothing to say.
    """
    from apps.tickets.models import TicketLog

    assigned = TicketLog.objects.filter(event_type__in=("assigned", "reassigned"))
    # An undo takes back the assignment just before it.
    undone_at = TicketLog.objects.filter(
        ticket=OuterRef("ticket"), event_type="unassigned", id__gt=OuterRef("id")
    ).order_by("id")
    last = (
        assigned.filter(ticket=OuterRef("pk"), created_at__gte=OuterRef("clock_started_at"))
        .exclude(reason="", from_value=F("to_value"))
        .annotate(undone_by=Subquery(undone_at.values("id")[:1]))
        .exclude(
            ~Exists(
                assigned.filter(ticket=OuterRef("ticket"), id__gt=OuterRef("id"), id__lt=OuterRef("undone_by"))
            ),
            undone_by__isnull=False,
        )
        .order_by("-created_at", "-id")
    )
    return qs.annotate(
        handover_note=Coalesce(Subquery(last.values("reason")[:1]), Value(""), output_field=TextField())
    )


def scoped_ticket_qs(user, role):
    """The tickets `user` may open and act on in `role`; none for a role with no rule.

    A manager acts on no ticket: they read `listed_ticket_qs` and `reporting_ticket_qs`.
    """
    base = ticket_base_qs()

    if role == "admin":
        return base

    if role == "user":
        return base.filter(raised_by=user)

    if role == "technician":
        # Pairwise, never the cross product: two `__in` lookups would also match
        # Carpentry@Nairobi + Plumbing@Mombasa against pairs nobody assigned.
        return base.filter(
            Exists(
                TechnicianTrade.objects.filter(
                    user=user,
                    campus_id=OuterRef("requester_campus_id"),
                    trade_id=OuterRef("trade_id"),
                )
            )
        )

    if role in ("hos", "hod"):
        return base.filter(role_holds_campus(user, role, prefix="requester_campus_id"))

    return base.none()


def listed_ticket_qs(user, role):
    """The tickets a role's ticket table lists.

    The same as `scoped_ticket_qs`, except the manager, who sees every
    campus's rows and reads any one of them, but acts on none.
    """
    if role == "manager":
        return ticket_base_qs()
    return scoped_ticket_qs(user, role)


def reporting_ticket_qs(user, role):
    """The tickets a role's figures and ratings are computed over.

    The manager's cover every campus. A technician's cover the jobs assigned
    to them, not their whole trade: the report is about their own work. A
    cancelled job was never work, so no figure counts it.
    """
    from apps.tickets.models import CANCELLED

    if role == "technician":
        qs = ticket_base_qs().filter(assigned_to=user)
    else:
        qs = listed_ticket_qs(user, role)
    return qs.exclude(status=CANCELLED)
