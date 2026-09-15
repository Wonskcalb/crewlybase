import json

from django.contrib import admin

from crewlybase.apps.journal.models import JournalEntry


@admin.register(JournalEntry)
class JournalEntryAdmin(admin.ModelAdmin):
    list_display = ("label", "festival", "series", "user", "undone", "created_at")
    list_filter = ("undone", "festival")
    search_fields = ("label", "user__email", "festival__name")
    raw_id_fields = ("festival", "series", "user")
    date_hierarchy = "created_at"
    readonly_fields = (
        "label",
        "rows_pretty",
        "created_at",
        "user",
        "festival",
        "series",
    )
    exclude = ("rows",)

    def rows_pretty(self, obj):
        return json.dumps(obj.rows, indent=2, ensure_ascii=False)

    rows_pretty.short_description = "Rows"

    def has_add_permission(self, request):
        return False
