"""The overview as the downloads print it, for tests that read more of it than the Reports page is sent."""

import json

from rest_framework.renderers import JSONRenderer

from apps.accounts.scope import visible_campuses
from apps.analytics.report_data import report_data
from apps.analytics.metrics import resolve_window
from apps.common.roles import EVERY_CAMPUS_ROLES
from apps.org.models import Campus


def printed_overview(user, campus=None, **period):
    """Every section of the overview for `user`, `campus` being a campus id, in the shapes JSON gives."""
    role = user.role
    campus_ids = None
    if role not in EVERY_CAMPUS_ROLES:
        campus_ids = list(visible_campuses(user, role).values_list("id", flat=True))
    chosen = Campus.objects.get(pk=campus) if campus else None
    data = report_data(user, role, resolve_window(period), chosen, campus_ids)
    return json.loads(JSONRenderer().render(data["overview"]))
