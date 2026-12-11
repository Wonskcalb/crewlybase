from django.contrib.auth.models import User
from django.db import models

from crewlybase.apps.festivals.models import Festival, FestivalTeam


class Announcement(models.Model):
    """A message pushed by the organizers to the volunteers of a festival.

    `team` narrows the audience to one team; null means everyone.
    `publish_at` lets an organizer schedule the message; null means right away.
    """

    festival = models.ForeignKey(
        Festival, on_delete=models.CASCADE, related_name="announcements"
    )
    team = models.ForeignKey(
        FestivalTeam,
        on_delete=models.CASCADE,
        related_name="announcements",
        null=True,
        blank=True,
    )
    author = models.ForeignKey(
        User, on_delete=models.CASCADE, related_name="announcements"
    )
    title = models.CharField(max_length=200)
    body = models.TextField()
    publish_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.title} ({self.festival.name})"


class AnnouncementRead(models.Model):
    announcement = models.ForeignKey(
        Announcement, on_delete=models.CASCADE, related_name="reads"
    )
    user = models.ForeignKey(
        User, on_delete=models.CASCADE, related_name="announcement_reads"
    )
    read_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"{self.user.email} read {self.announcement.title}"
