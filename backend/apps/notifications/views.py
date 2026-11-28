"""The notification feed, and marking rows read. Polled, never pushed."""

from django.db.models import Q
from django.shortcuts import get_object_or_404
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from django.utils import timezone

from apps.accounts.identity import display_name
from apps.notifications.models import Notification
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
        # Who acted and what they wrote; null and "" for a message with no sender's words.
        "actor_name": display_name(n.actor) or None,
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


class NotificationListView(APIView):
    """GET /notifications/ — the caller's own feed, newest first.

    `?limit=` sets the page size (50 unless asked, at most 100), `?unread=1`
    keeps unread rows, `?event_type=a,b` keeps those types, and `?before=<id>`
    returns the page after that row. `unread_count` covers the whole feed,
    whatever the filters, so the badge does not stop at the page.
    """

    permission_classes = [IsAuthenticated]

    FEED_LIMIT = 50
    MAX_LIMIT = 100

    def get(self, request):
        own = visible(request.user)
        params = request.query_params

        limit = _whole_number(params, "limit", default=self.FEED_LIMIT)
        if limit < 1:
            raise ValidationError({"limit": "Must be a whole number from 1."})
        limit = min(limit, self.MAX_LIMIT)

        rows = own
        if params.get("unread") == "1":
            rows = rows.filter(read=False)
        if params.get("event_type"):
            types = set(params["event_type"].split(","))
            unknown = types - EVENT_TYPES
            if unknown:
                raise ValidationError({"event_type": f"Unknown: {', '.join(sorted(unknown))}."})
            rows = rows.filter(event_type__in=types)
        before = _whole_number(params, "before")
        if before is not None:
            # The page after that row in time order. Its own feed only, so an id
            # from someone else's feed pages nothing rather than leaking a time.
            anchor = own.filter(pk=before).values_list("created_at", flat=True).first()
            if anchor is None:
                rows = rows.none()
            else:
                rows = rows.filter(
                    Q(created_at__lt=anchor) | Q(created_at=anchor, pk__lt=before)
                )

        # Newest first by when it happened; the id breaks ties so paging never
        # skips or repeats a row.
        page = list(rows.select_related("actor", "job_card").order_by("-created_at", "-pk")[: limit + 1])
        to_rate = _waiting_for_rating(request.user, page[:limit])
        return Response(
            {
                "results": [_serialize_notification(n, to_rate) for n in page[:limit]],
                "unread_count": own.filter(read=False).count(),
                "has_more": len(page) > limit,
            }
        )


class NotificationMarkReadView(APIView):
    permission_classes = [IsAuthenticated]

    def patch(self, request, pk):
        n = get_object_or_404(visible(request.user), pk=pk)
        n.read = True
        n.save(update_fields=["read"])
        return Response(status=204)


class NotificationMarkAllReadView(APIView):
    """POST /notifications/read-all/ — `{up_to: <id>}` marks only what the reader
    had on screen, so a message that arrived since is still unread."""

    permission_classes = [IsAuthenticated]

    def post(self, request):
        unread = visible(request.user).filter(read=False)
        up_to = request.data.get("up_to") if isinstance(request.data, dict) else None
        if up_to is not None:
            if not isinstance(up_to, int) or isinstance(up_to, bool):
                return Response({"up_to": ["A notification id."]}, status=400)
            unread = unread.filter(pk__lte=up_to)
        unread.update(read=True)
        return Response(status=204)
