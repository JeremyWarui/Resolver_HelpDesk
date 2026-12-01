"""Campus and catalogue routes, included by resolver/api_urls.py under /api/v1/.

The viewsets sit on a router; `catalog/` and the catalogue's import and
counts are views of their own, so they are paths.
"""

from django.urls import path
from rest_framework.routers import SimpleRouter

from apps.org.views import (
    CampusViewSet,
    CatalogTreeView,
    CatalogCountsView,
    CatalogueImportView,
    ServiceItemViewSet,
    TradeViewSet,
)

router = SimpleRouter()
router.register("campuses", CampusViewSet, basename="campus")
router.register("trades", TradeViewSet, basename="trade")
router.register("service-items", ServiceItemViewSet, basename="serviceitem")

urlpatterns = router.urls + [
    path("catalog/", CatalogTreeView.as_view(), name="catalog-tree"),
    path("catalogue/import/", CatalogueImportView.as_view(), name="catalogue-import"),
    path("catalog/counts/", CatalogCountsView.as_view(), name="catalog-counts"),
]
