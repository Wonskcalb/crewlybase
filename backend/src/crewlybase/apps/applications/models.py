from django.contrib.auth.models import User
from django.db import models

from crewlybase.apps.festivals.models import Festival


class ApplicationStatus(models.TextChoices):
    PENDING = "PENDING"
    ACCEPTED = "ACCEPTED"
    REJECTED = "REJECTED"
    WITHDRAWN = "WITHDRAWN"


class Application(models.Model):
    festival = models.ForeignKey(
        Festival, on_delete=models.CASCADE, related_name="applications"
    )
    applicant = models.ForeignKey(
        User, on_delete=models.CASCADE, related_name="applications"
    )
    status = models.CharField(
        max_length=10, choices=ApplicationStatus, default=ApplicationStatus.PENDING
    )
    applied_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["festival", "applicant"], name="unique_application"
            )
        ]

    def __str__(self):
        return f"Application({self.applicant.email} → {self.festival.name})"
