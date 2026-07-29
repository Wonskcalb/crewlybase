import random
import string
from datetime import date

from django.contrib.auth.models import User
from django.core.exceptions import ValidationError
from django.db import transaction

from crewlybase.apps.festivals.models import (
    Festival,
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


def list_festivals(user: User):
    return Festival.objects.filter(organizer=user).order_by("-created_at")


def list_co_admin_festivals(user: User):
    return Festival.objects.filter(co_admins__user=user).order_by("-created_at")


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


def transition_festival(festival: Festival, new_status: str) -> Festival:
    allowed = _TRANSITIONS.get(festival.status, [])
    if new_status not in allowed:
        raise ValidationError(
            {"status": f"Cannot transition from {festival.status} to {new_status}."}
        )
    festival.status = new_status
    festival.save(update_fields=["status"])
    return festival


def rotate_access_code(festival: Festival) -> Festival:
    festival.access_code = _generate_code()
    festival.save(update_fields=["access_code"])
    return festival
