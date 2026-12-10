"""Central URL router for all /api/v1/ endpoints, the notification feed's routes among them."""

from django.urls import include, path

from apps.notifications.views import NotificationListView, NotificationMarkAllReadView, NotificationMarkReadView

urlpatterns = [
    path("", include("apps.accounts.urls")),
    path("", include("apps.org.urls")),
    path("", include("apps.sla.urls")),
    path("", include("apps.facilities.urls")),
    path("", include("apps.tickets.urls")),
    path("", include("apps.analytics.urls")),
    path("notifications/", NotificationListView.as_view(), name="notifications-list"),
    path("notifications/<int:pk>/read/", NotificationMarkReadView.as_view(), name="notification-mark-read"),
    path("notifications/read-all/", NotificationMarkAllReadView.as_view(), name="notifications-read-all"),
    path("", include("apps.system_feedback.urls")),
]
