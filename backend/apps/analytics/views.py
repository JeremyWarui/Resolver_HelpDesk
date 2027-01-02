"""The reporting endpoints: every figure as JSON, and the same figures as a workbook or a PDF.

All of them read `reporting_ticket_qs`: scope comes from the role on the JWT, never a query param.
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
from apps.org.models import Campus
from apps.tickets.scope import reporting_ticket_qs

from . import cover, dashboard, hotspots, overview, standing
from .metrics import last_days, resolve_window
from .report_data import REPORT_ROLES, filename, report_data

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


def report_scope(request, roles):
    """What a report covers: (role, its tickets, the campus it is narrowed to, its period). A 403 for any other role."""
    role, qs = scoped_for(request)
    if role not in roles:
        raise PermissionDenied("This report is not available to your role.")
    campus = campus_param(request, role)
    return role, qs.filter(requester_campus=campus) if campus else qs, campus, resolve_window(request.query_params)


def desk_scope(request):
    """A desk role, its tickets, and the ids of the campuses it covers. A 403 for anyone else."""
    role, qs = scoped_for(request)
    if role not in DESK_ROLES:
        raise PermissionDenied("This page is not available to your role.")
    return role, qs, list(visible_campuses(request.user, role).values_list("id", flat=True))


class ReportingView(APIView):
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated]


def _download(data, fmt) -> HttpResponse:
    """The report in `data` as a file to download, `fmt` being "xlsx" or "pdf"."""
    # Loaded only for a download: both libraries are slow to load.
    if fmt == "xlsx":
        from .workbook import build_workbook as build
    else:
        from .pdf_report import build_pdf as build
    response = HttpResponse(build(data), content_type=CONTENT_TYPES[fmt])
    response["Content-Disposition"] = f'attachment; filename="{filename(data, fmt)}"'
    return response


class ReportExportView(ReportingView):
    """GET /analytics/export/xlsx/ and pdf/: the maintenance snapshot, or a technician's own report, as a workbook or a PDF.

    `?campus=<id>` narrows a report that covers every campus (admin, manager)
    to one; anyone else already reads one campus, and asking is a 400.
    """

    def get(self, request, fmt):
        role = resolve_role(request)
        if role not in REPORT_ROLES:
            raise PermissionDenied("This report is not available to your role.")
        campus = campus_param(request, role)
        return _download(report_data(request.user, role, resolve_window(request.query_params), campus), fmt)


class OverviewView(ReportingView):
    """GET /analytics/overview/: a period's figures, chart and tables, over the jobs the caller is reported on.

    `?days=`, or `?fy=` and `?quarter=`, sets the period. `?campus=<id>` narrows the admin's or manager's to one.
    """

    def get(self, request):
        role, qs, campus, window = report_scope(request, REPORT_ROLES)
        return Response(overview.build(qs, window, role, one_campus=campus is not None))


class HotspotsView(ReportingView):
    """GET /analytics/hotspots/: Buildings and repeats, on the admin's and manager's Reports. Same period as the overview."""

    def get(self, request):
        _, qs, _, window = report_scope(request, EVERY_CAMPUS_ROLES)
        return Response(hotspots.build(qs, window))


class DashboardView(ReportingView):
    """GET /analytics/dashboard/: the dashboard of the admin, manager, HOD and HOS, over all they cover."""

    def get(self, request):
        role, qs, campus_ids = desk_scope(request)
        return Response(dashboard.build(qs, role, campus_ids))


class StandingView(ReportingView):
    """GET /analytics/standing/?by=: a row of figures per technician, building, campus, issue or priority, for the
    tables that list them. Live work is as of now; the rest covers the last 30 days. `facility` counts only the
    jobs at that building."""

    def get(self, request):
        _, qs, _ = desk_scope(request)
        by = request.query_params.get("by")
        if by not in standing.DIMENSIONS:
            raise ValidationError({"by": f"One of {', '.join(standing.DIMENSIONS)}."})
        facility = request.query_params.get("facility")
        if facility:
            if not facility.isdecimal():
                raise ValidationError({"facility": "A building's id."})
            qs = qs.filter(facility_id=facility)
        window = last_days(standing.DAYS)
        return Response(standing.facilities(qs, window) if by == "facility" else standing.rows(qs, window, by))


class GapsView(ReportingView):
    """GET /analytics/gaps/: the sections with no technician, at the campuses the caller covers."""

    def get(self, request):
        _, qs, campus_ids = desk_scope(request)
        return Response(cover.gaps(qs, campus_ids))
