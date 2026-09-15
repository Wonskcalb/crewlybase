from django.contrib.auth.models import User
from django.core.serializers.json import DjangoJSONEncoder
from django.db import models

from crewlybase.apps.festivals.models import Festival, FestivalSeries


class JournalEntry(models.Model):
    """One undoable back-office action and the row changes it caused.

    Scope is either a festival or a series — a series rule belongs to no single
    edition. The stack shown for a festival is its own entries plus its series'.
    """

    festival = models.ForeignKey(
        Festival, on_delete=models.CASCADE, related_name="journal", null=True
    )
    series = models.ForeignKey(
        FestivalSeries, on_delete=models.CASCADE, related_name="journal", null=True
    )
    user = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, related_name="journal_entries"
    )
    label = models.CharField(max_length=200)
    # [{"model": "scheduling.shift", "pk": 12,
    #   "before": {"capacity": 2}, "after": {"capacity": 4}}]
    # Undo applies every `before`, redo every `after`. A creation is stored as
    # before={"deleted_at": <iso>} / after={"deleted_at": null}, so undoing it
    # is a soft delete like any other change — no special case downstream.
    rows = models.JSONField(encoder=DjangoJSONEncoder)
    undone = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name_plural = "journal entries"
        ordering = ["created_at", "id"]
        indexes = [models.Index(fields=["festival", "undone"])]

    def __str__(self):
        return f"{self.label} ({'undone' if self.undone else 'applied'})"
