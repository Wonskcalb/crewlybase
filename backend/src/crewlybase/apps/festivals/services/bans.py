from django.contrib.auth.models import User
from django.core.exceptions import ValidationError
from django.db import IntegrityError

from crewlybase.apps.festivals.models import Festival, FestivalBan, FestivalSeries
from crewlybase.apps.festivals.services.core import is_festival_admin


def _require_series(festival: Festival) -> FestivalSeries:
    if festival.series_id is None:
        raise ValidationError({"festival": "This festival has no series configured."})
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


def ban_user(
    requesting_user: User, festival: Festival, banned_user_id: int, reason: str
) -> FestivalBan:
    if not is_festival_admin(requesting_user, festival):
        raise ValidationError({"festival": "You do not have access to this festival."})
    series = _require_series(festival)
    if banned_user_id == festival.series.organizer_id:
        raise ValidationError({"user": "Cannot ban the festival organizer."})
    try:
        return FestivalBan.objects.create(
            series=series,
            banned_user_id=banned_user_id,
            banned_by=requesting_user,
            reason=reason,
        )
    except IntegrityError:
        raise ValidationError(
            {"user": "This user is already banned from this festival series."}
        )


def unban_user(requesting_user: User, festival: Festival, banned_user_id: int) -> None:
    if not is_festival_admin(requesting_user, festival):
        raise ValidationError({"festival": "You do not have access to this festival."})
    series = _require_series(festival)
    deleted, _ = FestivalBan.objects.filter(
        series=series, banned_user_id=banned_user_id
    ).delete()
    if deleted == 0:
        raise ValidationError(
            {"user": "This user is not banned from this festival series."}
        )
