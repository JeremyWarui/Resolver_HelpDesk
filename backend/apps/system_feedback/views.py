"""Anyone signed in sends system feedback; the admin reads it and answers or closes it."""

from django.utils import timezone
from rest_framework import generics, status as http
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from django.shortcuts import get_object_or_404

from apps.common.roles import IsAdminGroup, resolve_role
from apps.notifications.notify import emit_feedback_replied
from apps.system_feedback.models import SystemFeedback
from apps.system_feedback.serializers import (
    SystemFeedbackAnswerSerializer,
    SystemFeedbackSerializer,
)

STATUSES = {key for key, _ in SystemFeedback.STATUSES}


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
        if status in STATUSES:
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
            feedback.replied_by, feedback.replied_at = request.user, timezone.now()
            feedback.save(update_fields=["reply", "status", "replied_by", "replied_at"])
            emit_feedback_replied(feedback, request.user)
        else:
            feedback.status = "closed"
            feedback.save(update_fields=["status"])
        return Response(SystemFeedbackSerializer(feedback, context={"request": request}).data, status=http.HTTP_200_OK)
