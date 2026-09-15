"""Soft-delete base used by every journalled model.

Undo has to be able to bring a row back with the pk it had. Recreating a
hard-deleted row with an explicit pk leaves the Postgres sequence behind (later
inserts then collide) and breaks every reference held in the meantime, so
nothing the journal tracks is ever physically deleted.

Rule of thumb: a model is tracked by the journal if and only if it inherits
from SoftDeleteModel.
"""

from django.db import models
from django.utils import timezone as dj_tz


class LiveManager(models.Manager):
    def get_queryset(self):
        return super().get_queryset().filter(deleted_at__isnull=True)


class SoftDeleteModel(models.Model):
    deleted_at = models.DateTimeField(null=True, blank=True, db_index=True)

    # `objects` is declared first so it becomes the default manager: related
    # lookups (shift.assignments, festival.teams, …) then skip deleted rows for
    # free. `all_objects` is what the journal and the admin reach for.
    objects = LiveManager()
    all_objects = models.Manager()

    class Meta:
        abstract = True
        # Without this, traversing a FK onto a soft-deleted row raises
        # DoesNotExist and undo can no longer rebuild anything. Children must
        # inherit this Meta — Django does not merge it in automatically.
        base_manager_name = "all_objects"

    def delete(self, *args, **kwargs):
        """Soft delete. Goes through save(), so the journal sees it."""
        self.deleted_at = dj_tz.now()
        self.save(update_fields=["deleted_at"])

    def hard_delete(self, *args, **kwargs):
        return super().delete(*args, **kwargs)
