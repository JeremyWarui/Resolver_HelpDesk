"""
The ticket endpoints: the scoped list, one ticket, and every action on it.

A view never writes a Ticket — it calls `tickets.lifecycle`. Everything under
`/tickets/<pk>/` is fetched through `get_ticket_for_request_or_403()`: the pk is
client-supplied and scope is not.
"""

from rest_framework import generics, serializers as drf_serializers, status
from rest_framework.filters import OrderingFilter, SearchFilter
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.exceptions import PermissionDenied
from rest_framework.generics import get_object_or_404

from collections import Counter

from django.conf import settings
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.files.base import ContentFile
from django.db import transaction
from django.utils import timezone

from apps.tickets import bulk, escalation
from apps.tickets.models import (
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
    raise_jobs,
    TicketReadSerializer,
    TicketDetailReadSerializer,
    TicketStatusUpdateSerializer,
    TicketAssignSerializer,
    TicketCommentSerializer,
    TicketFeedbackSerializer,
    TicketFeedbackRowSerializer,
    TicketLogSerializer,
    TicketAttachmentSerializer,
)
from apps.tickets.constants import (
    ACTIVE_STATUSES,
    ESCALATED_LEVELS,
    PENDING_REASONS,
    REQUESTER_COMMENT_STATUSES,
)
from apps.tickets.attachments import (
    process_upload,
    MAX_ATTACHMENTS_PER_TICKET,
    MIME_TO_EXT,
)
from apps.tickets.lifecycle import (
    AlreadyRated,
    assign_ticket,
    cancel_ticket,
    claim_ticket,
    rate_ticket,
    transition_status,
    TransitionError,
)
from apps.tickets.scope import (
    listed_ticket_qs,
    reporting_ticket_qs,
    scoped_ticket_qs,
    ticket_base_qs,
    with_handover_note,
)
from apps.tickets.sla import q_overdue
from apps.analytics import metrics, sections
from apps.analytics.overview import EVERY_CAMPUS_ROLES
from apps.common.pagination import AppendOnlyFeedPagination
from apps.common.roles import IsAdminGroup, TICKET_SUPERVISOR_ROLES, resolve_role
from apps.notifications.notify import emit_ticket_created, emit_comment_added
from apps.accounts.identity import display_name


def get_ticket_for_request_or_403(
    request, pk, *, allow_requester=True, supervisor_only=False, qs=None, lock=False
):
    """Fetch a ticket, or 403. The IDOR guard every action view goes through.

    Your own ticket, or one inside your role's scope; `supervisor_only` narrows
    that to the roles that may direct a ticket. Fails closed.

    `lock` holds the row until the caller's transaction ends, so a write starts
    from the row as it is now and a second writer waits its turn. It needs an
    open `transaction.atomic()`.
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
    if not scoped_ticket_qs(request.user, role).filter(pk=ticket.pk).exists():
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
    """POST /tickets/{pk}/status/ — move a ticket, if this caller is allowed to."""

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
        role = resolve_role(request)
        is_assigned_tech = (
            role == "technician" and ticket.assigned_to_id == request.user.pk
        )
        is_supervisor = role in TICKET_SUPERVISOR_ROLES
        is_requester = ticket.raised_by_id == request.user.pk
        if not (is_supervisor or is_assigned_tech):
            if not (
                is_requester
                and data["status"] in self.REQUESTER_TARGETS
            ):
                raise PermissionDenied(
                    "You do not have permission to change this ticket's status."
                )

        try:
            transition_status(
                ticket,
                data["status"],
                actor=request.user,
                reason=data.get("reason", ""),
                pending_reason=data.get("pending_reason", ""),
                pending_reason_note=data.get("pending_reason_note", ""),
            )
        except TransitionError as e:
            return Response({"detail": str(e)}, status=400)
        return Response(
            {"ticket_no": ticket.ticket_no, "status": ticket.status}, status=200
        )


class TicketAssignView(APIView):
    """POST /tickets/{pk}/assign/ — hand a ticket to a technician, and set its priority.

    Supervisors only: who holds a job and how urgent it is are the HOS's calls.
    """

    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        """Assign or reassign, optionally with the real priority."""
        with transaction.atomic():
            return self._assign(request, pk)

    def _assign(self, request, pk):
        ticket = get_ticket_for_request_or_403(
            request,
            pk,
            allow_requester=False,
            supervisor_only=True,
            qs=Ticket.objects.select_related("service_item", "assigned_to", "priority"),
            lock=True,
        )
        serializer = TicketAssignSerializer(
            data=request.data, context={"ticket": ticket}
        )
        serializer.is_valid(raise_exception=True)
        assignee = serializer.validated_data["assigned_to"]
        new_priority = serializer.validated_data.get("priority")
        note = serializer.validated_data.get("note", "")

        try:
            assign_ticket(
                ticket, assignee, request.user, priority=new_priority, note=note
            )
        except TransitionError as e:
            return Response({"detail": str(e)}, status=400)

        return Response(
            {
                "assigned_to": assignee.pk,
                "status": ticket.status,
                "priority": ticket.priority_id,
            },
            status=200,
        )


def _supervisor_fetch(request):
    """Fetch one ticket locked and in a supervisor's scope, or raise; for the bulk actions."""
    def fetch(pk):
        return get_ticket_for_request_or_403(
            request, pk, allow_requester=False, supervisor_only=True, lock=True,
            qs=Ticket.objects.select_related("assigned_to", "priority", "trade", "requester_campus", "job_card"),
        )
    return fetch


class TicketBulkAssignView(APIView):
    """POST /tickets/bulk-assign/: several jobs to one technician, with a result per job.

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
        return Response(bulk.bulk_assign(
            _supervisor_fetch(request), data["jobs"], data["assigned_to"], request.user,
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
            restored = bulk.undo(record, _supervisor_fetch(request), request.user)
        except TransitionError as e:
            return Response({"detail": str(e)}, status=status.HTTP_409_CONFLICT)
        return Response({"restored": restored})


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

        return Response(
            {
                "ticket_no": ticket.ticket_no,
                "status": ticket.status,
                "assigned_to": request.user.pk,
            },
            status=200,
        )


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
        return Response({"ticket_no": ticket.ticket_no, "status": ticket.status})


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
        return Response({"ticket_no": ticket.ticket_no, "current_level": ticket.current_level})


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
        ticket = get_ticket_for_request_or_403(self.request, self.kwargs["pk"])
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
        """Post a comment, if the ticket is open to comments and this caller may."""
        ticket = get_ticket_for_request_or_403(self.request, self.kwargs["pk"], lock=True)
        if views_as_requester(self.request, ticket):
            raise PermissionDenied("The requester cannot post comments.")

        if ticket.status == "closed":
            raise drf_serializers.ValidationError(
                {"detail": "Comments are disabled on a closed ticket."}
            )
        if ticket.assigned_to_id is None:
            raise drf_serializers.ValidationError(
                {"detail": "Comments open once a technician is assigned."}
            )
        if (
            resolve_role(self.request) == "technician"
            and ticket.assigned_to_id != self.request.user.pk
        ):
            raise PermissionDenied(
                "Only the assigned technician may comment on this ticket."
            )

        serializer.save(ticket=ticket, author=self.request.user)
        TicketLog.objects.create(
            ticket=ticket,
            actor=self.request.user,
            event_type="comment_added",
            to_value=str(serializer.instance.pk),
        )
        emit_comment_added(ticket, serializer.instance)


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
                return Response({"detail": str(e)}, status=409)
            except TransitionError as e:
                return Response({"detail": str(e)}, status=400)

        return Response(
            {
                "rating": ticket.rating,
                "comment": ticket.rating_comment,
                "created_at": ticket.rated_at,
                "status": ticket.status,
            },
            status=201,
        )


class TicketLogListView(generics.ListAPIView):
    """GET /tickets/{pk}/logs/ — the ticket's timeline, newest first.

    The requester's copy leaves out comment events: the comments themselves
    are shown to them only at some statuses.
    """

    permission_classes = [IsAuthenticated]
    serializer_class = TicketLogSerializer
    pagination_class = AppendOnlyFeedPagination

    def get_queryset(self):
        """Every log row for this ticket, minus the staff-only events for its raiser."""
        ticket = get_ticket_for_request_or_403(self.request, self.kwargs["pk"])
        qs = (
            TicketLog.objects.filter(ticket=ticket)
            .select_related("actor", "level_user")
            .order_by("-created_at")
        )
        self.as_requester = views_as_requester(self.request, ticket)
        if self.as_requester:
            qs = qs.exclude(event_type="comment_added")
        return qs

    def get_serializer_context(self):
        # The HOS's handover note is written for the technician alone.
        return {
            **super().get_serializer_context(),
            "hide_handover": getattr(self, "as_requester", False),
        }


class TicketOrdering(OrderingFilter):
    """`?ordering=`, with the id last so tied rows keep one order across pages."""

    def get_ordering(self, request, queryset, view):
        return [*super().get_ordering(request, queryset, view), "-id"]


class TicketListView(generics.ListAPIView):
    """GET /tickets/ — the role-scoped list. Tickets are raised on a job card.

    `?mine=1` asks a different question from role scope, and is open to
    everyone: someone with no role at all still gets their own tickets.
    `?search=` and `?ordering=` work over every page of the scoped list.
    """

    permission_classes = [IsAuthenticated]
    filter_backends = [SearchFilter, TicketOrdering]
    search_fields = ["ticket_no", "service_item__name", "description"]
    ordering_fields = ["ticket_no", "trade__name", "status", "created_at", "updated_at"]
    ordering = ["-updated_at"]
    serializer_class = TicketReadSerializer

    def get_queryset(self):
        """Scope first, then the filters. In that order, and never the reverse."""
        user = self.request.user
        params = self.request.query_params

        role = resolve_role(self.request)
        if params.get("mine") == "1":
            # The literal "user", never the caller's role: ?mine=1 can only narrow.
            qs = scoped_ticket_qs(user, "user")
        else:
            qs = listed_ticket_qs(user, role)
            # The handover is written for the technician; a requester's list leaves it out.
            if role not in (None, "user"):
                qs = with_handover_note(qs)

        # "active" is every live status at once: what a worklist shows by default.
        if params.get("status") == "active":
            qs = qs.filter(status__in=ACTIVE_STATUSES)
        elif params.get("status"):
            qs = qs.filter(status=params["status"])
        if params.get("campus"):
            qs = qs.filter(requester_campus_id=params["campus"])
        if params.get("trade"):
            qs = qs.filter(trade_id=params["trade"])
        if params.get("assigned_to"):
            qs = qs.filter(assigned_to_id=params["assigned_to"])
        # Active only: `current_level` survives resolution, so a closed job keeps it.
        if params.get("escalated") == "1":
            qs = qs.filter(
                current_level__in=ESCALATED_LEVELS, status__in=ACTIVE_STATUSES
            )
        # The same Q analytics counts as `breached`, so the pill and the card agree.
        if params.get("overdue") == "1":
            qs = qs.filter(q_overdue())

        return qs


def _announce_jobs(card, tickets):
    """Tell the supervisors of each new job, and answer with the card and its new jobs' numbers."""
    for ticket in tickets:
        emit_ticket_created(ticket)
    return Response(
        {
            "id": card.id,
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
                raise drf_serializers.ValidationError(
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
            qs=ticket_base_qs(),
        )

    def retrieve(self, request, *args, **kwargs):
        """The ticket, plus whether this caller sees it only as its requester."""
        ticket = self.get_object()
        data = self.get_serializer(ticket).data
        data["viewer_is_requester"] = views_as_requester(request, ticket)
        return Response(data)


class TicketAttachmentView(APIView):
    """GET and POST /tickets/{pk}/attachments/ — the files on one ticket.

    Reachable means readable; acting on the ticket means you may add one.
    """

    permission_classes = [IsAuthenticated]

    def get(self, request, pk):
        """List this ticket's attachments."""
        ticket = get_ticket_for_request_or_403(request, pk)
        qs = ticket.attachments.select_related("uploaded_by")
        serializer = TicketAttachmentSerializer(
            qs, many=True, context={"request": request}
        )
        return Response(serializer.data)

    def post(self, request, pk):
        """Upload files into the ticket's free slots, compressing each first.

        `stage` tags every file in the upload as taken before the work or after.

        All or nothing: every file is checked before any is stored, and the
        count is read under the row lock, so two uploads cannot both take the
        last slot.
        """
        files = request.FILES.getlist("files")
        if not files:
            return Response(
                {"detail": "No files provided. Send them as 'files'."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        stage = request.data.get("stage") or None
        if stage not in (None, *dict(TicketAttachment.STAGES)):
            return Response({"stage": "Must be before or after."}, status=status.HTTP_400_BAD_REQUEST)

        with transaction.atomic():
            ticket = get_ticket_for_request_or_403(request, pk, lock=True)
            slots_left = MAX_ATTACHMENTS_PER_TICKET - ticket.attachments.count()
            if slots_left <= 0:
                return Response(
                    {"detail": f"Maximum {MAX_ATTACHMENTS_PER_TICKET} attachments per ticket."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if len(files) > slots_left:
                return Response(
                    {"detail": f"Only {slots_left} attachment slot(s) remaining."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            processed = []
            for f in files:
                try:
                    processed.append((f, *process_upload(f, f.content_type or "application/octet-stream")))
                except DjangoValidationError as exc:
                    return Response(
                        {"detail": str(exc.message)},
                        status=status.HTTP_400_BAD_REQUEST,
                    )

            created = []
            try:
                for f, data, mime in processed:
                    attachment = TicketAttachment(
                        ticket=ticket,
                        original_name=f.name,
                        mime_type=mime,
                        stored_size=len(data),
                        stage=stage,
                        uploaded_by=request.user,
                    )
                    # The stored path is random; only this name's extension is kept.
                    attachment.file.save(f"upload{MIME_TO_EXT[mime]}", ContentFile(data), save=False)
                    created.append(attachment)
                    attachment.save()
            except Exception:
                # The rows roll back with the transaction; the files on disk do not.
                for attachment in created:
                    attachment.file.delete(save=False)
                raise

        serializer = TicketAttachmentSerializer(
            created, many=True, context={"request": request}
        )
        return Response(serializer.data, status=status.HTTP_201_CREATED)


FEEDBACK_ROLES = ("admin", "manager", "hod", "hos", "technician")


def feedback_scope(request, roles=FEEDBACK_ROLES):
    """The caller's role, the tickets their ratings cover, and the requested period.

    A technician reads the ratings on jobs assigned to them; a supervisor
    their campus; the manager and admin every campus. A requester has none.
    The period is the Reports page's (`days`, `date_from` and `date_to`, or
    `fy` and `quarter`), measured on when the rating was given. A client
    paging through a list sends a fixed `date_from` and `date_to`, so the
    window cannot move between pages.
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
        raise drf_serializers.ValidationError({"rating": "Stars from 1 to 5, separated by commas."})
    return {int(s) for s in asked}


class TicketFeedbackListView(generics.ListAPIView):
    """GET /tickets/feedback/: the period's ratings, newest first, 20 a page.

    `?rating=1,2` narrows to those stars.
    """

    permission_classes = [IsAuthenticated]
    serializer_class = TicketFeedbackRowSerializer

    def get_queryset(self):
        _, qs, window = feedback_scope(self.request)
        qs = metrics.rated_in(qs, window)
        stars = _stars(self.request.query_params.get("rating"))
        if stars:
            qs = qs.filter(rating__in=stars)
        return qs.order_by("-rated_at", "-id")


class TicketFeedbackSummaryView(APIView):
    """GET /tickets/feedback/summary/: the period's figures, over every rating in it.

    With them, the share of the period's resolved jobs rated, the jobs waiting
    for a rating now, and for anyone but a technician a row per technician.
    `?rating` is ignored: the figures are always the whole period's.
    """

    permission_classes = [IsAuthenticated]

    def get(self, request):
        role, qs, window = feedback_scope(request)
        rated = metrics.rated_in(qs, window)
        waiting = metrics.waiting_for_rating(qs)
        data = {
            **metrics.ratings(rated),
            "rated_pct": metrics.rated_share(qs, window),
            "waiting": {"count": waiting["count"], "oldest_days": waiting["oldest_days"]},
        }
        if role != "technician":
            rows = metrics.technician_ratings(rated)
            labels = sections.technician_labels([r["id"] for r in rows])
            data["technicians"] = [{**r, "trade": labels.get(r["id"], ("", ""))[0]} for r in rows]
        return Response(data)


class TicketFeedbackSectionsView(APIView):
    """GET /tickets/feedback/sections/: average stars by section and campus, for the admin and manager."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        _, qs, window = feedback_scope(request, roles=EVERY_CAMPUS_ROLES)
        return Response(sections.build(qs, window))


# ─── The escalation check ───────────────────────────────────────────────────

RECENT_RUNS = 10


def _outcome(run):
    """failed (an error, finished or not), finished, running, or did_not_finish: stopped with
    no error, as a killed task does."""
    if run.error:
        return "failed"
    if run.finished_at:
        return "finished"
    return "running" if escalation.in_progress(run, timezone.now()) else "did_not_finish"


def _run_row(run):
    """One escalation run as the SLA Rules page lists it."""
    took = (run.finished_at - run.started_at).total_seconds() if run.finished_at else None
    return {
        "outcome": _outcome(run),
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
