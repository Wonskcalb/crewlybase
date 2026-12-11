from django.conf import settings
from django.contrib import admin
from django.db import connection
from django.db.utils import OperationalError
from django.http import JsonResponse
from django.urls import path
from ninja import NinjaAPI

from crewlybase.apps.accounts.api import router as auth_router
from crewlybase.apps.applications.api import router as applications_router
from crewlybase.apps.festivals.api import router as festivals_router
from crewlybase.apps.journal.api import router as journal_router
from crewlybase.apps.messaging.api import router as messaging_router
from crewlybase.apps.scheduling.api import my_router as my_schedule_router
from crewlybase.apps.scheduling.api import router as scheduling_router

api = NinjaAPI(title="Crewlybase API", version="1.0.0")
api.add_router("/auth", auth_router)
api.add_router("/festivals", festivals_router)
api.add_router("/festivals", scheduling_router)
api.add_router("/festivals", journal_router)
api.add_router("/festivals", messaging_router)
api.add_router("/applications", applications_router)
api.add_router("/my-schedule", my_schedule_router)

if settings.DEBUG:
    from crewlybase.apps.accounts.dev_api import router as dev_router

    api.add_router("/dev", dev_router)


def health(request):
    # No auth: kubelet probes can't carry credentials. A real DB round-trip
    # (not just a 200) is what makes this "alive" rather than "process up".
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
    except OperationalError:
        return JsonResponse({"status": "error"}, status=503)
    return JsonResponse({"status": "ok"})


urlpatterns = [
    path("health/", health),
    path("admin/", admin.site.urls),
    path("api/", api.urls),
]
