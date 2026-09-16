from django import forms
from django.contrib import admin, messages
from django.db import IntegrityError
from django.shortcuts import get_object_or_404, redirect
from django.template.response import TemplateResponse
from django.urls import path, reverse

from crewlybase.apps.applications.models import ApplicationTeamChoice
from crewlybase.apps.festivals.models import (
    Festival,
    FestivalBan,
    FestivalCoAdmin,
    FestivalSeries,
    FestivalTeam,
    FormQuestion,
    SeriesRule,
    TeamRequirement,
)
from crewlybase.apps.festivals.services import (
    create_festival_edition,
    rotate_access_code,
)


class FestivalBanInline(admin.TabularInline):
    model = FestivalBan
    extra = 1
    raw_id_fields = ("banned_user",)
    readonly_fields = ("banned_by", "created_at")
    fields = ("banned_user", "reason", "banned_by", "created_at")


class FestivalEditionInline(admin.TabularInline):
    model = Festival
    extra = 0
    fields = ("name", "status", "start_date", "end_date")
    readonly_fields = ("name", "status", "start_date", "end_date")
    show_change_link = True
    can_delete = False
    verbose_name = "edition"
    verbose_name_plural = "editions"


class FestivalEditionAdminForm(forms.Form):
    name = forms.CharField(max_length=200)
    description = forms.CharField(widget=forms.Textarea(attrs={"rows": 4}))
    location = forms.CharField(max_length=200)
    start_date = forms.DateField(widget=forms.DateInput(attrs={"type": "date"}))
    end_date = forms.DateField(widget=forms.DateInput(attrs={"type": "date"}))


class SeriesRuleInline(admin.TabularInline):
    model = SeriesRule
    extra = 0
    fields = ("key", "enabled", "value", "updated_at")
    readonly_fields = ("updated_at",)


@admin.register(FestivalSeries)
class FestivalSeriesAdmin(admin.ModelAdmin):
    list_display = ("name", "organizer", "edition_count", "ban_count", "created_at")
    search_fields = ("name", "organizer__email")
    raw_id_fields = ("organizer",)
    readonly_fields = ("created_at",)
    inlines = (FestivalEditionInline, FestivalBanInline, SeriesRuleInline)

    def edition_count(self, obj):
        return obj.editions.count()

    def ban_count(self, obj):
        return obj.bans.count()

    edition_count.short_description = "Editions"
    ban_count.short_description = "Active bans"

    def get_urls(self):
        return [
            path(
                "<int:pk>/add-edition/",
                self.admin_site.admin_view(self._add_edition_view),
                name="festivals_festivalseries_add_edition",
            ),
        ] + super().get_urls()

    def change_view(self, request, object_id, form_url="", extra_context=None):
        extra_context = extra_context or {}
        extra_context["add_edition_url"] = reverse(
            "admin:festivals_festivalseries_add_edition", args=[object_id]
        )
        return super().change_view(request, object_id, form_url, extra_context)

    def _add_edition_view(self, request, pk):
        series = get_object_or_404(FestivalSeries, pk=pk)
        latest = series.editions.order_by("-start_date").first()

        if request.method == "POST":
            form = FestivalEditionAdminForm(request.POST)
            if form.is_valid():
                from django.core.exceptions import (
                    ValidationError as DjangoValidationError,
                )

                try:
                    festival = create_festival_edition(
                        organizer=series.organizer,
                        series_id=series.pk,
                        name=form.cleaned_data["name"],
                        description=form.cleaned_data["description"],
                        start_date=form.cleaned_data["start_date"],
                        end_date=form.cleaned_data["end_date"],
                        location=form.cleaned_data["location"],
                    )
                    messages.success(request, f"New edition '{festival.name}' created.")
                    return redirect(
                        reverse("admin:festivals_festival_change", args=[festival.pk])
                    )
                except DjangoValidationError as e:
                    form.add_error(None, str(e))
        else:
            initial = {
                "name": latest.name if latest else series.name,
                "description": latest.description if latest else "",
                "location": latest.location if latest else "",
            }
            form = FestivalEditionAdminForm(initial=initial)

        context = {
            **self.admin_site.each_context(request),
            "series": series,
            "latest": latest,
            "form": form,
            "title": f"Add edition — {series.name}",
            "opts": self.model._meta,
        }
        return TemplateResponse(request, "admin/festivals/add_edition.html", context)


class FormQuestionInline(admin.TabularInline):
    model = FormQuestion
    extra = 1
    fields = ("order", "text", "type", "required")
    ordering = ("order",)


class FestivalTeamInline(admin.TabularInline):
    model = FestivalTeam
    extra = 1
    fields = ("name", "order", "capacity")
    ordering = ("order",)


class TeamApplicationChoiceInline(admin.TabularInline):
    model = ApplicationTeamChoice
    extra = 0
    fields = ("preference_rank", "applicant_name", "app_status")
    readonly_fields = ("preference_rank", "applicant_name", "app_status")
    can_delete = False
    verbose_name = "applicant"
    verbose_name_plural = "applicants who chose this team"

    def get_queryset(self, request):
        return super().get_queryset(request).select_related("application__applicant")

    def preference_rank(self, obj):
        return f"#{(obj.order or 0) + 1}"

    preference_rank.short_description = "Rank"

    def applicant_name(self, obj):
        a = obj.application.applicant
        return f"{a.first_name} {a.last_name} ({a.email})"

    applicant_name.short_description = "Applicant"

    def app_status(self, obj):
        return obj.application.status

    app_status.short_description = "Status"


class TeamRequirementInline(admin.TabularInline):
    model = TeamRequirement
    extra = 1
    fields = ("question", "accepted")
    raw_id_fields = ("question",)


@admin.register(FestivalTeam)
class FestivalTeamAdmin(admin.ModelAdmin):
    list_display = (
        "name",
        "festival",
        "order",
        "capacity",
        "swap_locked",
        "applicant_count",
    )
    list_filter = ("festival__series", "festival__status", "swap_locked")
    search_fields = ("name", "festival__name", "festival__series__name")
    list_select_related = ("festival", "festival__series")
    raw_id_fields = ("festival",)
    ordering = ("festival", "order")
    inlines = (TeamRequirementInline, TeamApplicationChoiceInline)

    def applicant_count(self, obj):
        return obj.applications.count()

    applicant_count.short_description = "Applicants"


class FestivalCoAdminInline(admin.TabularInline):
    model = FestivalCoAdmin
    extra = 1
    raw_id_fields = ("user",)
    readonly_fields = ("joined_at",)
    fields = ("user", "joined_at")


@admin.register(Festival)
class FestivalAdmin(admin.ModelAdmin):
    list_display = (
        "name",
        "series_organizer",
        "location",
        "status",
        "start_date",
        "end_date",
        "created_at",
    )
    list_filter = ("status", "start_date", "end_date")
    search_fields = ("name", "location", "series__organizer__email")
    raw_id_fields = ("series",)

    def series_organizer(self, obj):
        return obj.series.organizer if obj.series_id else "-"

    series_organizer.short_description = "Organizer"
    series_organizer.admin_order_field = "series__organizer"
    date_hierarchy = "start_date"
    readonly_fields = ("created_at", "access_code")
    inlines = (
        FormQuestionInline,
        FestivalTeamInline,
        FestivalCoAdminInline,
    )

    def get_urls(self):
        return [
            path(
                "<int:pk>/rotate-code/",
                self.admin_site.admin_view(self._rotate_code_view),
                name="festivals_festival_rotate_code",
            ),
        ] + super().get_urls()

    def _rotate_code_view(self, request, pk):
        if not request.user.has_perm("festivals.rotate_festival_code"):
            messages.error(
                request, "You do not have permission to rotate access codes."
            )
            return redirect(reverse("admin:festivals_festival_change", args=[pk]))
        festival = get_object_or_404(Festival, pk=pk)
        rotate_access_code(festival)
        messages.success(request, f"Access code rotated for '{festival.name}'.")
        return redirect(reverse("admin:festivals_festival_change", args=[pk]))

    def change_view(self, request, object_id, form_url="", extra_context=None):
        extra_context = extra_context or {}
        extra_context["can_rotate_code"] = request.user.has_perm(
            "festivals.rotate_festival_code"
        )
        extra_context["rotate_code_url"] = reverse(
            "admin:festivals_festival_rotate_code", args=[object_id]
        )
        return super().change_view(request, object_id, form_url, extra_context)


@admin.register(FestivalCoAdmin)
class FestivalCoAdminAdmin(admin.ModelAdmin):
    list_display = ("user", "festival", "joined_at")
    list_filter = ("festival",)
    search_fields = (
        "user__email",
        "user__first_name",
        "user__last_name",
        "festival__name",
    )
    raw_id_fields = ("user", "festival")
    readonly_fields = ("joined_at",)

    def save_model(self, request, obj, form, change):
        try:
            super().save_model(request, obj, form, change)
        except IntegrityError:
            messages.error(
                request, f"{obj.user} is already a co-admin of {obj.festival}."
            )


@admin.register(FestivalBan)
class FestivalBanAdmin(admin.ModelAdmin):
    list_display = ("banned_user", "series", "banned_by", "created_at")
    list_filter = ("series",)
    search_fields = (
        "banned_user__email",
        "banned_user__first_name",
        "banned_user__last_name",
        "series__name",
    )
    raw_id_fields = ("banned_user", "banned_by", "series")
    readonly_fields = ("banned_by", "created_at")
