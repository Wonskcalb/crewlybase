from django.db import models
from django.db.models import F, Q

from crewlybase.apps.festivals.models import Festival, FestivalTeam


class Shift(models.Model):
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

    class Meta:
        ordering = ["start", "id"]
        constraints = [
            models.CheckConstraint(
                condition=Q(end__gt=F("start")), name="shift_end_after_start"
            )
        ]

    def __str__(self):
        label = self.title or (self.team.name if self.team_id else "Shift")
        return f"{label} — {self.start:%Y-%m-%d %H:%M}"
