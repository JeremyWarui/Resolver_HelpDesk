"""
The reporting endpoints: every figure the system reports, as JSON, and the
same figures as an Excel workbook or a PDF summary.

All of them read `reporting_ticket_qs`. Scope derives from the role on the JWT
and is never taken from a query param: a supervisor does not tell the server
which campus they run.
"""

from django.http import HttpResponse
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.authentication import JWTAuthentication

from apps.accounts.scope import visible_campuses
from apps.common.params import is_an_id
from apps.common.roles import DESK_ROLES, EVERY_CAMPUS_ROLES, resolve_role
from apps.org.models import Campus, Trade
from apps.tickets.scope import reporting_ticket_qs

from . import cover, dashboard, export, hotspots, overview, quality
from .metrics import SLA_TARGET_PCT, before, group, public, resolve_window, totals, trend
from .role_config import resolve_group_by

# What each download format is served as.
CONTENT_TYPES = {
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "pdf": "application/pdf",
}


def scoped_for(request):
    """The caller's role, and every ticket they may be reported on."""
    role = resolve_role(request)
    return role, reporting_ticket_qs(request.user, role)


def campus_param(request, role):
    """The campus `?campus=<id>` names, or None without one.

    Only a report over every campus narrows to one; anyone else already reads
    one campus, and asking is a 400. Not a campus is a 400 too.
    """
    raw = request.query_params.get("campus")
    if raw is None:
        return None
    if role not in EVERY_CAMPUS_ROLES:
        raise ValidationError({"campus": "Only a report over every campus narrows to one."})
    campus = Campus.objects.filter(pk=int(raw)).first() if is_an_id(raw) else None
    if campus is None:
        raise ValidationError({"campus": "Not a campus."})
    return campus


def trade_param(request):
    """The trade `?trade=<id>` names, or None without one. Not a trade is a 400."""
    raw = request.query_params.get("trade")
    if raw is None:
        return None
    trade = Trade.objects.filter(pk=int(raw)).first() if is_an_id(raw) else None
    if trade is None:
        raise ValidationError({"trade": "Not a trade."})
    return trade


def quality_scope(request):
    """Service quality's tickets: the caller's reporting scope, narrowed to `?campus=` and `?trade=`.

    The admin's and the manager's only. Returns (role, qs, window, campus, trade).
    """
    role, qs = scoped_for(request)
    if role not in EVERY_CAMPUS_ROLES:
        raise PermissionDenied("This report is not available to your role.")
    campus, trade = campus_param(request, role), trade_param(request)
    if campus:
        qs = qs.filter(requester_campus=campus)
    if trade:
        qs = qs.filter(trade=trade)
    return role, qs, resolve_window(request.query_params), campus, trade


class ReportingView(APIView):
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated]


def _download(data, fmt, build) -> HttpResponse:
    """`data` built into a `fmt` file, as an attachment."""
    response = HttpResponse(build(data), content_type=CONTENT_TYPES[fmt])
    response["Content-Disposition"] = f'attachment; filename="{export.filename(data, fmt)}"'
    return response


class ReportExportView(ReportingView):
    """GET /analytics/export/xlsx/ and pdf/: the report as a workbook or a PDF. Every role with reports.

    `?campus=<id>` narrows a report that covers every campus (admin, manager)
    to one; anyone else already reads one campus, and asking is a 400.
    """

    BUILDERS = {"xlsx": export.build_workbook, "pdf": export.build_pdf}

    def get(self, request, fmt):
        role = resolve_role(request)
        if role not in export.REPORT_ROLES:
            raise PermissionDenied("This report is not available to your role.")
        campus = campus_param(request, role)
        data = export.report_data(
            request.user, role, resolve_window(request.query_params), campus, _campus_ids(request, role)
        )
        return _download(data, fmt, self.BUILDERS[fmt])


class AnalyticsView(ReportingView):
    """GET /analytics/: the period's totals and the period before's, its trend, the on-time target, and a breakdown when `group_by` asks for one.

    `resolve_group_by` checks `group_by` against the role's list before it reaches the engine.
    """

    def get(self, request):
        role, qs = scoped_for(request)
        window = resolve_window(request.query_params)
        dimensions = resolve_group_by(role, request.query_params.get("group_by"))
        return Response(
            {
                "totals": public(totals(qs, window)),
                "previous": before(qs, window),
                "breakdown": [public(row) for row in group(qs, window, dimensions)] if dimensions else [],
                "trend": trend(qs, window, window["bucket"]),
                "target_pct": SLA_TARGET_PCT,
            }
        )


class QualityView(ReportingView):
    """GET /analytics/quality/: the Service quality tab of the admin's and manager's Reports (M1)."""

    def get(self, request):
        _, qs, window, _, trade = quality_scope(request)
        data = quality.build(qs, window)
        data["trade"] = {"id": trade.pk, "name": trade.name} if trade else None
        return Response(data)


class HotspotsView(ReportingView):
    """GET /analytics/hotspots/: the Facilities and recurring issues tab of the admin's and manager's Reports (M2)."""

    def get(self, request):
        _, qs, window, _, _ = quality_scope(request)
        return Response(hotspots.build(qs, window))


class ManagementExportView(ReportingView):
    """GET /analytics/export/management/xlsx/ and pdf/: Service quality as a workbook or a PDF for management."""

    BUILDERS = {"xlsx": export.build_management_workbook, "pdf": export.build_pdf}

    def get(self, request, fmt):
        role, qs, window, campus, trade = quality_scope(request)
        data = export.management_data(request.user, role, qs, window, campus, trade)
        return _download(data, fmt, self.BUILDERS[fmt])


def _campus_ids(request, role):
    """The campuses an HOS or HOD runs; None for a role over every campus."""
    if role in EVERY_CAMPUS_ROLES:
        return None
    return list(visible_campuses(request.user, role).values_list("id", flat=True))


class OverviewView(ReportingView):
    """GET /analytics/overview/: the overview the HOD's and HOS's Reports page reads.

    Same period rules as /analytics/. `?campus=<id>` narrows the admin's or
    manager's figures to one campus; an id that is not a campus is a 400, and
    so is asking from a role that reads one campus already.
    """

    def get(self, request):
        role, qs = scoped_for(request)
        if role not in DESK_ROLES:
            raise PermissionDenied("This report is not available to your role.")
        window = resolve_window(request.query_params)

        campus = campus_param(request, role)
        if campus:
            qs = qs.filter(requester_campus=campus)

        data = overview.build(qs, window, role, _campus_ids(request, role))
        data["range"] = {"from": window["from"].isoformat(), "to": window["to"].isoformat()}
        data["campus"] = {"id": campus.pk, "name": campus.name} if campus else None
        return Response(data)


class DashboardView(ReportingView):
    """GET /analytics/dashboard/: the dashboard of the admin, manager, HOD and HOS.

    `?trend_days=` sets the trend chart's period (7, 30 or 90); any other
    value falls back to the week.
    """

    def get(self, request):
        role, qs = scoped_for(request)
        if role not in DESK_ROLES:
            raise PermissionDenied("This dashboard is not available to your role.")
        params = request.query_params
        # The dashboard reads the caller's whole scope; Reports is where a campus narrows.
        if "campus" in params:
            raise ValidationError({"campus": "The dashboard does not narrow to a campus."})
        return Response(dashboard.build(
            qs,
            trend_days=dashboard.period(params.get("trend_days")) or dashboard.DAYS,
            role=role,
            campus_ids=_campus_ids(request, role),
        ))


class CoverView(ReportingView):
    """GET /analytics/cover/: technicians per (campus, trade) and the open work in each.

    The admin and the manager read every campus; an HOS or HOD their own.
    """

    def get(self, request):
        role, qs = scoped_for(request)
        if role not in DESK_ROLES:
            raise PermissionDenied("Cover by trade is not available to your role.")
        campus_ids = list(visible_campuses(request.user, role).values_list("id", flat=True))
        return Response(cover.build(qs, campus_ids))

