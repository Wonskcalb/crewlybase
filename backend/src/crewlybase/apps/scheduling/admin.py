from django.contrib import admin

from crewlybase.apps.scheduling.models import Assignment, Shift


class AssignmentInline(admin.TabularInline):
    model = Assignment
    extra = 0
    raw_id_fields = ("application",)
    readonly_fields = ("created_at",)
    fields = ("application", "open_for_swap", "created_at")


@admin.register(Shift)
class ShiftAdmin(admin.ModelAdmin):
    list_display = ("__str__", "festival", "team", "start", "end", "filled")
    list_filter = ("festival", "team")
    search_fields = ("title", "location", "festival__name", "team__name")
    list_select_related = ("festival", "team")
    raw_id_fields = ("festival", "team")
    date_hierarchy = "start"
    inlines = (AssignmentInline,)

    def filled(self, obj):
        return f"{obj.assignments.count()}/{obj.capacity}"

    filled.short_description = "Filled"


@admin.register(Assignment)
class AssignmentAdmin(admin.ModelAdmin):
    list_display = ("application", "shift", "open_for_swap", "created_at")
    list_filter = ("shift__festival", "shift__team")
    search_fields = (
        "application__applicant__email",
        "application__applicant__first_name",
        "application__applicant__last_name",
    )
    list_select_related = ("application__applicant", "shift")
    raw_id_fields = ("shift", "application")
    readonly_fields = ("created_at",)
