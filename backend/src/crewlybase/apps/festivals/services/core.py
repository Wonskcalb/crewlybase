import random
import string
from datetime import date

from django.contrib.auth.models import User
from django.core.exceptions import ValidationError
from django.db import transaction
from django.db.models import Prefetch
from django.utils.translation import gettext_lazy as _

from crewlybase.apps.festivals.models import (
    Festival,
    FestivalCoAdmin,
    FestivalSeries,
    FestivalStatus,
    FestivalTeam,
)
from crewlybase.apps.journal.services import journal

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
        raise ValidationError(
            {"end_date": _("end_date must be on or after start_date.")}
        )


def is_festival_admin(user: User, festival: Festival) -> bool:
    if festival.series.organizer_id == user.pk:
        return True
    return FestivalCoAdmin.objects.filter(festival=festival, user=user).exists()


def _check_name_not_taken(name: str, organizer: User) -> None:
    if FestivalSeries.objects.filter(name=name).exclude(organizer=organizer).exists():
        raise ValidationError(
            {
                "name": _(
                    "A festival with this name already exists under a different organizer."
                )
            }
        )


def create_festival(
    user: User,
    name: str,
    description: str,
    start_date: date,
    end_date: date,
    location: str,
) -> Festival:
    _validate_dates(start_date, end_date)
    _check_name_not_taken(name, user)
    with transaction.atomic():
        series, _ = FestivalSeries.objects.get_or_create(name=name, organizer=user)
        festival = Festival.objects.create(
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


def create_festival_edition(
    organizer: User,
    series_id: int,
    name: str,
    description: str,
    start_date: date,
    end_date: date,
    location: str,
) -> Festival:
    series = FestivalSeries.objects.filter(pk=series_id, organizer=organizer).first()
    if series is None:
        raise ValidationError({"series": _("Series not found or you do not own it.")})
    _validate_dates(start_date, end_date)
    with transaction.atomic():
        festival = Festival.objects.create(
            series=series,
            name=name,
            description=description,
            start_date=start_date,
            end_date=end_date,
            location=location,
            access_code=_generate_code(),
        )
        latest = (
            Festival.objects.filter(series=series)
            .exclude(pk=festival.pk)
            .order_by("-start_date")
            .first()
        )
        if latest:
            for ca in FestivalCoAdmin.objects.filter(festival=latest):
                FestivalCoAdmin.objects.get_or_create(
                    festival=festival, user_id=ca.user_id
                )
    return festival


def list_festivals(user: User):
    return (
        Festival.objects.filter(series__organizer=user)
        .select_related("series")
        .order_by("-created_at")
    )


def list_festival_series(user: User):
    return (
        FestivalSeries.objects.filter(organizer=user)
        .prefetch_related(
            Prefetch("editions", queryset=Festival.objects.order_by("-start_date"))
        )
        .order_by("-created_at")
    )


def list_co_admin_festivals(user: User):
    return (
        Festival.objects.filter(co_admins__user=user)
        .select_related("series")
        .order_by("-created_at")
    )


def get_festival(user: User, festival_id: int) -> Festival | None:
    return (
        Festival.objects.filter(series__organizer=user, pk=festival_id)
        .select_related("series")
        .first()
    )


def update_festival(
    user: User,
    festival: Festival,
    name: str,
    description: str,
    start_date: date,
    end_date: date,
    location: str,
) -> Festival:
    if festival.status != FestivalStatus.DRAFT:
        raise ValidationError(
            {"status": _("Festival can only be edited in DRAFT status.")}
        )
    _validate_dates(start_date, end_date)
    with journal(user, "Edited the festival details", festival=festival):
        festival.name = name
        festival.description = description
        festival.start_date = start_date
        festival.end_date = end_date
        festival.location = location
        festival.save()
    return festival


def delete_festival(festival: Festival) -> None:
    # Hard delete, on purpose, and outside the undo stack: it is a confirmed,
    # one-way act, and making it reversible would mean soft-deleting most of
    # the schema behind it.
    festival.delete()


def transition_festival(festival: Festival, new_status: str) -> Festival:
    # Not journalled: _TRANSITIONS is deliberately one-way, and an undo would
    # be a backdoor around it. Same reasoning for rotate_access_code below —
    # undoing a rotation would hand back a code that was just invalidated.
    allowed = _TRANSITIONS.get(festival.status, [])
    if new_status not in allowed:
        raise ValidationError(
            {"status": f"Cannot transition from {festival.status} to {new_status}."}
        )
    if (
        new_status == FestivalStatus.OPEN
        and not FestivalTeam.objects.filter(festival=festival).exists()
    ):
        raise ValidationError(
            {"teams": _("A festival must have at least one team before opening.")}
        )
    festival.status = new_status
    festival.save(update_fields=["status"])
    return festival


def rotate_access_code(festival: Festival) -> Festival:
    festival.access_code = _generate_code()
    festival.save(update_fields=["access_code"])
    return festival


def set_ops_window(
    user: User,
    festival: Festival,
    ops_start_date: date | None,
    ops_end_date: date | None,
) -> Festival:
    """Widen (or reset) the window volunteers actually work — build-up, tear-down."""
    if not is_festival_admin(user, festival):
        raise ValidationError({"festival": _("You are not an admin of this festival.")})
    if festival.status == FestivalStatus.CLOSED:
        raise ValidationError({"festival": _("This festival is closed.")})
    if ops_start_date and ops_end_date and ops_end_date < ops_start_date:
        raise ValidationError(
            {"ops_end_date": "ops_end_date must be on or after ops_start_date."}
        )
    with journal(user, "Changed the operational window", festival=festival):
        festival.ops_start_date = ops_start_date
        festival.ops_end_date = ops_end_date
        festival.save(update_fields=["ops_start_date", "ops_end_date"])
    return festival
