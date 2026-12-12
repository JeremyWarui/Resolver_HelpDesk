"""
Campus, catalogue, facility and priority endpoints, admin-writable.

Query params narrow a list, never widen it. Who staffs a campus is `accounts.CampusRosterView`.
"""

from django.db.models import Count, OuterRef, Prefetch, ProtectedError, Q, Subquery
from rest_framework import generics, mixins, viewsets
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from rest_framework.exceptions import ValidationError
from rest_framework.parsers import MultiPartParser
from rest_framework.views import APIView

from apps.accounts.scope import visible_campuses
from apps.common.params import is_an_id
from apps.common.roles import (
    EVERY_CAMPUS_ROLES,
    IsAdminGroup,
    IsAdminOrManagerReadOnly,
    IsAdminOrReadOnly,
    IsDeskRole,
    resolve_role,
)
from apps.org.catalogue import CatalogueError, import_csv
from apps.org.models import Campus, Facility, FacilityType, Item, Priority, ServiceItem, Trade
from apps.tickets.models import Ticket
from apps.org.serializers import (
    CampusSerializer,
    CatalogTradeSerializer,
    FacilitySerializer,
    FacilityTypeSerializer,
    PrioritySerializer,
    ServiceItemSerializer,
    TradeSerializer,
)


def with_job_counts(items):
    """Each problem with how many jobs have used it: the side form offers Delete only for an unused one."""
    return items.annotate(jobs_total=Count("tickets"))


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

    # PATCH, never PUT: every form sends only what it changed.
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]
    queryset = Campus.objects.order_by("name")
    serializer_class = CampusSerializer
    permission_classes = [IsAdminOrManagerReadOnly]


class TradeViewSet(mixins.ListModelMixin, viewsets.GenericViewSet):
    """The five kinds of work, each with its items and every problem, for the admin's catalogue. Read only: the
    set is fixed. Items come from the catalogue's import; problems from it or from `/service-items/`."""

    serializer_class = TradeSerializer
    permission_classes = [IsDeskRole]
    # A bare list, not a page: five trades exist and the set is fixed.
    pagination_class = None

    def get_queryset(self):
        return Trade.objects.prefetch_related(
            Prefetch("service_items", queryset=with_job_counts(ServiceItem.objects.select_related("item"))),
            Prefetch("catalogue_items", queryset=Item.objects.prefetch_related("facility_types")),
        ).order_by("name")


class ServiceItemViewSet(
    mixins.CreateModelMixin,
    mixins.UpdateModelMixin,
    mixins.DestroyModelMixin,
    viewsets.GenericViewSet,
):
    """Admin writes to service items. They are read through `/catalog/` and `/trades/`."""

    http_method_names = ["post", "patch", "delete", "options"]
    serializer_class = ServiceItemSerializer
    permission_classes = [IsAdminGroup]

    def get_queryset(self):
        return with_job_counts(ServiceItem.objects.all())

    def destroy(self, request, *args, **kwargs):
        """A 409 for an item tickets point at: `Ticket.service_item` is PROTECT."""
        try:
            return super().destroy(request, *args, **kwargs)
        except ProtectedError:
            return Response({"detail": "Tickets have been raised against it. Retire it instead."}, status=409)


class CatalogTreeView(generics.ListAPIView):
    """What the request sheet may offer: every trade and its active problems."""

    serializer_class = CatalogTradeSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return (
            Trade.objects.prefetch_related(
                Prefetch(
                    "service_items",
                    queryset=ServiceItem.objects.filter(is_active=True).select_related("item")
                    .prefetch_related("item__facility_types"),
                )
            )
            .order_by("name")
        )


class CatalogueImportView(APIView):
    """POST /catalogue/import/: the admin imports the issue catalogue from a CSV (`file`), all or nothing.

    Answers with what it did; a file that cannot be imported is a 400 naming the row.
    """

    permission_classes = [IsAdminGroup]
    parser_classes = [MultiPartParser]

    def post(self, request):
        upload = request.FILES.get("file")
        if upload is None:
            raise ValidationError({"file": "Choose the catalogue CSV to import."})
        try:
            text = upload.read().decode("utf-8-sig")
            return Response(import_csv(text))
        except UnicodeDecodeError as error:
            raise ValidationError({"file": "The file is not a CSV saved as UTF-8."}) from error
        except CatalogueError as error:
            raise ValidationError({"file": str(error)}) from error


class CatalogCountsView(APIView):
    """GET /catalog/counts/?facility=<id>: how many jobs were raised on each problem at that facility, ever,
    so the request sheet offers the most reported first. Not a figure of anyone's work: any signed-in user.
    """

    permission_classes = [IsAuthenticated]

    def get(self, request):
        raw = request.query_params.get("facility", "")
        if not is_an_id(raw):
            raise ValidationError({"facility": "Name the facility by its id."})
        rows = (
            Ticket.objects.filter(facility_id=int(raw), service_item__is_active=True)
            .values("service_item_id")
            .annotate(here=Count("id"))
            .order_by()
        )
        return Response({str(r["service_item_id"]): r["here"] for r in rows})


class PriorityViewSet(mixins.ListModelMixin, mixins.UpdateModelMixin, viewsets.GenericViewSet):
    """The SLA policy: listed by anyone signed in, edited by the admin.

    No create or delete: a new lowest rank would silently change `Priority.default()`.
    """

    http_method_names = ["get", "patch", "head", "options"]
    queryset = Priority.objects.order_by("rank")
    serializer_class = PrioritySerializer
    permission_classes = [IsAdminOrReadOnly]


class FacilityTypeViewSet(mixins.ListModelMixin, viewsets.GenericViewSet):
    """The facility types from `FACILITY_TYPES`, read only."""

    queryset = FacilityType.objects.all().order_by("name")
    serializer_class = FacilityTypeSerializer
    permission_classes = [IsAuthenticated]


def _last_raised_here(user):
    """When `user` last raised a job at the facility in the outer query."""
    return (
        Ticket.objects.filter(facility=OuterRef("pk"), raised_by=user)
        .order_by("-created_at")
        .values("created_at")[:1]
    )


class FacilityViewSet(
    mixins.ListModelMixin,
    mixins.CreateModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    """The facility registry: admin create and edit, read within the caller's campuses.

    No delete: a facility tickets point at stays on their record.

    The admin and the manager read every campus. Everyone else reads their
    home campus, where they raise tickets, plus any campus their post or
    trades cover. `?campus=` narrows it further. Each row says when the
    caller last raised a job there, so the request sheet lists those first.
    """

    http_method_names = ["get", "post", "patch", "head", "options"]
    serializer_class = FacilitySerializer
    permission_classes = [IsAdminOrReadOnly]

    def get_queryset(self):
        qs = Facility.objects.select_related("campus", "facility_type").order_by(
            "campus", "name"
        )
        user = self.request.user
        role = resolve_role(self.request)
        if role not in EVERY_CAMPUS_ROLES:
            qs = qs.filter(
                Q(campus__in=visible_campuses(user, role)) | Q(campus_id=user.campus_id)
            )
        campus = self.request.query_params.get("campus")
        if campus:
            qs = qs.filter(campus_id=int(campus)) if is_an_id(campus) else qs.none()
        return qs.annotate(last_used_at=Subquery(_last_raised_here(user)))
