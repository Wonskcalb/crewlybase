from django.contrib.auth.models import User
from django.db import models

from crewlybase.apps.festivals.models import Festival, FestivalTeam, FormQuestion
from crewlybase.softdelete import SoftDeleteModel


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
    teammate_preference = models.CharField(max_length=500, blank=True, default="")
    prior_accepted_count = models.PositiveIntegerField(default=0)
    applied_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["festival", "applicant"], name="unique_application"
            )
        ]

    def __str__(self):
        return f"Application({self.applicant.email} → {self.festival.name})"


class ApplicationTeamChoice(SoftDeleteModel):
    application = models.ForeignKey(
        Application, on_delete=models.CASCADE, related_name="team_choices"
    )
    team = models.ForeignKey(
        FestivalTeam, on_delete=models.CASCADE, related_name="applications"
    )
    order = models.PositiveIntegerField()

    class Meta(SoftDeleteModel.Meta):
        ordering = ["order"]
        constraints = [
            models.UniqueConstraint(
                fields=["application", "team"],
                name="unique_team_choice_per_application",
            )
        ]


class FormAnswer(SoftDeleteModel):
    application = models.ForeignKey(
        Application, on_delete=models.CASCADE, related_name="answers"
    )
    question = models.ForeignKey(
        FormQuestion, on_delete=models.CASCADE, related_name="answers"
    )
    answer = models.TextField(blank=True)

    class Meta(SoftDeleteModel.Meta):
        constraints = [
            models.UniqueConstraint(
                fields=["application", "question"],
                name="unique_answer_per_question",
            )
        ]
