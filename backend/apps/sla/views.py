"""The priority endpoint. Admin-editable policy, readable by anyone signed in."""

from rest_framework import mixins, viewsets

from apps.common.roles import IsAdminOrReadOnly
from apps.sla.models import Priority
from apps.sla.serializers import PrioritySerializer


class PriorityViewSet(mixins.ListModelMixin, mixins.UpdateModelMixin, viewsets.GenericViewSet):
    """The SLA policy: listed by anyone signed in, edited by the admin.

    No create or delete: a new lowest rank would silently change `Priority.default()`.
    """

    http_method_names = ["get", "patch", "head", "options"]
    queryset = Priority.objects.order_by("rank")
    serializer_class = PrioritySerializer
    permission_classes = [IsAdminOrReadOnly]
