import random
import string
from datetime import date
from typing import Literal

from django.contrib.auth.models import User
from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction

from crewlybase.apps.festivals.models import (
    Festival,
    FestivalBan,
    FestivalCoAdmin,
    FestivalSeries,
    FestivalStatus,
)

_TRANSITIONS: dict[str, list[str]] = {
    FestivalStatus.DRAFT: [FestivalStatus.OPEN],
    FestivalStatus.OPEN: [FestivalStatus.REVIEWING],
    FestivalStatus.REVIEWING: [FestivalStatus.CLOSED],
    FestivalStatus.CLOSED: [],
}

_CHARSET = string.digits + string.ascii_uppercase


def _generate_code() -> str:
    while True:
        code = (
            "".join(random.choices(_CHARSET, k=4))
            + "-"
            + "".join(random.choices(_CHARSET, k=3))
            + "-"
            + "".join(random.choices(_CHARSET, k=4))
        )
        if not Festival.objects.filter(access_code=code).exists():
            return code


def _validate_dates(start_date: date, end_date: date) -> None:
    if end_date < start_date:
        raise ValidationError({"end_date": "end_date must be on or after start_date."})


def is_festival_admin(user: User, festival: Festival) -> bool:
    if festival.organizer_id == user.pk:
        return True
    return FestivalCoAdmin.objects.filter(festival=festival, user=user).exists()


def create_festival(
    user: User,
    name: str,
    description: str,
    start_date: date,
    end_date: date,
    location: str,
) -> Festival:
    _validate_dates(start_date, end_date)
    with transaction.atomic():
        series = FestivalSeries.objects.create(name=name, organizer=user)
        festival = Festival.objects.create(
            organizer=user,
            series=series,
            name=name,
            description=description,
            start_date=start_date,
            end_date=end_date,
            location=location,
            access_code=_generate_code(),
        )
        account = user.account
        if not account.is_organizer:
            account.is_organizer = True
            account.save(update_fields=["is_organizer"])
    return festival


def transition_festival(festival: Festival, new_status: str) -> Festival:
    allowed = _TRANSITIONS.get(festival.status, [])
    if new_status not in allowed:
        raise ValidationError(
            {"status": f"Cannot transition from {festival.status} to {new_status}."}
        )
    festival.status = new_status
    festival.save(update_fields=["status"])
    return festival


def list_festivals(user: User):
    return Festival.objects.filter(organizer=user).order_by("-created_at")


def list_co_admin_festivals(user: User):
    return Festival.objects.filter(co_admins__user=user).order_by("-created_at")


class TeamMember:
    def __init__(
        self,
        user_id: int,
        first_name: str,
        last_name: str,
        location: str | None,
        role: Literal["ORGANIZER", "CO_ADMIN"],
        joined_at,
    ):
        self.user_id = user_id
        self.first_name = first_name
        self.last_name = last_name
        self.location = location
        self.role = role
        self.joined_at = joined_at


def get_festival_team(festival: Festival) -> list[TeamMember]:
    organizer = festival.organizer
    members: list[TeamMember] = [
        TeamMember(
            user_id=organizer.pk,
            first_name=organizer.first_name,
            last_name=organizer.last_name,
            location=organizer.account.location or None,
            role="ORGANIZER",
            joined_at=festival.created_at,
        )
    ]
    co_admins = (
        FestivalCoAdmin.objects.filter(festival=festival)
        .select_related("user__account")
        .order_by("joined_at")
    )
    for ca in co_admins:
        members.append(
            TeamMember(
                user_id=ca.user_id,
                first_name=ca.user.first_name,
                last_name=ca.user.last_name,
                location=ca.user.account.location or None,
                role="CO_ADMIN",
                joined_at=ca.joined_at,
            )
        )
    return members


def get_festival(user: User, festival_id: int) -> Festival | None:
    return Festival.objects.filter(organizer=user, pk=festival_id).first()


def update_festival(
    festival: Festival,
    name: str,
    description: str,
    start_date: date,
    end_date: date,
    location: str,
) -> Festival:
    if festival.status != FestivalStatus.DRAFT:
        raise ValidationError(
            {"status": "Festival can only be edited in DRAFT status."}
        )
    _validate_dates(start_date, end_date)
    festival.name = name
    festival.description = description
    festival.start_date = start_date
    festival.end_date = end_date
    festival.location = location
    festival.save()
    return festival


def delete_festival(festival: Festival) -> None:
    festival.delete()


def join_festival_as_admin(user: User, code: str) -> Festival:
    festival = Festival.objects.filter(access_code=code).first()
    if festival is None:
        raise ValidationError({"code": "Invalid access code."})
    if festival.organizer_id == user.pk:
        raise ValidationError(
            {"code": "You are already the organizer of this festival."}
        )
    try:
        FestivalCoAdmin.objects.create(festival=festival, user=user)
    except IntegrityError:
        raise ValidationError(
            {"code": "You already have admin access to this festival."}
        )
    return festival


def remove_co_admin(organizer: User, festival: Festival, user_id: int) -> None:
    if festival.organizer_id != organizer.pk:
        raise ValidationError({"festival": "Only the organizer can remove co-admins."})
    if user_id == organizer.pk:
        raise ValidationError({"user": "Cannot remove yourself as organizer."})
    deleted, _ = FestivalCoAdmin.objects.filter(
        festival=festival, user_id=user_id
    ).delete()
    if deleted == 0:
        raise ValidationError({"user": "This user is not a co-admin of this festival."})


def rotate_access_code(festival: Festival) -> Festival:
    festival.access_code = _generate_code()
    festival.save(update_fields=["access_code"])
    return festival


def transfer_ownership(
    organizer: User, festival: Festival, new_owner_id: int
) -> Festival:
    if festival.organizer_id != organizer.pk:
        raise ValidationError(
            {"festival": "Only the organizer can transfer ownership."}
        )
    co_admin_entry = FestivalCoAdmin.objects.filter(
        festival=festival, user_id=new_owner_id
    ).first()
    if co_admin_entry is None:
        raise ValidationError(
            {"user": "Target user is not a co-admin of this festival."}
        )
    with transaction.atomic():
        co_admin_entry.delete()
        FestivalCoAdmin.objects.create(festival=festival, user=organizer)
        festival.organizer_id = new_owner_id
        festival.save(update_fields=["organizer_id"])
    return festival


# ── Bans ──────────────────────────────────────────────────────────────────────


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
    if banned_user_id == festival.organizer_id:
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
