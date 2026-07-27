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
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return self.name
