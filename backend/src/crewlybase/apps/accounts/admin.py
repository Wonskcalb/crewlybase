from django.contrib import admin, messages
from django.contrib.auth.admin import UserAdmin as BaseUserAdmin
from django.contrib.auth.models import User
from django.db import IntegrityError
from django.shortcuts import redirect, render
from django.urls import path, reverse
from django.utils import timezone as dj_tz

from crewlybase.apps.accounts.models import Account, SolvedCaptcha, Token


class AccountInline(admin.StackedInline):
    model = Account
    can_delete = False
    verbose_name_plural = "Account"
    fields = ("is_organizer", "birth_date", "location")


class UserAdmin(BaseUserAdmin):
    inlines = (AccountInline,)
    list_display = (
        "email",
        "first_name",
        "last_name",
        "location",
        "is_staff",
        "is_organizer",
    )

    def is_organizer(self, obj):
        return obj.account.is_organizer

    def location(self, obj):
        return obj.account.location

    is_organizer.boolean = True
    is_organizer.short_description = "Organizer"
    location.short_description = "Location"


admin.site.unregister(User)
admin.site.register(User, UserAdmin)


@admin.register(Account)
class AccountAdmin(admin.ModelAdmin):
    list_display = (
        "email",
        "first_name",
        "last_name",
        "age",
        "location",
        "is_organizer",
        "created_at",
    )
    list_filter = ("is_organizer",)
    search_fields = (
        "user__email",
        "user__first_name",
        "user__last_name",
        "location",
    )
    readonly_fields = ("user", "created_at")
    actions = ("add_as_co_admin",)

    # ── Computed columns ───────────────────────────────────────────────────────

    def email(self, obj):
        return obj.user.email

    def first_name(self, obj):
        return obj.user.first_name

    def last_name(self, obj):
        return obj.user.last_name

    def age(self, obj):
        if obj.birth_date is None:
            return "-"
        today = dj_tz.now().date()
        return (
            today.year
            - obj.birth_date.year
            - ((today.month, today.day) < (obj.birth_date.month, obj.birth_date.day))
        )

    email.short_description = "Email"
    email.admin_order_field = "user__email"
    first_name.short_description = "First name"
    first_name.admin_order_field = "user__first_name"
    last_name.short_description = "Last name"
    last_name.admin_order_field = "user__last_name"
    age.short_description = "Age"
    age.admin_order_field = "birth_date"

    # ── Co-admin action ────────────────────────────────────────────────────────

    def get_urls(self):
        return [
            path(
                "add-co-admin/",
                self.admin_site.admin_view(self._add_co_admin_view),
                name="accounts_account_add_co_admin",
            ),
        ] + super().get_urls()

    def add_as_co_admin(self, request, queryset):
        user_ids = ",".join(str(a.user_id) for a in queryset)
        url = reverse("admin:accounts_account_add_co_admin")
        return redirect(f"{url}?users={user_ids}")

    add_as_co_admin.short_description = "Add selected users as co-admin to a festival"

    def _add_co_admin_view(self, request):
        from crewlybase.apps.festivals.models import Festival, FestivalCoAdmin

        raw = request.GET.get("users", request.POST.get("user_ids", ""))
        user_ids = [int(i) for i in raw.split(",") if i.strip().isdigit()]
        users = User.objects.filter(pk__in=user_ids)

        if request.method == "POST":
            festival_id = request.POST.get("festival_id")
            try:
                festival = Festival.objects.get(pk=festival_id)
            except Festival.DoesNotExist:
                messages.error(request, "Festival not found.")
                return redirect(reverse("admin:accounts_account_changelist"))

            added = 0
            skipped = 0
            for user in users:
                try:
                    FestivalCoAdmin.objects.create(festival=festival, user=user)
                    added += 1
                except IntegrityError:
                    skipped += 1

            msg = f"Added {added} co-admin(s) to '{festival.name}'."
            if skipped:
                msg += f" {skipped} skipped (already co-admin)."
            messages.success(request, msg)
            return redirect(reverse("admin:accounts_account_changelist"))

        festivals = Festival.objects.all().select_related("organizer").order_by("name")
        context = {
            **self.admin_site.each_context(request),
            "title": "Add as co-admin",
            "users": users,
            "festivals": festivals,
            "user_ids": ",".join(str(i) for i in user_ids),
        }
        return render(request, "admin/festivals/add_co_admin.html", context)


@admin.register(Token)
class TokenAdmin(admin.ModelAdmin):
    list_display = ("token", "user", "created_at")
    readonly_fields = ("token", "created_at")
    raw_id_fields = ("user",)


@admin.register(SolvedCaptcha)
class SolvedCaptchaAdmin(admin.ModelAdmin):
    list_display = ("challenge", "created_at")
    readonly_fields = ("challenge", "created_at")
