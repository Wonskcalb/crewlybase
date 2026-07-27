from django.contrib import admin
from django.contrib.auth.admin import UserAdmin as BaseUserAdmin
from django.contrib.auth.models import User

from crewlybase.apps.accounts.models import Account, Token


class AccountInline(admin.StackedInline):
    model = Account
    can_delete = False
    verbose_name_plural = "Account"
    fields = ("is_organizer",)


class UserAdmin(BaseUserAdmin):
    inlines = (AccountInline,)
    list_display = ("email", "first_name", "last_name", "is_staff", "is_organizer")

    def is_organizer(self, obj):
        return obj.account.is_organizer

    is_organizer.boolean = True
    is_organizer.short_description = "Organizer"


admin.site.unregister(User)
admin.site.register(User, UserAdmin)


@admin.register(Token)
class TokenAdmin(admin.ModelAdmin):
    list_display = ("token", "user", "created_at")
    readonly_fields = ("token", "created_at")
    raw_id_fields = ("user",)
