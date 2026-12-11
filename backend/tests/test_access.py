"""Who may reach each endpoint: a signed-out caller gets a 401, a role the endpoint is not for a 403."""

import pytest
from django.urls import reverse

pytestmark = pytest.mark.django_db

ANONYMOUS = [
    ("analytics:analytics", "get"),
    ("analytics:cover", "get"),
    ("analytics:dashboard", "get"),
    ("analytics:overview", "get"),
    ("analytics:export-xlsx", "get"),
    ("analytics:export-pdf", "get"),
    ("ticket-feedback-list", "get"),
    ("ticket-feedback-summary", "get"),
    ("escalation-status", "get"),
    ("escalation-preview", "get"),
    ("escalation-run", "post"),
    ("system-feedback-list", "get"),
    ("system-feedback-list", "post"),
    ("job-card-create", "post"),
    ("auth-me", "get"),
    ("auth-me", "patch"),
]

FORBIDDEN = [
    ("analytics:cover", "nrb_electrician"),
    ("analytics:cover", "requester"),
    ("analytics:dashboard", "nrb_electrician"),
    ("analytics:dashboard", "requester"),
    ("analytics:overview", "nrb_electrician"),
    ("analytics:overview", "requester"),
    ("analytics:export-xlsx", "requester"),
    ("analytics:export-pdf", "requester"),
    ("ticket-feedback-list", "requester"),
    ("ticket-feedback-summary", "requester"),
    ("user-list", "nrb_hos"),
    ("user-list", "manager"),
] + [
    (name, role)
    for name in ("analytics:hotspots", "ticket-feedback-sections")
    for role in ("nrb_hos", "nrb_hod", "nrb_electrician", "requester")
]

# Hotspots and ratings by section are the admin's and the manager's; the account list is the admin's alone.
ALLOWED = [
    (name, role)
    for name in ("analytics:hotspots", "ticket-feedback-sections")
    for role in ("manager", "admin_user")
] + [("user-list", "admin_user")]


@pytest.mark.parametrize("name, method", ANONYMOUS)
def test_a_signed_out_caller_is_refused(api, name, method):
    assert getattr(api, method)(reverse(name)).status_code == 401


@pytest.mark.parametrize("name, role", FORBIDDEN)
def test_a_role_the_endpoint_is_not_for_is_refused(api, request, name, role):
    api.force_authenticate(request.getfixturevalue(role))
    assert api.get(reverse(name)).status_code == 403


@pytest.mark.parametrize("name, role", ALLOWED)
def test_the_roles_it_is_for_read_it(api, request, name, role):
    api.force_authenticate(request.getfixturevalue(role))
    assert api.get(reverse(name)).status_code == 200
