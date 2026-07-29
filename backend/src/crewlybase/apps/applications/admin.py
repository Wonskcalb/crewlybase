from django.contrib import admin

from crewlybase.apps.applications.models import Application, ApplicationTeamChoice


class ApplicationTeamChoiceInline(admin.TabularInline):
    model = ApplicationTeamChoice
    extra = 0
    fields = ("team", "order")
    ordering = ("order",)
    raw_id_fields = ("team",)
    readonly_fields = ("team",)
    can_delete = False


@admin.register(Application)
class ApplicationAdmin(admin.ModelAdmin):
    list_display = ("applicant", "festival", "status", "applied_at")
    list_filter = ("status", "festival")
    search_fields = (
        "applicant__email",
        "applicant__first_name",
        "applicant__last_name",
        "festival__name",
    )
    raw_id_fields = ("applicant", "festival")
    readonly_fields = ("teammate_preference",)
    inlines = (ApplicationTeamChoiceInline,)
