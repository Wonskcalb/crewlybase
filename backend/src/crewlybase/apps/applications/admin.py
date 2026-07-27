from django.contrib import admin

from crewlybase.apps.applications.models import Application


@admin.register(Application)
class ApplicationAdmin(admin.ModelAdmin):
    list_display = ("applicant", "festival", "applied_at")
    list_filter = ("festival",)
    raw_id_fields = ("applicant", "festival")
