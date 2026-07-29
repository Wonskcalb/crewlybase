from typing import Literal

from django.contrib.auth.models import User
from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction

from crewlybase.apps.festivals.models import Festival, FestivalCoAdmin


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
    organizer = festival.series.organizer
    members: list[TeamMember] = [
        TeamMember(
            user_id=organizer.pk,
            first_name=organizer.first_name,
            last_name=organizer.last_name,
            location=getattr(organizer.account, "location", None) or None,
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


def join_festival_as_admin(user: User, code: str) -> Festival:
    festival = (
        Festival.objects.filter(access_code=code).select_related("series").first()
    )
    if festival is None:
        raise ValidationError({"code": "Invalid access code."})
    if festival.series.organizer_id == user.pk:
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
    if festival.series.organizer_id != organizer.pk:
        raise ValidationError({"festival": "Only the organizer can remove co-admins."})
    if user_id == festival.series.organizer_id:
        raise ValidationError({"user": "Cannot remove the series organizer."})
    deleted, _ = FestivalCoAdmin.objects.filter(
        festival=festival, user_id=user_id
    ).delete()
    if deleted == 0:
        raise ValidationError({"user": "This user is not a co-admin of this festival."})


def transfer_ownership(
    organizer: User, festival: Festival, new_owner_id: int
) -> Festival:
    series = festival.series
    if series.organizer_id != organizer.pk:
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
        series.organizer_id = new_owner_id
        series.save(update_fields=["organizer_id"])
    return festival
