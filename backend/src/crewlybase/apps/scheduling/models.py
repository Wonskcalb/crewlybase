from django.db import models
from django.db.models import F, Q

from crewlybase.apps.festivals.models import Festival, FestivalTeam
from crewlybase.softdelete import SoftDeleteModel


class Shift(SoftDeleteModel):
    festival = models.ForeignKey(
        Festival, on_delete=models.CASCADE, related_name="shifts"
    )
    # Null = cross-team shift (briefing, staff meal).
    team = models.ForeignKey(
        FestivalTeam,
        on_delete=models.CASCADE,
        related_name="shifts",
        null=True,
        blank=True,
    )
    title = models.CharField(max_length=200, blank=True)
    start = models.DateTimeField()
    end = models.DateTimeField()
    capacity = models.PositiveIntegerField(default=1)
    location = models.CharField(max_length=200, blank=True)
    notes = models.TextField(blank=True)

    class Meta(SoftDeleteModel.Meta):
        ordering = ["start", "id"]
        constraints = [
            models.CheckConstraint(
                condition=Q(end__gt=F("start")), name="shift_end_after_start"
            )
        ]

    def __str__(self):
        label = self.title or (self.team.name if self.team_id else "Shift")
        return f"{label} — {self.start:%Y-%m-%d %H:%M}"


class Assignment(SoftDeleteModel):
    shift = models.ForeignKey(
        Shift, on_delete=models.CASCADE, related_name="assignments"
    )
    # Application, not User: carries the festival scope, ACCEPTED status,
    # team choices and ban state for free.
    application = models.ForeignKey(
        "applications.Application", on_delete=models.CASCADE, related_name="assignments"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    # The holder is giving this slot up; any eligible volunteer may take it.
    open_for_swap = models.BooleanField(default=False)

    class Meta(SoftDeleteModel.Meta):
        ordering = ["created_at", "id"]
        constraints = [
            # Soft-deleted rows keep occupying this slot on purpose: re-assigning
            # someone revives their old row, so the pk (and its journal history)
            # survives.
            models.UniqueConstraint(
                fields=["shift", "application"], name="unique_assignment_per_shift"
            )
        ]

    def __str__(self):
        return f"{self.application.applicant.email} → {self.shift}"
