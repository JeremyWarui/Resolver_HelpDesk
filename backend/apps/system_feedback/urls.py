"""System feedback routes, included by resolver/api_urls.py under /api/v1/."""

from django.urls import path

from apps.system_feedback.screenshots import screenshot_file
from apps.system_feedback.views import (
    SystemFeedbackAnswerView,
    SystemFeedbackListCreateView,
)

urlpatterns = [
    path(
        "system-feedback/",
        SystemFeedbackListCreateView.as_view(),
        name="system-feedback-list",
    ),
    path(
        "system-feedback/<int:pk>/",
        SystemFeedbackAnswerView.as_view(),
        name="system-feedback-review",
    ),
    # Signed per viewer, so it needs no login: see apps/system_feedback/screenshots.py.
    path(
        "system-feedback/screenshots/<str:token>/",
        screenshot_file,
        name="system-feedback-screenshot",
    ),
]
