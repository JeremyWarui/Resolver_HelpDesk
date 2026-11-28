"""
Ticket routes, included by resolver/api_urls.py under /api/v1/.

Every `/tickets/<pk>/` route re-checks scope through
`views.get_ticket_for_request_or_403`. Adding one is adding an IDOR surface.
"""

from django.urls import path

from apps.tickets.attachment_links import attachment_file
from apps.tickets.views import (
    EscalationPreviewView,
    EscalationRunView,
    EscalationStatusView,
    JobCardCreateView,
    TicketBulkAssignView,
    TicketBulkUndoView,
    JobCardJobsView,
    TicketCancelView,
    TicketEscalateView,
    TicketAssignView,
    TicketAttachmentView,
    TicketClaimView,
    TicketCommentListCreateView,
    TicketDetailView,
    TicketFeedbackListView,
    TicketFeedbackSectionsView,
    TicketFeedbackSummaryView,
    TicketFeedbackView,
    TicketFilterOptionsView,
    TicketListView,
    TicketLogListView,
    TicketStatusView,
)

urlpatterns = [
    path("escalations/", EscalationStatusView.as_view(), name="escalation-status"),
    path("escalations/preview/", EscalationPreviewView.as_view(), name="escalation-preview"),
    path("escalations/run/", EscalationRunView.as_view(), name="escalation-run"),
    path("job-cards/", JobCardCreateView.as_view(), name="job-card-create"),
    path("job-cards/<str:card_no>/jobs/", JobCardJobsView.as_view(), name="job-card-jobs"),
    path("tickets/", TicketListView.as_view(), name="ticket-list"),
    path("tickets/bulk-assign/", TicketBulkAssignView.as_view(), name="ticket-bulk-assign"),
    path("tickets/bulk-assign/undo/", TicketBulkUndoView.as_view(), name="ticket-bulk-undo"),
    path(
        "tickets/filter-options/",
        TicketFilterOptionsView.as_view(),
        name="ticket-filter-options",
    ),
    path(
        "tickets/feedback/",
        TicketFeedbackListView.as_view(),
        name="ticket-feedback-list",
    ),
    path(
        "tickets/feedback/summary/",
        TicketFeedbackSummaryView.as_view(),
        name="ticket-feedback-summary",
    ),
    path(
        "tickets/feedback/sections/",
        TicketFeedbackSectionsView.as_view(),
        name="ticket-feedback-sections",
    ),
    path("tickets/<int:pk>/", TicketDetailView.as_view(), name="ticket-detail"),
    path("tickets/<int:pk>/status/", TicketStatusView.as_view(), name="ticket-status"),
    path("tickets/<int:pk>/assign/", TicketAssignView.as_view(), name="ticket-assign"),
    path("tickets/<int:pk>/claim/", TicketClaimView.as_view(), name="ticket-claim"),
    path("tickets/<int:pk>/cancel/", TicketCancelView.as_view(), name="ticket-cancel"),
    path("tickets/<int:pk>/escalate/", TicketEscalateView.as_view(), name="ticket-escalate"),
    path(
        "tickets/<int:pk>/comments/",
        TicketCommentListCreateView.as_view(),
        name="ticket-comments",
    ),
    path(
        "tickets/<int:pk>/feedback/",
        TicketFeedbackView.as_view(),
        name="ticket-feedback",
    ),
    path("tickets/<int:pk>/logs/", TicketLogListView.as_view(), name="ticket-logs"),
    path(
        "tickets/<int:pk>/attachments/",
        TicketAttachmentView.as_view(),
        name="ticket-attachments",
    ),
    # Signed per viewer, so it needs no login: see apps/tickets/attachment_links.py.
    path("attachments/<str:token>/", attachment_file, name="attachment-file"),
]
