"""Facility and facility-type endpoints.

The registry, and nothing about the tickets raised against it: how a facility
is performing is a reporting question, and `analytics` answers it with a
facility breakdown drawn over the caller's own scope.
"""

from rest_framework import mixins, viewsets
from rest_framework.permissions import IsAuthenticated

from django.db.models import Q

from apps.accounts.scope import UNSCOPED_ROLES, visible_campuses
from apps.common.roles import IsAdminOrReadOnly, resolve_role
from apps.facilities.models import Facility, FacilityType
from apps.facilities.serializers import FacilitySerializer, FacilityTypeSerializer


class FacilityTypeViewSet(mixins.ListModelMixin, viewsets.GenericViewSet):
    """The facility types from `facilities.models.FACILITY_TYPES`, read only."""

    queryset = FacilityType.objects.all().order_by("name")
    serializer_class = FacilityTypeSerializer
    permission_classes = [IsAuthenticated]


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
    trades cover. `?campus=` narrows it further.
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
        if role not in UNSCOPED_ROLES:
            qs = qs.filter(
                Q(campus__in=visible_campuses(user, role)) | Q(campus_id=user.campus_id)
            )
        campus = self.request.query_params.get("campus")
        if campus:
            qs = qs.filter(campus_id=campus)
        return qs
