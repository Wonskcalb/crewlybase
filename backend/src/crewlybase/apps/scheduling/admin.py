from django.contrib import admin

from crewlybase.apps.scheduling.models import Shift


@admin.register(Shift)
class ShiftAdmin(admin.ModelAdmin):
    list_display = ("__str__", "festival", "team", "start", "end", "capacity")
    list_filter = ("festival", "team")
    search_fields = ("title", "location", "festival__name", "team__name")
    list_select_related = ("festival", "team")
    raw_id_fields = ("festival", "team")
    date_hierarchy = "start"
