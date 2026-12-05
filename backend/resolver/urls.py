"""
URL configuration for resolver project.
"""

from django.urls import path, include

urlpatterns = [
    path("api/v1/", include("resolver.api_urls")),
]
