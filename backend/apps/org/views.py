"""
Campus and catalogue endpoints, admin-writable.

Query params narrow a list, never widen it. Structure only: who staffs a
campus is a post, and `accounts.CampusRosterView` answers that. Nothing here
reads a user, so `org` depends on no other app.
"""

from django.db.models import Count, Prefetch, ProtectedError, Q
from django.utils import timezone
from rest_framework import generics, mixins, viewsets
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.common.roles import IsAdminOrManagerReadOnly, IsAdminOrReadOnly
from apps.org.models import Campus, ServiceItem, Trade
from apps.org.serializers import (
    CampusSerializer,
    CatalogTradeSerializer,
    ServiceItemSerializer,
    TradeSerializer,
)


def with_job_counts(items):
    """Each issue with how many jobs have used it, ever and this financial year."""
    from apps.analytics.metrics import fy_bounds, fy_of  # deferred: analytics reads tickets, which read org

    start, _ = fy_bounds(fy_of(timezone.now()))
    return items.annotate(
        jobs_total=Count("tickets"),
        jobs_this_year=Count("tickets", filter=Q(tickets__created_at__gte=start)),
    )


# PATCH, never PUT: every form sends only what it changed.
NO_PUT = ["get", "post", "patch", "delete", "head", "options"]


class CampusViewSet(
    mixins.ListModelMixin,
    mixins.CreateModelMixin,
    mixins.UpdateModelMixin,
    mixins.DestroyModelMixin,
    viewsets.GenericViewSet,
):
    """A new campus is usable the moment it exists: trades are global and
    routing is (campus, trade), so there is nothing further to provision.
    """

    http_method_names = NO_PUT
    queryset = Campus.objects.order_by("name")
    serializer_class = CampusSerializer
    permission_classes = [IsAdminOrManagerReadOnly]


class RetireInsteadOfDelete:
    """A 409 for a row tickets point at: `Ticket.service_item` is PROTECT."""

    def destroy(self, request, *args, **kwargs):
        try:
            return super().destroy(request, *args, **kwargs)
        except ProtectedError:
            return Response(
                {"detail": "Tickets have been raised against it. Retire it instead."},
                status=409,
            )


class TradeViewSet(
    RetireInsteadOfDelete,
    mixins.ListModelMixin,
    mixins.CreateModelMixin,
    mixins.UpdateModelMixin,
    mixins.DestroyModelMixin,
    viewsets.GenericViewSet,
):
    http_method_names = NO_PUT
    serializer_class = TradeSerializer
    permission_classes = [IsAdminOrReadOnly]
    # A bare list, not a page: five trades exist and the set is fixed.
    pagination_class = None

    def get_queryset(self):
        return Trade.objects.prefetch_related(
            Prefetch("service_items", queryset=with_job_counts(ServiceItem.objects.all()))
        ).order_by("name")


class ServiceItemViewSet(
    RetireInsteadOfDelete,
    mixins.CreateModelMixin,
    mixins.UpdateModelMixin,
    mixins.DestroyModelMixin,
    viewsets.GenericViewSet,
):
    """Admin writes to service items. They are read through `/catalog/` and `/trades/`."""

    http_method_names = NO_PUT
    serializer_class = ServiceItemSerializer
    permission_classes = [IsAdminOrReadOnly]

    def get_queryset(self):
        return with_job_counts(ServiceItem.objects.all())


class CatalogTreeView(generics.ListAPIView):
    """What the ticket wizard may offer: active trades and their active items.

    `Ticket.service_item` is PROTECTed, so retiring is the only way to remove
    one. The admin lists stay unfiltered, or a retired row could never return.
    """

    serializer_class = CatalogTradeSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return (
            Trade.objects.filter(is_active=True)
            .prefetch_related(
                Prefetch(
                    "service_items",
                    queryset=ServiceItem.objects.filter(is_active=True),
                )
            )
            .order_by("name")
        )
