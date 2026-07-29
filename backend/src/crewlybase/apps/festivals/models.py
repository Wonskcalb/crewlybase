from django.contrib.auth.models import User
from django.db import models


class FestivalStatus(models.TextChoices):
    DRAFT = "DRAFT"
    OPEN = "OPEN"
    REVIEWING = "REVIEWING"
    CLOSED = "CLOSED"


class Festival(models.Model):
    organizer = models.ForeignKey(
        User, on_delete=models.CASCADE, related_name="festivals"
    )
    name = models.CharField(max_length=200)
    description = models.TextField()
    start_date = models.DateField()
    end_date = models.DateField()
    location = models.CharField(max_length=200)
    status = models.CharField(
        max_length=10, choices=FestivalStatus, default=FestivalStatus.DRAFT
    )
    access_code = models.CharField(max_length=13, unique=True, null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        permissions = [("rotate_festival_code", "Can rotate festival access code")]

    def __str__(self):
        return self.name


class FestivalCoAdmin(models.Model):
    festival = models.ForeignKey(
        Festival, on_delete=models.CASCADE, related_name="co_admins"
    )
    user = models.ForeignKey(
        User, on_delete=models.CASCADE, related_name="co_admin_festivals"
    )
    joined_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["festival", "user"], name="unique_festival_co_admin"
            )
        ]

    def __str__(self):
        return f"{self.user.email} @ {self.festival.name}"
