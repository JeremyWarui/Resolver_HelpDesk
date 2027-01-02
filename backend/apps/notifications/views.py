"""The notification feed, polled and never pushed, marking rows read, and system feedback:
anyone signed in sends it, the admin reads it and answers or closes it."""

from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import generics, status as http
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.common.roles import IsAdminGroup, resolve_role
from apps.notifications.models import Notification, SystemFeedback
from apps.notifications.notify import emit_feedback_replied
from apps.notifications.serializers import SystemFeedbackAnswerSerializer, SystemFeedbackSerializer
from apps.tickets.models import Ticket

EVENT_TYPES = {code for code, _ in Notification.EVENT_TYPES}


def _whole_number(params, name, default=None):
    """The param as an int, the default when absent, or a 400.

    ASCII digits only: `str.isdigit()` also passes "²", which `int()` rejects.
    """
    value = params.get(name)
    if value in (None, ""):
        return default
    if not (value.isascii() and value.isdigit()):
        raise ValidationError({name: "Must be a whole number."})
    return int(value)


def _job_ids(n):
    """The tickets a message is about: each job it lists, or its one ticket."""
    return [j["id"] for j in n.jobs] or ([n.ticket_id] if n.ticket_id else [])


def _waiting_for_rating(user, page):
    """Of the tickets on these messages, the ones the reader raised that are resolved and unrated."""
    ids = {pk for n in page if n.event_type == "ticket_resolved" for pk in _job_ids(n)}
    if not ids:
        return set()
    return set(
        Ticket.objects.filter(pk__in=ids, raised_by=user, status="resolved", rated_at__isnull=True)
        .values_list("pk", flat=True)
    )


def _serialize_notification(n, to_rate):
    """One notification row, in the snake_case every other endpoint uses.

    A message about several jobs on one card lists them; `to_rate` counts
    those of a resolved message still waiting for the reader's rating.
    """
    return {
        "id": n.pk,
        "event_type": n.event_type,
        "title": n.title,
        "body": n.body,
        "ticket_id": n.ticket_id,
        "note": n.note,
        "read": n.read,
        "created_at": n.created_at.isoformat(),
        "to_status": n.to_status or None,
        "card_no": n.job_card.card_no if n.job_card else None,
        "jobs": [{k: j[k] for k in ("no", "item", "where", "note")} for j in n.jobs] if len(n.jobs) > 1 else [],
        "to_rate": sum(1 for pk in _job_ids(n) if pk in to_rate) if n.event_type == "ticket_resolved" else 0,
    }


def visible(user):
    """The reader's messages, less any an action that can still be undone is holding back."""
    return Notification.objects.filter(user=user).exclude(held_until__gt=timezone.now())


def _before(own, rows, pk):
    """The rows older than message `pk`, or all of them without one; none when it is not the reader's own."""
    if pk is None:
        return rows
    at = own.filter(pk=pk).values_list("created_at", flat=True).first()
    if at is None:
        return rows.none()
    return rows.filter(Q(created_at__lt=at) | Q(created_at=at, pk__lt=pk))


class NotificationListView(APIView):
    """GET /notifications/: the caller's own feed, newest first.

    `?limit=` (50 unless asked, at most 100), `?unread=1`, `?event_type=a,b`, and `?before=<id>` for the
    page after that row. `unread_count` ignores them all, so the badge never stops at a filter.
    """

    permission_classes = [IsAuthenticated]

    FEED_LIMIT = 50
    MAX_LIMIT = 100

    def get(self, request):
        params = request.query_params
        limit = _whole_number(params, "limit", default=self.FEED_LIMIT)
        if limit < 1:
            raise ValidationError({"limit": "Must be a whole number from 1."})
        limit = min(limit, self.MAX_LIMIT)

        own = visible(request.user)
        rows = _before(own, self._filtered(own, params), _whole_number(params, "before"))
        # One more than the page, to know whether there is another. The id breaks
        # ties, so paging never skips or repeats a row.
        found = list(rows.select_related("job_card").order_by("-created_at", "-pk")[: limit + 1])
        page = found[:limit]
        to_rate = _waiting_for_rating(request.user, page)
        return Response({
            "results": [_serialize_notification(n, to_rate) for n in page],
            "unread_count": own.filter(read=False).count(),
            "has_more": len(found) > limit,
        })

    def _filtered(self, rows, params):
        if params.get("unread") == "1":
            rows = rows.filter(read=False)
        if params.get("event_type"):
            types = set(params["event_type"].split(","))
            if unknown := types - EVENT_TYPES:
                raise ValidationError({"event_type": f"Unknown: {', '.join(sorted(unknown))}."})
            rows = rows.filter(event_type__in=types)
        return rows


class NotificationMarkReadView(APIView):
    permission_classes = [IsAuthenticated]

    def patch(self, request, pk):
        n = get_object_or_404(visible(request.user), pk=pk)
        n.read = True
        n.save(update_fields=["read"])
        return Response(status=204)


class NotificationMarkAllReadView(APIView):
    """POST /notifications/read-all/ — `{up_to: <id>}` marks only what the reader
    had on screen, so a message that arrived since is still unread. `{comments_on: <ticket id>}`
    marks only that ticket's comments, which the reader has open."""

    permission_classes = [IsAuthenticated]

    def post(self, request):
        unread = visible(request.user).filter(read=False)
        data = request.data if isinstance(request.data, dict) else {}
        for name, narrowed in (
            ("up_to", lambda pk: unread.filter(pk__lte=pk)),
            ("comments_on", lambda pk: unread.filter(event_type="comment_added", ticket_id=pk)),
        ):
            value = data.get(name)
            if value is None:
                continue
            if type(value) is not int:
                raise ValidationError({name: "Must be an id."})
            unread = narrowed(value)
        unread.update(read=True)
        return Response(status=204)


FEEDBACK_STATUSES = {key for key, _ in SystemFeedback.STATUSES}


class SystemFeedbackListCreateView(generics.ListCreateAPIView):
    """POST /system-feedback/ — anyone signed in, with an optional screenshot. GET — the admin only.

    `?status=new`, `answered` or `closed` narrows the list.
    """

    serializer_class = SystemFeedbackSerializer
    permission_classes = [IsAuthenticated]
    parser_classes = [JSONParser, MultiPartParser, FormParser]
    throttle_scope = "system_feedback"

    def get_throttles(self):
        # Sending is limited; the admin reading the list is not.
        if self.request.method == "POST":
            return [ScopedRateThrottle()]
        return []

    def get_queryset(self):
        if resolve_role(self.request) != "admin":
            raise PermissionDenied("Only the admin reads system feedback.")
        qs = SystemFeedback.objects.select_related("author__campus").order_by("-created_at")
        status = self.request.query_params.get("status")
        if status in FEEDBACK_STATUSES:
            qs = qs.filter(status=status)
        elif status:
            raise ValidationError({"status": "Must be new, answered or closed."})
        return qs

    def perform_create(self, serializer):
        serializer.save(
            author=self.request.user,
            author_role=resolve_role(self.request) or "user",
        )


class SystemFeedbackAnswerView(APIView):
    """PATCH /system-feedback/{id}/ — the admin replies, which tells the sender, or closes it without a reply."""

    permission_classes = [IsAdminGroup]

    def patch(self, request, pk):
        feedback = get_object_or_404(SystemFeedback.objects.select_related("author__campus"), pk=pk)
        answer = SystemFeedbackAnswerSerializer(data=request.data)
        answer.is_valid(raise_exception=True)
        reply = answer.validated_data.get("reply")
        if reply:
            feedback.reply, feedback.status = reply, "answered"
            feedback.replied_at = timezone.now()
            feedback.save(update_fields=["reply", "status", "replied_at"])
            emit_feedback_replied(feedback, request.user)
        else:
            feedback.status = "closed"
            feedback.save(update_fields=["status"])
        return Response(SystemFeedbackSerializer(feedback, context={"request": request}).data, status=http.HTTP_200_OK)
