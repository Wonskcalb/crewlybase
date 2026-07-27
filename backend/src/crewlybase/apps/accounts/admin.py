from django.contrib import admin
from django.contrib.auth.admin import UserAdmin as BaseUserAdmin
from django.contrib.auth.models import User
from django.utils import timezone as dj_tz

from crewlybase.apps.accounts.models import Account, Token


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
    search_fields = ("user__email", "user__first_name", "user__last_name", "location")
    readonly_fields = ("user", "created_at")

    def email(self, obj):
        return obj.user.email

    def first_name(self, obj):
        return obj.user.first_name

    def last_name(self, obj):
        return obj.user.last_name

    def age(self, obj):
        if obj.birth_date is None:
            return "-"
        today = dj_tz.now()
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


@admin.register(Token)
class TokenAdmin(admin.ModelAdmin):
    list_display = ("token", "user", "created_at")
    readonly_fields = ("token", "created_at")
    raw_id_fields = ("user",)
