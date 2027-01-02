"""The Ticket querysets every read starts from, narrowed by role.

Scope derives server-side from the JWT role claim, never from client
params, and fails closed: a role with no rule sees nothing.
"""

from django.db.models import Count, Exists, F, IntegerField, OuterRef, Q, Subquery, TextField, Value
from django.db.models.functions import Coalesce

from apps.accounts.models import TechnicianTrade
from apps.accounts.scope import role_holds_campus


def ticket_base_qs():
    """The one Ticket queryset every read starts from, most recently updated first.

    Carries the relations `TicketReadSerializer` touches. A second copy
    elsewhere costs a query per row. The small lookup tables are prefetched:
    joined as well, PostgreSQL takes far longer to plan the query than to run it.
    """
    from apps.tickets.models import Ticket

    return (
        Ticket.objects.select_related("assigned_to", "raised_by", "job_card", "facility")
        .prefetch_related("trade", "priority", "requester_campus", "service_item__item")
        .order_by("-updated_at")
    )


def with_handover_note(qs):
    """Annotate each ticket with what its holder was told when it was handed to them.

    A reopen restarts the clock, so a reopened ticket carries no old handover. An assignment that was
    undone hands nothing over, and neither does assigning it again to its holder with nothing to say.
    """
    from apps.tickets.models import TicketLog

    moves = TicketLog.objects.filter(event_type__in=("assigned", "reassigned", "unassigned"))
    following = moves.filter(ticket=OuterRef("ticket"), id__gt=OuterRef("id")).order_by("id")
    last = (
        moves.filter(ticket=OuterRef("pk"), created_at__gte=OuterRef("clock_started_at"))
        .exclude(event_type="unassigned")
        .exclude(reason="", from_value=F("to_value"))
        # An undo takes back the assignment just before it.
        .annotate(followed_by=Coalesce(Subquery(following.values("event_type")[:1]), Value("")))
        .exclude(followed_by="unassigned")
        .order_by("-created_at", "-id")
    )
    return qs.annotate(
        handover_note=Coalesce(Subquery(last.values("reason")[:1]), Value(""), output_field=TextField())
    )


def with_new_comments(qs, user, as_requester=False):
    """Annotate each ticket with how many comments on it `user` has been told of and not read.

    A requester has none while the ticket is at a status where they cannot read its comments.
    """
    from apps.notifications.models import Notification
    from apps.tickets.models import REQUESTER_COMMENT_STATUSES

    unread = (
        Notification.objects.filter(ticket=OuterRef("pk"), user=user, event_type="comment_added", read=False)
        .order_by().values("ticket").annotate(n=Count("pk")).values("n")
    )
    if as_requester:
        unread = unread.filter(ticket__status__in=REQUESTER_COMMENT_STATUSES)
    return qs.annotate(new_comments=Coalesce(Subquery(unread), Value(0), output_field=IntegerField()))


def waiting_for(qs, role):
    """Narrow to the live jobs waiting for a supervisor: the HOS's are those nobody has and those escalated
    to the HOS, the HOD's those escalated to the HOD. No other role has any.
    """
    from apps.tickets.models import ACTIVE_STATUSES

    if role == "hos":
        return qs.filter(Q(status="open") | Q(status__in=ACTIVE_STATUSES, current_level="hos"))
    if role == "hod":
        return qs.filter(status__in=ACTIVE_STATUSES, current_level="hod")
    return qs.none()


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
