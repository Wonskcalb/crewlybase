from django.contrib import admin
from django.utils.html import format_html, mark_safe

from crewlybase.apps.applications.models import (
    Application,
    ApplicationStatus,
    ApplicationTeamChoice,
    Availability,
)


class ApplicationTeamChoiceInline(admin.TabularInline):
    model = ApplicationTeamChoice
    extra = 0
    fields = ("order", "team")
    ordering = ("order",)
    readonly_fields = ("order", "team")
    can_delete = False


class AvailabilityInline(admin.TabularInline):
    model = Availability
    extra = 1
    fields = ("start", "end")
    ordering = ("start",)


@admin.register(Application)
class ApplicationAdmin(admin.ModelAdmin):
    list_display = (
        "applicant_name",
        "festival",
        "status",
        "teams_display",
        "prior_editions",
        "applied_at",
    )
    list_filter = ("status", "festival__status", "festival__series")
    search_fields = (
        "applicant__email",
        "applicant__first_name",
        "applicant__last_name",
        "festival__name",
    )
    raw_id_fields = ("applicant", "festival")
    readonly_fields = (
        "applicant",
        "festival",
        "applied_at",
        "teammate_preference",
        "prior_editions",
        "answers_display",
    )
    fields = (
        "applicant",
        "festival",
        "status",
        "max_shifts",
        "applied_at",
        "teammate_preference",
        "prior_editions",
        "answers_display",
    )
    inlines = (ApplicationTeamChoiceInline, AvailabilityInline)
    ordering = ("-applied_at",)
    date_hierarchy = "applied_at"
    list_select_related = ("applicant", "festival")
    actions = ("accept_applications", "reject_applications")

    def prior_editions(self, obj):
        """Counted live — see applications.services.prior_accepted_counts."""
        return (
            Application.objects.filter(
                applicant_id=obj.applicant_id,
                festival__series_id=obj.festival.series_id,
                status=ApplicationStatus.ACCEPTED,
            )
            .exclude(festival_id=obj.festival_id)
            .count()
        )

    prior_editions.short_description = "Prior editions"

    def applicant_name(self, obj):
        return f"{obj.applicant.first_name} {obj.applicant.last_name} ({obj.applicant.email})"

    applicant_name.short_description = "Applicant"
    applicant_name.admin_order_field = "applicant__last_name"

    def teams_display(self, obj):
        choices = obj.team_choices.select_related("team").order_by("order")
        return (
            ", ".join(f"{i + 1}. {tc.team.name}" for i, tc in enumerate(choices)) or "—"
        )

    teams_display.short_description = "Team preferences"

    def answers_display(self, obj):
        answers = obj.answers.select_related("question").order_by("question__order")
        if not answers.exists():
            return "—"
        rows = "".join(
            f"<dt style='font-weight:600;margin-top:10px'>{a.question.text}</dt>"
            f"<dd style='margin-left:0;color:#374151'>{a.answer or '<em>No answer</em>'}</dd>"
            for a in answers
        )
        return format_html("<dl style='margin:0'>{}</dl>", mark_safe(rows))

    answers_display.short_description = "Form answers"

    def accept_applications(self, request, queryset):
        updated = queryset.filter(status=ApplicationStatus.PENDING).update(
            status=ApplicationStatus.ACCEPTED
        )
        self.message_user(request, f"{updated} application(s) accepted.")

    accept_applications.short_description = "Accept selected (pending only)"

    def reject_applications(self, request, queryset):
        updated = queryset.filter(status=ApplicationStatus.PENDING).update(
            status=ApplicationStatus.REJECTED
        )
        self.message_user(request, f"{updated} application(s) rejected.")

    reject_applications.short_description = "Reject selected (pending only)"
