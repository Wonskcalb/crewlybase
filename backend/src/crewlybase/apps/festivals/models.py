import datetime

from django.contrib.auth.models import User
from django.db import models

from crewlybase.softdelete import SoftDeleteModel


class FestivalStatus(models.TextChoices):
    DRAFT = "DRAFT"
    OPEN = "OPEN"
    REVIEWING = "REVIEWING"
    CLOSED = "CLOSED"


class FestivalSeries(models.Model):
    name = models.CharField(max_length=200)
    organizer = models.ForeignKey(
        User, on_delete=models.CASCADE, related_name="festival_series"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name_plural = "festival series"
        constraints = [
            models.UniqueConstraint(
                fields=["name", "organizer"],
                name="unique_series_name_per_organizer",
            )
        ]

    def __str__(self):
        return self.name


class SeriesRule(SoftDeleteModel):
    """One opt-in automation for a series.

    Key/value rows instead of columns on FestivalSeries: a new rule needs no
    migration, and switching a rule off keeps `value`, so it can be switched back
    on without retyping it. Known keys live in services/rules.py.
    """

    series = models.ForeignKey(
        FestivalSeries, on_delete=models.CASCADE, related_name="rules"
    )
    key = models.CharField(max_length=50)
    enabled = models.BooleanField(default=True)
    value = models.JSONField(default=dict)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta(SoftDeleteModel.Meta):
        ordering = ["key"]
        constraints = [
            models.UniqueConstraint(
                fields=["series", "key"], name="unique_rule_per_series"
            )
        ]

    def __str__(self):
        state = "on" if self.enabled else "off"
        return f"{self.key} @ {self.series.name} ({state})"


class Festival(models.Model):
    series = models.ForeignKey(
        FestivalSeries,
        on_delete=models.CASCADE,
        related_name="editions",
    )
    name = models.CharField(max_length=200)
    description = models.TextField()
    start_date = models.DateField()
    end_date = models.DateField()
    location = models.CharField(max_length=200)
    status = models.CharField(
        max_length=10, choices=FestivalStatus, default=FestivalStatus.DRAFT
    )
    # Volunteers work outside the public dates (build-up, tear-down).
    # Null falls back to the public dates.
    ops_start_date = models.DateField(null=True, blank=True)
    ops_end_date = models.DateField(null=True, blank=True)
    access_code = models.CharField(max_length=13, unique=True, null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        permissions = [("rotate_festival_code", "Can rotate festival access code")]

    @property
    def ops_window(self) -> tuple[datetime.date, datetime.date]:
        return (
            self.ops_start_date or self.start_date,
            self.ops_end_date or self.end_date,
        )

    def __str__(self):
        return self.name


class FestivalBan(SoftDeleteModel):
    series = models.ForeignKey(
        FestivalSeries, on_delete=models.CASCADE, related_name="bans"
    )
    banned_user = models.ForeignKey(
        User, on_delete=models.CASCADE, related_name="festival_bans"
    )
    banned_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, related_name="bans_issued"
    )
    reason = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta(SoftDeleteModel.Meta):
        constraints = [
            models.UniqueConstraint(
                fields=["series", "banned_user"], name="unique_series_ban"
            )
        ]

    def __str__(self):
        return f"{self.banned_user.email} banned from {self.series.name}"


class FestivalTeam(SoftDeleteModel):
    festival = models.ForeignKey(
        Festival, on_delete=models.CASCADE, related_name="teams"
    )
    name = models.CharField(max_length=200)
    order = models.PositiveIntegerField(default=0)
    capacity = models.PositiveIntegerField(default=0)
    # Some teams need specific training; an admin can keep them off the
    # volunteer-to-volunteer swap board.
    swap_locked = models.BooleanField(default=False)

    class Meta(SoftDeleteModel.Meta):
        constraints = [
            models.UniqueConstraint(
                fields=["festival", "name"], name="unique_team_name_per_festival"
            )
        ]
        ordering = ["order"]

    def __str__(self):
        return f"{self.name} @ {self.festival.name}"


class QuestionType(models.TextChoices):
    SHORT_TEXT = "short_text", "Short text"
    LONG_TEXT = "long_text", "Long text"
    YES_NO = "yes_no", "Yes / No"
    SELECT = "select", "Single choice"
    MULTI_SELECT = "multi_select", "Multiple choice"


class FormQuestion(SoftDeleteModel):
    festival = models.ForeignKey(
        Festival, on_delete=models.CASCADE, related_name="questions"
    )
    text = models.CharField(max_length=500)
    type = models.CharField(
        max_length=20, choices=QuestionType.choices, default=QuestionType.SHORT_TEXT
    )
    choices = models.JSONField(default=list, blank=True)
    required = models.BooleanField(default=True)
    order = models.PositiveIntegerField(default=0)

    class Meta(SoftDeleteModel.Meta):
        ordering = ["order"]

    def __str__(self):
        return f"{self.text[:60]} ({self.festival.name})"


class TeamRequirement(SoftDeleteModel):
    """An answer a volunteer must have given to work this team.

    Reuses the application form as the skill registry: the organizer already
    asks "can you drive a forklift?", so the answer becomes the qualification
    rather than being re-declared somewhere else.
    """

    team = models.ForeignKey(
        FestivalTeam, on_delete=models.CASCADE, related_name="requirements"
    )
    question = models.ForeignKey(
        FormQuestion, on_delete=models.CASCADE, related_name="requirements"
    )
    # Answers that qualify, e.g. ["Yes"]. Matching: intersection of
    # answer.split(", ") and accepted is non-empty.
    accepted = models.JSONField(default=list)

    class Meta(SoftDeleteModel.Meta):
        constraints = [
            models.UniqueConstraint(
                fields=["team", "question"],
                name="unique_requirement_per_team_question",
            )
        ]

    def __str__(self):
        return f"{self.team.name} requires {self.question.text[:40]}"


class FestivalCoAdmin(SoftDeleteModel):
    festival = models.ForeignKey(
        Festival, on_delete=models.CASCADE, related_name="co_admins"
    )
    user = models.ForeignKey(
        User, on_delete=models.CASCADE, related_name="co_admin_festivals"
    )
    joined_at = models.DateTimeField(auto_now_add=True)

    class Meta(SoftDeleteModel.Meta):
        constraints = [
            models.UniqueConstraint(
                fields=["festival", "user"], name="unique_festival_co_admin"
            )
        ]

    def __str__(self):
        return f"{self.user.email} @ {self.festival.name}"
