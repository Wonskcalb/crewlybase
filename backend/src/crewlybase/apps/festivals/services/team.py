from typing import Literal

from django.contrib.auth.models import User
from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils.translation import gettext_lazy as _

from crewlybase.apps.festivals.models import Festival, FestivalCoAdmin
from crewlybase.apps.journal.services import journal


def _grant_co_admin(festival: Festival, user_id: int) -> FestivalCoAdmin:
    """Add a co-admin, reviving a removed one — the unique slot survives removal."""
    existing = FestivalCoAdmin.all_objects.filter(
        festival=festival, user_id=user_id
    ).first()
    if existing is None:
        return FestivalCoAdmin.objects.create(festival=festival, user_id=user_id)
    if existing.deleted_at is None:
        raise ValidationError(
            {"code": _("You already have admin access to this festival.")}
        )
    existing.deleted_at = None
    existing.save(update_fields=["deleted_at"])
    return existing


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
        raise ValidationError({"code": _("Invalid access code.")})
    if festival.series.organizer_id == user.pk:
        raise ValidationError(
            {"code": _("You are already the organizer of this festival.")}
        )
    # Not journalled: joining with a code is self-service, not a back-office
    # action the organizer performed. Removal, below, is.
    _grant_co_admin(festival, user.pk)
    return festival


def remove_co_admin(organizer: User, festival: Festival, user_id: int) -> None:
    if festival.series.organizer_id != organizer.pk:
        raise ValidationError(
            {"festival": _("Only the organizer can remove co-admins.")}
        )
    if user_id == festival.series.organizer_id:
        raise ValidationError({"user": _("Cannot remove the series organizer.")})
    entry = FestivalCoAdmin.objects.filter(festival=festival, user_id=user_id).first()
    if entry is None:
        raise ValidationError(
            {"user": _("This user is not a co-admin of this festival.")}
        )
    with journal(organizer, "Removed a co-admin", festival=festival):
        entry.delete()


def transfer_ownership(
    organizer: User, festival: Festival, new_owner_id: int
) -> Festival:
    series = festival.series
    if series.organizer_id != organizer.pk:
        raise ValidationError(
            {"festival": _("Only the organizer can transfer ownership.")}
        )
    co_admin_entry = FestivalCoAdmin.objects.filter(
        festival=festival, user_id=new_owner_id
    ).first()
    if co_admin_entry is None:
        raise ValidationError(
            {"user": _("Target user is not a co-admin of this festival.")}
        )
    # Not journalled: undo would restore the co-admin rows but not the series
    # owner (FestivalSeries is outside the stack), leaving a half-applied state.
    # Handing over a festival is a deliberate, confirmed, one-way act.
    with transaction.atomic():
        co_admin_entry.delete()
        _grant_co_admin(festival, organizer.pk)
        series.organizer_id = new_owner_id
        series.save(update_fields=["organizer_id"])
    return festival
