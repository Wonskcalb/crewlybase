from django.contrib import admin

from crewlybase.apps.messaging.models import Announcement, AnnouncementRead


@admin.register(Announcement)
class AnnouncementAdmin(admin.ModelAdmin):
    list_display = ("title", "festival", "team", "author", "publish_at", "created_at")
    list_filter = ("festival",)
    search_fields = ("title", "body", "author__email")
    raw_id_fields = ("festival", "team", "author")


@admin.register(AnnouncementRead)
class AnnouncementReadAdmin(admin.ModelAdmin):
    list_display = ("announcement", "user", "read_at")
    raw_id_fields = ("announcement", "user")
