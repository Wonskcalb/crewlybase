from django.contrib import admin, messages
from django.db import IntegrityError
from django.shortcuts import get_object_or_404, redirect
from django.urls import path, reverse

from crewlybase.apps.festivals.models import Festival, FestivalCoAdmin
from crewlybase.apps.festivals.services import rotate_access_code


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
        "organizer",
        "location",
        "status",
        "start_date",
        "end_date",
        "created_at",
    )
    list_filter = ("status", "start_date", "end_date")
    search_fields = ("name", "location", "organizer__email")
    raw_id_fields = ("organizer",)
    date_hierarchy = "start_date"
    readonly_fields = ("created_at", "access_code")
    inlines = (FestivalCoAdminInline,)
    change_form_template = "admin/festivals/festival/change_form.html"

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
