from django.contrib import admin
from django.urls import path
from ninja import NinjaAPI

from crewlybase.apps.accounts.api import router as auth_router
from crewlybase.apps.applications.api import router as applications_router
from crewlybase.apps.festivals.api import router as festivals_router

api = NinjaAPI(title="Crewlybase API", version="1.0.0")
api.add_router("/auth", auth_router)
api.add_router("/festivals", festivals_router)
api.add_router("/applications", applications_router)

urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/", api.urls),
]
