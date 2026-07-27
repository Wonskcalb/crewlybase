from django.contrib import admin

from crewlybase.apps.festivals.models import Festival


@admin.register(Festival)
class FestivalAdmin(admin.ModelAdmin):
    list_display = (
        "name",
        "organizer",
        "location",
        "status",
        "start_date",
        "end_date",
        "created_at",
    )
    list_filter = ("status", "start_date", "end_date")
    search_fields = ("name", "location", "organizer__email")
    readonly_fields = ("created_at",)
    raw_id_fields = ("organizer",)
    date_hierarchy = "start_date"
