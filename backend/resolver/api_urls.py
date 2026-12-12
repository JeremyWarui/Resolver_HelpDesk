"""Central URL router for all /api/v1/ endpoints, the notification feed's and system feedback's among them."""

from django.urls import include, path

from apps.notifications.screenshots import screenshot_file
from apps.notifications.views import (
    NotificationListView,
    NotificationMarkAllReadView,
    NotificationMarkReadView,
    SystemFeedbackAnswerView,
    SystemFeedbackListCreateView,
)

urlpatterns = [
    path("", include("apps.accounts.urls")),
    path("", include("apps.org.urls")),
    path("", include("apps.tickets.urls")),
    path("", include("apps.analytics.urls")),
    path("notifications/", NotificationListView.as_view(), name="notifications-list"),
    path("notifications/<int:pk>/read/", NotificationMarkReadView.as_view(), name="notification-mark-read"),
    path("notifications/read-all/", NotificationMarkAllReadView.as_view(), name="notifications-read-all"),
    path("system-feedback/", SystemFeedbackListCreateView.as_view(), name="system-feedback-list"),
    path("system-feedback/<int:pk>/", SystemFeedbackAnswerView.as_view(), name="system-feedback-review"),
    # Signed per viewer, so it needs no login: see apps/notifications/screenshots.py.
    path("system-feedback/screenshots/<str:token>/", screenshot_file, name="system-feedback-screenshot"),
]
