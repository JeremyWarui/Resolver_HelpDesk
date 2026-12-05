"""Reporting routes, included by resolver/api_urls.py under /api/v1/."""

from django.urls import path

from apps.analytics import views

app_name = "analytics"

urlpatterns = [
    path("analytics/", views.AnalyticsView.as_view(), name="analytics"),
    path("analytics/overview/", views.OverviewView.as_view(), name="overview"),
    path("analytics/dashboard/", views.DashboardView.as_view(), name="dashboard"),
    path("analytics/cover/", views.CoverView.as_view(), name="cover"),
    path("analytics/export/xlsx/", views.ReportExportView.as_view(), {"fmt": "xlsx"}, name="export-xlsx"),
    path("analytics/export/pdf/", views.ReportExportView.as_view(), {"fmt": "pdf"}, name="export-pdf"),
    path("analytics/quality/", views.QualityView.as_view(), name="quality"),
    path("analytics/hotspots/", views.HotspotsView.as_view(), name="hotspots"),
    path("analytics/export/management/xlsx/", views.ManagementExportView.as_view(), {"fmt": "xlsx"},
         name="export-management-xlsx"),
    path("analytics/export/management/pdf/", views.ManagementExportView.as_view(), {"fmt": "pdf"},
         name="export-management-pdf"),
]
