"""Campus, catalogue, facility and priority routes, included by resolver/api_urls.py under /api/v1/.

The viewsets sit on a router; `catalog/`, the catalogue's import and
counts, and the facility types are views of their own, so they are paths.
"""

from django.urls import path
from rest_framework.routers import SimpleRouter

from apps.org.views import (
    CampusViewSet,
    CatalogTreeView,
    CatalogCountsView,
    CatalogueImportView,
    FacilityTypeViewSet,
    FacilityViewSet,
    PriorityViewSet,
    ServiceItemViewSet,
    TradeViewSet,
)

router = SimpleRouter()
router.register("campuses", CampusViewSet, basename="campus")
router.register("trades", TradeViewSet, basename="trade")
router.register("service-items", ServiceItemViewSet, basename="serviceitem")
router.register("priorities", PriorityViewSet, basename="priority")
router.register("facilities", FacilityViewSet, basename="facility")

urlpatterns = router.urls + [
    path("catalog/", CatalogTreeView.as_view(), name="catalog-tree"),
    path("catalogue/import/", CatalogueImportView.as_view(), name="catalogue-import"),
    path("catalog/counts/", CatalogCountsView.as_view(), name="catalog-counts"),
    # List only: nothing fetches a facility type by id.
    path("facility-types/", FacilityTypeViewSet.as_view({"get": "list"}), name="facilitytype-list"),
]
