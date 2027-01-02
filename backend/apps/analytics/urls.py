"""Reporting routes, included by resolver/api_urls.py under /api/v1/."""

from django.urls import path

from apps.analytics import views

app_name = "analytics"

urlpatterns = [
    path("analytics/overview/", views.OverviewView.as_view(), name="overview"),
    path("analytics/dashboard/", views.DashboardView.as_view(), name="dashboard"),
    path("analytics/standing/", views.StandingView.as_view(), name="standing"),
    path("analytics/gaps/", views.GapsView.as_view(), name="gaps"),
    path("analytics/export/xlsx/", views.ReportExportView.as_view(), {"fmt": "xlsx"}, name="export-xlsx"),
    path("analytics/export/pdf/", views.ReportExportView.as_view(), {"fmt": "pdf"}, name="export-pdf"),
    path("analytics/hotspots/", views.HotspotsView.as_view(), name="hotspots"),
]
