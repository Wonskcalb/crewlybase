"""Change journal — capture, undo, redo.

A service opens `with journal(...)` at its entry point and states *what* it is
doing; capturing *which rows changed* happens by signal. That split is
deliberate: the label needs a human, the row diff does not, and a service added
six months from now cannot silently escape the stack.

Nothing tracked is ever hard-deleted — see crewlybase.softdelete.
"""

from contextlib import contextmanager
from contextvars import ContextVar

from django.apps import apps
from django.contrib.auth.models import User
from django.core.exceptions import ValidationError
from django.db import transaction
from django.db.models import Q
from django.db.models.signals import post_save, pre_delete, pre_save
from django.utils import timezone as dj_tz
from django.utils.translation import gettext_lazy as _

from crewlybase.apps.festivals.models import Festival, FestivalStatus
from crewlybase.apps.journal.models import JournalEntry

# Fully tracked: creation, edit and deletion are all undoable. A model belongs
# here if and only if it inherits SoftDeleteModel — undo restores a row under
# the pk it had, which a hard delete makes impossible.
TRACKED = {
    "applications.applicationteamchoice",
    "applications.availability",
    "applications.formanswer",
    "festivals.festivalban",
    "festivals.festivalcoadmin",
    "festivals.festivalteam",
    "festivals.formquestion",
    "festivals.seriesrule",
    "festivals.teamrequirement",
    "scheduling.assignment",
    "scheduling.shift",
}

# Edits are undoable, creation and deletion are not. These rows are never
# created or removed by a back-office action — only their fields change — so
# they buy nothing from soft delete and would cost a cascade across most of the
# schema. Deleting a whole festival stays a deliberate, hard, confirmed act.
TRACKED_UPDATES = {
    "applications.application",  # accept / reject
    "festivals.festival",  # name, dates, status, ops window, access code
}

# Deliberately outside the stack, with the reason.
EXEMPT = {
    "accounts.account": "profile data owned by the user, not a back-office action",
    "accounts.token": "auth plumbing, rotated on every login",
    "accounts.solvedcaptcha": "transient anti-replay record, not a user action",
    "festivals.festivalseries": "no endpoint mutates a series row itself",
    "journal.journalentry": "the stack cannot undo itself",
    "messaging.announcement": "an email already sent cannot be unsent",
    "messaging.announcementread": "read receipts belong to the volunteer",
}

_WATCHED = TRACKED | TRACKED_UPDATES

MAX_ENTRIES = 200
"""# ponytail: fixed cap. Make it configurable when someone actually asks."""


# ── Capture ───────────────────────────────────────────────────────────────────


class _Collector:
    def __init__(self):
        self.originals: dict[int, dict | None] = {}
        self.rows: dict[tuple[str, int], dict] = {}


_active: ContextVar[_Collector | None] = ContextVar("journal_collector", default=None)


def _tracked_fields(model) -> list[str]:
    """Concrete columns worth restoring — pk and auto timestamps excluded."""
    return [
        f.attname
        for f in model._meta.concrete_fields
        if not f.primary_key
        and not getattr(f, "auto_now", False)
        and not getattr(f, "auto_now_add", False)
    ]


def _db_state(model, pk) -> dict | None:
    """Row as it stands in the database, deleted or not.

    _base_manager rather than objects: on a SoftDeleteModel that resolves to
    all_objects (see Meta.base_manager_name), and on an update-only model it is
    just the plain manager. One accessor, both tiers.
    """
    if pk is None:
        return None
    return model._base_manager.filter(pk=pk).values(*_tracked_fields(model)).first()


def _on_pre_save(sender, instance, **kwargs):
    collector = _active.get()
    if collector is None or sender._meta.label_lower not in _WATCHED:
        return
    collector.originals[id(instance)] = _db_state(sender, instance.pk)


def _on_post_save(sender, instance, **kwargs):
    collector = _active.get()
    label = sender._meta.label_lower
    if collector is None or label not in _WATCHED:
        return

    before = collector.originals.pop(id(instance), None)
    if before is None:
        if label in TRACKED_UPDATES:
            return  # no deleted_at to flip — creation is not undoable here
        # New row. Undo soft-deletes it, redo brings it back — same shape as
        # every other change, so nothing downstream needs a special case.
        back, forward = {"deleted_at": dj_tz.now()}, {"deleted_at": None}
    else:
        after = {name: getattr(instance, name) for name in _tracked_fields(sender)}
        forward = {k: v for k, v in after.items() if before[k] != v}
        if not forward:
            return
        back = {k: before[k] for k in forward}

    row = collector.rows.setdefault((label, instance.pk), {"before": {}, "after": {}})
    # A row saved twice in one action keeps its earliest before and latest after.
    for key, value in back.items():
        row["before"].setdefault(key, value)
    row["after"].update(forward)


def _on_pre_delete(sender, instance, **kwargs):
    """Hard-deleting a tracked row inside an action would strand its undo."""
    if _active.get() is None or sender._meta.label_lower not in TRACKED:
        return
    raise RuntimeError(
        f"{sender._meta.label} pk={instance.pk} was hard-deleted inside a "
        "journalled action; undo could not restore it. Call .delete() on the "
        "instance for a soft delete, or hard_delete() outside the journal."
    )


pre_save.connect(_on_pre_save, dispatch_uid="journal.pre_save")
post_save.connect(_on_post_save, dispatch_uid="journal.post_save")
pre_delete.connect(_on_pre_delete, dispatch_uid="journal.pre_delete")


# ── Recording ─────────────────────────────────────────────────────────────────


def _stack_q(festival: Festival | None, series=None) -> Q:
    """Entries a festival's undo stack shows — its own, plus its series'."""
    if festival is not None:
        return Q(festival=festival) | Q(series_id=festival.series_id)
    return Q(series=series) | Q(festival__series=series)


def _record(user, label, festival, series, collector) -> JournalEntry | None:
    rows = [
        {"model": model, "pk": pk, "before": c["before"], "after": c["after"]}
        for (model, pk), c in collector.rows.items()
    ]
    if not rows:
        return None
    scope = _stack_q(festival, series)
    # Any new action invalidates the redo branch, so the undone entries always
    # form a contiguous suffix — which is what makes "oldest undone" the right
    # redo target below.
    JournalEntry.objects.filter(scope, undone=True).delete()
    entry = JournalEntry.objects.create(
        festival=festival, series=series, user=user, label=label, rows=rows
    )
    stale = list(
        JournalEntry.objects.filter(scope)
        .order_by("-created_at", "-id")
        .values_list("pk", flat=True)[MAX_ENTRIES:]
    )
    if stale:
        JournalEntry.objects.filter(pk__in=stale).delete()
    return entry


@contextmanager
def journal(user: User | None, label: str, *, festival=None, series=None):
    """Record every tracked row saved inside as one undoable entry.

    Re-entrant: a nested call joins the outer entry rather than opening its own,
    so one user action stays one undo step however many services it crosses.
    """
    if _active.get() is not None:
        yield
        return
    collector = _Collector()
    token = _active.set(collector)
    try:
        with transaction.atomic():
            yield
            _record(user, label, festival, series, collector)
    finally:
        _active.reset(token)


# ── Undo / redo ───────────────────────────────────────────────────────────────


def _check_admin(user: User, festival: Festival) -> None:
    # Local import: festivals services will import this module once their own
    # mutations are journalled.
    from crewlybase.apps.festivals.services import is_festival_admin

    if not is_festival_admin(user, festival):
        raise ValidationError({"festival": _("You are not an admin of this festival.")})
    if festival.status == FestivalStatus.CLOSED:
        raise ValidationError({"festival": _("This festival is closed.")})


def _apply(entry: JournalEntry, side: str) -> None:
    for row in entry.rows:
        if row[side]:
            model = apps.get_model(row["model"])
            # update() rather than save(): it emits no signals, so replaying
            # history never records history of its own.
            model._base_manager.filter(pk=row["pk"]).update(**row[side])


def undo(user: User, festival: Festival) -> JournalEntry:
    entry = (
        JournalEntry.objects.filter(_stack_q(festival), undone=False)
        .order_by("-created_at", "-id")
        .first()
    )
    if entry is None:
        raise ValidationError({"undo": _("Nothing left to undo.")})
    _check_admin(user, festival)
    with transaction.atomic():
        _apply(entry, "before")
        entry.undone = True
        entry.save(update_fields=["undone"])
    return entry


def redo(user: User, festival: Festival) -> JournalEntry:
    entry = (
        JournalEntry.objects.filter(_stack_q(festival), undone=True)
        .order_by("created_at", "id")
        .first()
    )
    if entry is None:
        raise ValidationError({"redo": _("Nothing to redo.")})
    _check_admin(user, festival)
    with transaction.atomic():
        _apply(entry, "after")
        entry.undone = False
        entry.save(update_fields=["undone"])
    return entry


def stack_state(user: User, festival: Festival) -> dict:
    _check_admin(user, festival)
    entries = JournalEntry.objects.filter(_stack_q(festival))
    applied = entries.filter(undone=False).order_by("-created_at", "-id").first()
    undone = entries.filter(undone=True).order_by("created_at", "id").first()
    return {
        "can_undo": applied is not None,
        "undo_label": applied.label if applied else None,
        "can_redo": undone is not None,
        "redo_label": undone.label if undone else None,
    }


def classified_models() -> tuple[set[str], set[str]]:
    """(every project model label, every label this module accounts for).

    Used by the drift test so a model added later cannot quietly sit outside
    the stack without someone deciding it should.
    """
    project = {
        m._meta.label_lower
        for m in apps.get_models()
        if m._meta.app_config.name.startswith("crewlybase.apps.")
    }
    return project, _WATCHED | set(EXEMPT)
