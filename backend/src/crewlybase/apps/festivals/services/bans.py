from django.contrib.auth.models import User
from django.core.exceptions import ValidationError
from django.utils.translation import gettext_lazy as _

from crewlybase.apps.applications.models import Application, ApplicationStatus
from crewlybase.apps.festivals.models import (
    Festival,
    FestivalBan,
    FestivalSeries,
    FestivalStatus,
)
from crewlybase.apps.festivals.services.core import is_festival_admin
from crewlybase.apps.journal.services import journal
from crewlybase.apps.scheduling.models import Assignment


def _require_series(festival: Festival) -> FestivalSeries:
    if festival.series_id is None:
        raise ValidationError(
            {"festival": _("This festival has no series configured.")}
        )
    return festival.series  # type: ignore[return-value]


def list_festival_bans(festival: Festival):
    if festival.series_id is None:
        return FestivalBan.objects.none()
    return (
        FestivalBan.objects.filter(series_id=festival.series_id)
        .select_related("banned_user__account", "banned_by__account")
        .order_by("-created_at")
    )


def banned_user_ids_for_festival(festival: Festival) -> set[int]:
    if festival.series_id is None:
        return set()
    return set(
        FestivalBan.objects.filter(series_id=festival.series_id).values_list(
            "banned_user_id", flat=True
        )
    )


def _revoke_live_participation(series: FestivalSeries, banned_user_id: int) -> None:
    """A ban means out: drop the accepted status and the shifts, now.

    Only on editions that are not CLOSED — a past edition the person actually
    worked is history, and rewriting it would make the archive lie.

    Must run inside the caller's journal block so one undo puts everything back.
    """
    applications = Application.objects.filter(
        festival__series=series, applicant_id=banned_user_id
    ).exclude(festival__status=FestivalStatus.CLOSED)
    # Instance by instance: a queryset .delete() is a hard delete that emits no
    # signal, so the journal would record nothing and undo could not restore it.
    for assignment in Assignment.objects.filter(application__in=applications):
        assignment.delete()
    for application in applications.filter(status=ApplicationStatus.ACCEPTED):
        application.status = ApplicationStatus.REJECTED
        application.save(update_fields=["status"])


def ban_user(
    requesting_user: User, festival: Festival, banned_user_id: int, reason: str
) -> FestivalBan:
    if not is_festival_admin(requesting_user, festival):
        raise ValidationError(
            {"festival": _("You do not have access to this festival.")}
        )
    series = _require_series(festival)
    if banned_user_id == festival.series.organizer_id:
        raise ValidationError({"user": _("Cannot ban the festival organizer.")})
    # all_objects: a lifted ban still holds the unique (series, user) slot.
    existing = FestivalBan.all_objects.filter(
        series=series, banned_user_id=banned_user_id
    ).first()
    if existing is not None and existing.deleted_at is None:
        raise ValidationError(
            {"user": _("This user is already banned from this festival series.")}
        )
    with journal(requesting_user, "Banned a volunteer", festival=festival):
        _revoke_live_participation(series, banned_user_id)
        if existing is not None:
            existing.deleted_at = None
            existing.banned_by = requesting_user
            existing.reason = reason
            existing.save(update_fields=["deleted_at", "banned_by", "reason"])
            return existing
        return FestivalBan.objects.create(
            series=series,
            banned_user_id=banned_user_id,
            banned_by=requesting_user,
            reason=reason,
        )


def unban_user(requesting_user: User, festival: Festival, banned_user_id: int) -> None:
    if not is_festival_admin(requesting_user, festival):
        raise ValidationError(
            {"festival": _("You do not have access to this festival.")}
        )
    series = _require_series(festival)
    ban = FestivalBan.objects.filter(
        series=series, banned_user_id=banned_user_id
    ).first()
    if ban is None:
        raise ValidationError(
            {"user": _("This user is not banned from this festival series.")}
        )
    with journal(requesting_user, "Lifted a ban", festival=festival):
        # ponytail: lifting a ban restores nothing the ban revoked. Re-accepting
        # someone and putting them back on shifts is a deliberate admin act.
        ban.delete()
