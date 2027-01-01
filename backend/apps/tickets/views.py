"""
The ticket endpoints: the scoped list, one ticket, and every action on it.

A view never writes a Ticket — it calls `tickets.lifecycle`. Everything under
`/tickets/<pk>/` is fetched through `get_ticket_for_request_or_403()`: the pk is
client-supplied and scope is not.
"""

from rest_framework import generics, status
from rest_framework.filters import OrderingFilter, SearchFilter
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.generics import get_object_or_404

import re
from collections import Counter

from django.conf import settings
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.db.models import Case, F, Max, OrderBy, Value, When, Window
from django.db.models.functions import Concat
from django.utils import timezone

from apps.tickets import escalation
from apps.tickets.models import (
    ACTIVE_STATUSES,
    ESCALATED_LEVELS,
    PENDING_REASONS,
    REQUESTER_COMMENT_STATUSES,
    BulkAssignment,
    EscalationRun,
    JobCard,
    Ticket,
    TicketAttachment,
    TicketLog,
    TicketComment,
)
from apps.tickets.serializers import (
    BulkAssignSerializer,
    JobCardCreateSerializer,
    JobsSerializer,
    NoteSerializer,
    PrioritySerializer,
    raise_jobs,
    TicketReadSerializer,
    TicketDetailReadSerializer,
    TicketStatusUpdateSerializer,
    TicketCommentSerializer,
    TicketFeedbackSerializer,
    TicketFeedbackRowSerializer,
    TicketLogSerializer,
    TicketAttachmentSerializer,
)
from apps.tickets.attachments import store_uploads
from apps.tickets.lifecycle import (
    AlreadyRated,
    bulk_assign,
    cancel_ticket,
    claim_ticket,
    rate_ticket,
    set_priority,
    transition_status,
    TransitionError,
    undo_bulk_assign,
)
from apps.tickets.scope import (
    listed_ticket_qs,
    reporting_ticket_qs,
    scoped_ticket_qs,
    ticket_base_qs,
    waiting_for,
    with_handover_note,
)
from apps.tickets.sla import q_overdue
from apps.analytics import metrics, sections
from apps.common.pagination import AppendOnlyFeedPagination
from apps.common.params import is_an_id
from apps.common.roles import EVERY_CAMPUS_ROLES, IsAdminGroup, TICKET_SUPERVISOR_ROLES, resolve_role
from apps.org.models import problem_label
from apps.notifications import mailing
from apps.notifications.notify import emit_ticket_created, emit_comment_added
from apps.accounts.identity import display_name


def get_ticket_for_request_or_403(
    request, pk, *, allow_requester=True, supervisor_only=False, qs=None, lock=False, read=False
):
    """Fetch a ticket, or 403. The IDOR guard every action view goes through.

    Your own ticket, or one inside your role's scope; `supervisor_only` narrows
    that to the roles that may direct a ticket, and `read` widens it to what
    the role's table lists. `lock` holds the row until the caller's
    `transaction.atomic()` ends, so a second writer waits its turn.
    """
    qs = qs if qs is not None else Ticket.objects.all()
    if lock:
        # `of`: PostgreSQL refuses FOR UPDATE on the nullable side of a join.
        qs = qs.select_for_update(of=("self",))
    ticket = get_object_or_404(qs, pk=pk)

    if allow_requester and ticket.raised_by_id == request.user.pk:
        return ticket

    role = resolve_role(request)
    if supervisor_only and role not in TICKET_SUPERVISOR_ROLES:
        raise PermissionDenied("You do not have permission to perform this action.")
    visible = listed_ticket_qs if read else scoped_ticket_qs
    if not visible(request.user, role).filter(pk=ticket.pk).exists():
        raise PermissionDenied("You do not have access to this ticket.")
    return ticket


def views_as_requester(request, ticket):
    """Whether the caller sees this ticket only as the person who raised it.

    Staff who raised a ticket inside their own scope still work it as staff:
    the electrician who reports a fault in their own trade can claim it and
    keep its working log.
    """
    if ticket.raised_by_id != request.user.pk:
        return False
    role = resolve_role(request)
    if role in (None, "user", "manager"):
        return True
    return not scoped_ticket_qs(request.user, role).filter(pk=ticket.pk).exists()


class TicketStatusView(APIView):
    """POST /tickets/{pk}/status/ — move a ticket, if this caller is allowed to.

    The work moves (start, hold, resume, resolve) are the assigned technician's alone; a supervisor assigns,
    sets priority and escalates instead. The requester closes or reopens their own.
    """

    permission_classes = [IsAuthenticated]

    REQUESTER_TARGETS = ("closed", "open")

    def post(self, request, pk):
        """Apply the transition, or 403 if this caller may not make it."""
        with transaction.atomic():
            ticket = get_ticket_for_request_or_403(request, pk, lock=True)
            serializer = TicketStatusUpdateSerializer(data=request.data)
            serializer.is_valid(raise_exception=True)
            return self._apply(request, ticket, serializer.validated_data)

    def _apply(self, request, ticket, data):
        works_it = resolve_role(request) == "technician" and ticket.assigned_to_id == request.user.pk
        raised_it = ticket.raised_by_id == request.user.pk
        if not (works_it or (raised_it and data["status"] in self.REQUESTER_TARGETS)):
            raise PermissionDenied("You do not have permission to change this ticket's status.")
        try:
            transition_status(
                ticket, data["status"], request.user, reason=data["reason"], pending_reason=data["pending_reason"]
            )
        except TransitionError as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(status=status.HTTP_204_NO_CONTENT)


def _supervisor_fetch(request):
    """Fetch one ticket locked and in a supervisor's scope, or raise; for the bulk actions."""
    def fetch(pk):
        return get_ticket_for_request_or_403(
            request, pk, allow_requester=False, supervisor_only=True, lock=True,
            qs=Ticket.objects.select_related("assigned_to", "priority", "trade", "requester_campus", "job_card", "service_item__item"),
        )
    return fetch


class TicketBulkAssignView(APIView):
    """POST /tickets/bulk-assign/: several jobs, each to the technician it names, with a result per job.

    Supervisors only. A job someone else took since the table showed it is
    left alone unless `force`. The answer carries a token that undoes it all
    for `undo_seconds`, while the messages it sent are held back.
    """

    permission_classes = [IsAuthenticated]

    def post(self, request):
        if resolve_role(request) not in TICKET_SUPERVISOR_ROLES:
            raise PermissionDenied("Only a section head assigns jobs.")
        serializer = BulkAssignSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        return Response(bulk_assign(
            _supervisor_fetch(request), data["jobs"], request.user,
            priority=data.get("priority"), note=data["note"], force=data["force"],
        ))


class TicketBulkUndoView(APIView):
    """POST /tickets/bulk-assign/undo/: put back every job a bulk assign moved, while its window is open."""

    permission_classes = [IsAuthenticated]

    def post(self, request):
        token = request.data.get("token") if isinstance(request.data, dict) else None
        try:
            record = BulkAssignment.objects.get(token=token, actor=request.user)
        except (BulkAssignment.DoesNotExist, DjangoValidationError, ValueError):
            return Response({"detail": "Nothing to undo."}, status=status.HTTP_404_NOT_FOUND)
        try:
            undo_bulk_assign(record, _supervisor_fetch(request), request.user)
        except TransitionError as e:
            return Response({"detail": str(e)}, status=status.HTTP_409_CONFLICT)
        return Response(status=status.HTTP_204_NO_CONTENT)


class TicketClaimView(APIView):
    """POST /tickets/{pk}/claim/ — a technician takes an unassigned open ticket.

    Two technicians claiming at once is the case that matters: the row lock
    makes one win and the other get a 409.
    """

    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        """Claim it, or 409 if somebody else already has."""
        if resolve_role(request) != "technician":
            raise PermissionDenied("Only technicians may claim tickets.")

        try:
            with transaction.atomic():
                ticket = get_ticket_for_request_or_403(
                    request, pk, allow_requester=False, lock=True
                )
                claim_ticket(ticket, request.user)
        except TransitionError as e:
            return Response({"detail": str(e)}, status=status.HTTP_409_CONFLICT)
        return Response(status=status.HTTP_204_NO_CONTENT)


class TicketCancelView(APIView):
    """POST /tickets/{pk}/cancel/: the requester withdraws a job nobody has been assigned."""

    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        serializer = NoteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            with transaction.atomic():
                ticket = get_ticket_for_request_or_403(request, pk, lock=True)
                if ticket.raised_by_id != request.user.pk:
                    raise PermissionDenied("Only the person who raised it can cancel it.")
                cancel_ticket(ticket, request.user, serializer.validated_data["note"])
        except TransitionError as e:
            return Response({"detail": str(e)}, status=status.HTTP_409_CONFLICT)
        return Response(status=status.HTTP_204_NO_CONTENT)


class TicketEscalateView(APIView):
    """POST /tickets/{pk}/escalate/: raise a job to the next level now, with why.

    The assigned technician, or a supervisor in scope.
    """

    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        serializer = NoteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            with transaction.atomic():
                ticket = get_ticket_for_request_or_403(
                    request, pk, allow_requester=False, lock=True,
                    qs=Ticket.objects.select_related("requester_campus"),
                )
                role = resolve_role(request)
                if role not in TICKET_SUPERVISOR_ROLES and ticket.assigned_to_id != request.user.pk:
                    raise PermissionDenied("Only the assigned technician or a supervisor can escalate it.")
                escalation.escalate_now(ticket, request.user, serializer.validated_data["note"])
        except TransitionError as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(status=status.HTTP_204_NO_CONTENT)


class TicketPriorityView(APIView):
    """POST /tickets/{pk}/priority/: change a live job's priority on its own. Supervisors in scope only."""

    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        with transaction.atomic():
            ticket = get_ticket_for_request_or_403(
                request, pk, allow_requester=False, supervisor_only=True, lock=True,
                qs=Ticket.objects.select_related("priority"),
            )
            serializer = PrioritySerializer(data=request.data)
            serializer.is_valid(raise_exception=True)
            try:
                set_priority(ticket, serializer.validated_data["priority"], request.user)
            except TransitionError as e:
                return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(status=status.HTTP_204_NO_CONTENT)


class TicketCommentListCreateView(generics.ListCreateAPIView):
    """GET and POST /tickets/{pk}/comments/ — the staff working log on one ticket.

    Staff in scope read and post, including staff who raised the ticket. A
    requester who is not staff on it reads it only while the ticket is pending
    or resolved, and never posts.
    """

    permission_classes = [IsAuthenticated]
    serializer_class = TicketCommentSerializer
    pagination_class = AppendOnlyFeedPagination

    def get_queryset(self):
        """This ticket's comments, newest first, if this caller may read them."""
        ticket = get_ticket_for_request_or_403(self.request, self.kwargs["pk"], read=True)
        if (
            views_as_requester(self.request, ticket)
            and ticket.status not in REQUESTER_COMMENT_STATUSES
        ):
            raise PermissionDenied(
                "Comments are shown to the requester while the ticket is "
                "pending or resolved."
            )
        return TicketComment.objects.filter(ticket=ticket).order_by("-created_at")

    @transaction.atomic
    def perform_create(self, serializer):
        """Post a comment, if this caller may, on a job someone has and nobody has closed."""
        ticket = get_ticket_for_request_or_403(self.request, self.kwargs["pk"], lock=True)
        if views_as_requester(self.request, ticket):
            raise PermissionDenied("The requester cannot post comments.")
        if ticket.status == "closed":
            raise ValidationError({"detail": "Comments are disabled on a closed ticket."})
        if ticket.assigned_to_id is None:
            raise ValidationError({"detail": "Comments open once a technician is assigned."})
        if resolve_role(self.request) == "technician" and ticket.assigned_to_id != self.request.user.pk:
            raise PermissionDenied("Only the assigned technician may comment on this ticket.")
        emit_comment_added(ticket, serializer.save(ticket=ticket, author=self.request.user))


class TicketFeedbackView(APIView):
    """POST /tickets/{pk}/feedback/ — the requester rates the finished job."""

    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        """Rate and close. Requester only, once per resolution."""
        with transaction.atomic():
            ticket = get_ticket_for_request_or_403(request, pk, lock=True)
            if ticket.raised_by_id != request.user.pk:
                raise PermissionDenied("Only the requester can submit feedback.")

            serializer = TicketFeedbackSerializer(data=request.data)
            serializer.is_valid(raise_exception=True)
            try:
                rate_ticket(
                    ticket,
                    request.user,
                    serializer.validated_data["rating"],
                    serializer.validated_data["comment"],
                )
            except AlreadyRated as e:
                return Response({"detail": str(e)}, status=status.HTTP_409_CONFLICT)
            except TransitionError as e:
                return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(status=status.HTTP_204_NO_CONTENT)


class TicketLogListView(generics.ListAPIView):
    """GET /tickets/{pk}/logs/ — the ticket's timeline, newest first. The requester's copy leaves out the HOS's handover note."""

    permission_classes = [IsAuthenticated]
    serializer_class = TicketLogSerializer
    pagination_class = AppendOnlyFeedPagination

    def get_queryset(self):
        ticket = get_ticket_for_request_or_403(self.request, self.kwargs["pk"], read=True)
        qs = (
            TicketLog.objects.filter(ticket=ticket)
            .select_related("actor", "level_user")
            .order_by("-created_at")
        )
        self.as_requester = views_as_requester(self.request, ticket)
        return qs

    def get_serializer_context(self):
        # The HOS's handover note is written for the technician alone.
        return {
            **super().get_serializer_context(),
            "hide_handover": getattr(self, "as_requester", False),
        }


def _name_of(person):
    """A person's full name to sort by; null when there is nobody."""
    return Case(
        When(**{f"{person}__isnull": False}, then=Concat(f"{person}__first_name", Value(" "), f"{person}__last_name"))
    )


class TicketSearch(SearchFilter):
    """`?search=`, which also takes a number as the tables show it, without its campus: JC-00042/1."""

    SHOWN = re.compile(r"^(?:JC|TKT)(-\d.*)$", re.IGNORECASE)

    def get_search_terms(self, request):
        return [self.SHOWN.sub(r"\1", term) for term in super().get_search_terms(request)]


class TicketOrdering(OrderingFilter):
    """`?ordering=`, tied rows keeping one order across pages: card by card, its jobs as numbered."""

    # A number sorts by its card, so /10 follows /9, and activity by the card's latest.
    SORTS = {
        "ticket_no": F("job_card__card_no"),
        "updated_at": Window(Max("updated_at"), partition_by="job_card"),
        "issue": problem_label(),
        "campus": F("requester_campus__name"),
        "priority": F("priority__rank"),
        "raised_by": _name_of("raised_by"),
        "assigned_to": _name_of("assigned_to"),
    }

    def get_ordering(self, request, queryset, view):
        asked = super().get_ordering(request, queryset, view)
        by = [OrderBy(self.SORTS.get(f.lstrip("-"), F(f.lstrip("-"))), descending=f.startswith("-"), nulls_last=True) for f in asked]
        return [*by, "-job_card_id" if asked[0].startswith("-") else "job_card_id", "id"]


class TicketListView(generics.ListAPIView):
    """GET /tickets/ — the role-scoped list.

    `?mine=1` asks a different question from role scope, and is open to
    everyone: someone with no role at all still gets their own tickets.
    `?search=` and `?ordering=` work over every page of the scoped list.
    """

    permission_classes = [IsAuthenticated]
    filter_backends = [TicketSearch, TicketOrdering]
    # `issue` is the label the Title column shows ("Loose · Door handle"), annotated in get_queryset.
    search_fields = ["ticket_no", "issue", "description", "facility__name", "location_detail",
                     "raised_by__first_name", "raised_by__last_name", "assigned_to__first_name", "assigned_to__last_name"]
    ordering_fields = ["ticket_no", "issue", "trade__name", "facility__name", "raised_by", "priority", "assigned_to",
                       "status", "created_at", "resolution_due_at", "job_card", "campus"]
    ordering = ["-updated_at"]
    serializer_class = TicketReadSerializer
    ID_FILTERS = {
        "campus": "requester_campus_id",
        "trade": "trade_id",
        "facility": "facility_id",
        "assigned_to": "assigned_to_id",
    }

    def get_queryset(self):
        """Scope first, then the filters, which only ever narrow it."""
        params = self.request.query_params
        qs = self._narrow(self._scoped(), params)
        # Only a search reads the issue's label, and it joins two more tables.
        return qs.annotate(issue=problem_label()) if params.get("search") else qs

    def _scoped(self):
        user, role = self.request.user, resolve_role(self.request)
        if self.request.query_params.get("mine") == "1":
            # The literal "user", never the caller's role: ?mine=1 can only narrow.
            return scoped_ticket_qs(user, "user")
        qs = listed_ticket_qs(user, role)
        # The handover is written for the technician; a requester's list leaves it out.
        return qs if role in (None, "user") else with_handover_note(qs)

    def _narrow(self, qs, params):
        # "active" is every live status at once: what a worklist shows by default.
        if params.get("status") == "active":
            qs = qs.filter(status__in=ACTIVE_STATUSES)
        elif params.get("status"):
            # One status, or several with commas between.
            qs = qs.filter(status__in=params["status"].split(","))
        for param, field in self.ID_FILTERS.items():
            value = params.get(param)
            if value:
                # An id that is not a number matches nothing.
                qs = qs.filter(**{field: int(value)}) if is_an_id(value) else qs.none()
        # Active only: `current_level` survives resolution, so a closed job keeps it.
        if params.get("escalated") == "1":
            qs = qs.filter(current_level__in=ESCALATED_LEVELS, status__in=ACTIVE_STATUSES)
        if params.get("overdue") == "1":
            qs = qs.filter(q_overdue())
        if params.get("waiting") == "1":
            qs = waiting_for(qs, resolve_role(self.request))
        return qs


def _announce_jobs(card, tickets):
    """Tell the requester and the HOS of each new job, and answer with the card and each new job's number."""
    with mailing.together():
        for ticket in tickets:
            emit_ticket_created(ticket)
    return Response(
        {
            "card_no": card.card_no,
            "jobs": [{"id": t.id, "ticket_no": t.ticket_no} for t in tickets],
        },
        status=status.HTTP_201_CREATED,
    )


class JobCardCreateView(APIView):
    """POST /job-cards/: raise several jobs on one sheet.

    Anyone may. Each job is a ticket that routes and notifies on its own; the
    card only groups them.
    """

    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = JobCardCreateSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        card = serializer.save()
        return _announce_jobs(card, card.raised_tickets)


class JobCardJobsView(APIView):
    """POST /job-cards/{card_no}/jobs/: more jobs on a card its requester already sent.

    They are numbered on after the card's last job and carry its contact number.
    """

    permission_classes = [IsAuthenticated]

    def post(self, request, card_no):
        serializer = JobsSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            card = get_object_or_404(JobCard.objects.select_for_update(), card_no=card_no)
            if card.raised_by_id != request.user.pk:
                raise PermissionDenied("Only the person who sent the card can add to it.")
            if card.requester_campus_id != request.user.campus_id:
                raise ValidationError(
                    {"detail": "The card is from another campus. Send a new card."}
                )
            tickets = raise_jobs(card, request.user, serializer.validated_data["jobs"])
        return _announce_jobs(card, tickets)


class TicketFilterOptionsView(APIView):
    """GET /tickets/filter-options/: the trades the caller's tickets are in, and the hold reasons.

    The trades come from the caller's own listed tickets, so a filter never
    offers one that comes back empty.
    """

    permission_classes = [IsAuthenticated]

    def get(self, request):
        trades = (
            listed_ticket_qs(request.user, resolve_role(request))
            .values("trade_id", "trade__name")
            .order_by("trade__name")
            .distinct()
        )
        return Response(
            {
                "trades": [{"id": r["trade_id"], "name": r["trade__name"]} for r in trades],
                "pending_reasons": [
                    {"value": code, "label": label} for code, label in PENDING_REASONS
                ],
            }
        )


class TicketDetailView(generics.RetrieveAPIView):
    """GET /tickets/{pk}/ — one ticket, if the caller may see it.

    Out of scope is a 403, not a 404: the ticket exists, you may not read it.
    """

    permission_classes = [IsAuthenticated]
    serializer_class = TicketDetailReadSerializer

    def get_object(self):
        """Through the IDOR guard, like every other single-ticket read."""
        return get_ticket_for_request_or_403(
            self.request,
            self.kwargs["pk"],
            qs=with_handover_note(ticket_base_qs()),
            read=True,
        )

    def retrieve(self, request, *args, **kwargs):
        """The ticket, plus whether this caller sees it only as its requester, who reads no handover."""
        ticket = self.get_object()
        data = self.get_serializer(ticket).data
        data["viewer_is_requester"] = views_as_requester(request, ticket)
        if data["viewer_is_requester"]:
            data["handover_note"] = ""
        return Response(data)


class TicketAttachmentView(APIView):
    """GET and POST /tickets/{pk}/attachments/ — the files on one ticket.

    Reachable means readable; acting on the ticket means you may add one.
    """

    permission_classes = [IsAuthenticated]

    def get(self, request, pk):
        """List this ticket's attachments."""
        ticket = get_ticket_for_request_or_403(request, pk, read=True)
        serializer = TicketAttachmentSerializer(
            ticket.attachments.all(), many=True, context={"request": request}
        )
        return Response(serializer.data)

    def post(self, request, pk):
        """Add files to the ticket, all or none. `stage` says they were taken before the work or after."""
        files = request.FILES.getlist("files")
        if not files:
            return Response({"detail": "No files provided. Send them as 'files'."}, status=status.HTTP_400_BAD_REQUEST)
        stage = request.data.get("stage") or None
        if stage not in (None, *dict(TicketAttachment.STAGES)):
            return Response({"stage": "Must be before or after."}, status=status.HTTP_400_BAD_REQUEST)

        try:
            with transaction.atomic():
                ticket = get_ticket_for_request_or_403(request, pk, lock=True)
                created = store_uploads(ticket, files, stage)
        except DjangoValidationError as exc:
            return Response({"detail": exc.message}, status=status.HTTP_400_BAD_REQUEST)
        serializer = TicketAttachmentSerializer(created, many=True, context={"request": request})
        return Response(serializer.data, status=status.HTTP_201_CREATED)


FEEDBACK_ROLES = ("admin", "manager", "hod", "hos", "technician")


def feedback_scope(request, roles=FEEDBACK_ROLES):
    """The caller's role, the tickets their ratings cover, and the requested period.

    The period is the Reports page's, measured on when the rating was given.
    """
    role = resolve_role(request)
    if role not in roles:
        raise PermissionDenied("These ratings are not available to your role.")
    return role, reporting_ticket_qs(request.user, role), metrics.resolve_window(request.query_params)


def _stars(param):
    """`?rating=1,2` as a set of stars, or None without one; anything but stars is a 400."""
    if param is None:
        return None
    asked = param.split(",")
    if not asked or any(s not in {str(n) for n in metrics.STARS} for s in asked):
        raise ValidationError({"rating": "Stars from 1 to 5, separated by commas."})
    return {int(s) for s in asked}


class TicketFeedbackListView(generics.ListAPIView):
    """GET /tickets/feedback/: the period's ratings, newest first, 20 a page.

    `?rating=1,2` narrows to those stars, and `?commented=1` to those with a comment.
    """

    permission_classes = [IsAuthenticated]
    serializer_class = TicketFeedbackRowSerializer

    def get_queryset(self):
        _, qs, window = feedback_scope(self.request)
        qs = metrics.rated_in(qs, window)
        stars = _stars(self.request.query_params.get("rating"))
        if stars:
            qs = qs.filter(rating__in=stars)
        if self.request.query_params.get("commented") == "1":
            qs = qs.exclude(rating_comment="")
        return qs.order_by("-rated_at", "-id")


class TicketFeedbackSummaryView(APIView):
    """GET /tickets/feedback/summary/: the period's figures, over every rating in it, whatever `?rating=` says.

    A technician also gets each of their trades' average, to set their own against. Anyone else gets
    the share of resolved jobs rated, the jobs waiting for a rating now, and a row per technician.
    """

    permission_classes = [IsAuthenticated]

    def get(self, request):
        role, qs, window = feedback_scope(request)
        rated = metrics.rated_in(qs, window)
        data = metrics.ratings(rated)
        if role == "technician":
            section = metrics.rated_in(listed_ticket_qs(request.user, role), window)
            data["trades"] = metrics.trade_averages(section)
        else:
            waiting = metrics.waiting_for_rating(qs)
            rows = metrics.technician_ratings(rated)
            labels = sections.technician_labels([r["id"] for r in rows])
            data["rated_pct"] = metrics.rated_share(qs, window)
            data["waiting"] = {"count": waiting["count"], "oldest_days": waiting["oldest_days"]}
            data["technicians"] = [{**r, "trade": labels.get(r["id"], ("", ""))[0]} for r in rows]
        return Response(data)


class TicketFeedbackSectionsView(APIView):
    """GET /tickets/feedback/sections/: each trade's average at each campus, for the admin and manager."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        _, qs, window = feedback_scope(request, roles=EVERY_CAMPUS_ROLES)
        return Response(sections.build(qs, window))


# ─── The escalation check ───────────────────────────────────────────────────

RECENT_RUNS = 10


def _run_row(run):
    """One escalation run as the SLA Rules page lists it."""
    took = (run.finished_at - run.started_at).total_seconds() if run.finished_at else None
    return {
        "outcome": escalation.run_outcome(run, timezone.now()),
        "id": run.pk,
        "started_at": run.started_at,
        "finished_at": run.finished_at,
        "started_by": display_name(run.started_by) if run.started_by else None,
        "scheduled": run.scheduled,
        "to_hos": run.to_hos,
        "to_hod": run.to_hod,
        "seconds": round(took, 1) if took is not None else None,
        "error": run.error,
    }


def _move_row(ticket, before, after):
    return {
        "id": ticket.pk,
        "ticket_no": ticket.ticket_no,
        "campus": ticket.requester_campus.name,
        "from_level": before,
        "to_level": after,
    }


class EscalationStatusView(APIView):
    """GET /escalations/: whether the scheduled check is alive, what it would move now, recent runs."""

    permission_classes = [IsAdminGroup]

    def get(self, request):
        state, last = escalation.schedule_state()
        due = Counter(after for _, _, after in escalation.preview())
        return Response({
            "state": state,
            "interval_minutes": settings.ESCALATION_INTERVAL_MINUTES,
            "stale_after_minutes": int(escalation.overdue_after().total_seconds() // 60),
            "last_run": _run_row(last) if last else None,
            "due": {"hos": due["hos"], "hod": due["hod"]},
            "runs": [_run_row(r) for r in EscalationRun.objects.select_related("started_by")[:RECENT_RUNS]],
        })


class EscalationPreviewView(APIView):
    """GET /escalations/preview/: every ticket the check would move now. Writes nothing."""

    permission_classes = [IsAdminGroup]

    def get(self, request):
        moves = escalation.preview()
        return Response({"count": len(moves), "tickets": [_move_row(*m) for m in moves]})


class EscalationRunView(APIView):
    """POST /escalations/run/: run the check now, as the schedule would, and record it."""

    permission_classes = [IsAdminGroup]

    def post(self, request):
        return Response(_run_row(escalation.record_run(started_by=request.user)), status=status.HTTP_201_CREATED)
