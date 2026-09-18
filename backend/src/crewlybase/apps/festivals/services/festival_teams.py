from django.contrib.auth.models import User
from django.core.exceptions import ValidationError
from django.utils.translation import gettext_lazy as _

from crewlybase.apps.festivals.models import Festival, FestivalTeam
from crewlybase.apps.festivals.services.core import is_festival_admin
from crewlybase.apps.journal.services import journal


def _check_admin(user: User, festival: Festival) -> None:
    if not is_festival_admin(user, festival):
        raise ValidationError({"festival": _("You are not an admin of this festival.")})


def list_teams(festival: Festival):
    return FestivalTeam.objects.filter(festival=festival)


def create_team(
    user: User, festival: Festival, name: str, capacity: int = 0
) -> FestivalTeam:
    _check_admin(user, festival)
    # all_objects: a deleted team still holds the unique name slot.
    existing = FestivalTeam.all_objects.filter(festival=festival, name=name).first()
    if existing is not None and existing.deleted_at is None:
        raise ValidationError({"name": _("A team with this name already exists.")})
    next_order = FestivalTeam.objects.filter(festival=festival).count()
    with journal(user, f"Added team {name}", festival=festival):
        if existing is not None:
            existing.deleted_at = None
            existing.order = next_order
            existing.capacity = capacity
            existing.save(update_fields=["deleted_at", "order", "capacity"])
            return existing
        return FestivalTeam.objects.create(
            festival=festival, name=name, order=next_order, capacity=capacity
        )


def update_team(
    user: User,
    festival: Festival,
    team: FestivalTeam,
    name: str,
    capacity: int = 0,
    swap_locked: bool = False,
) -> FestivalTeam:
    _check_admin(user, festival)
    if (
        FestivalTeam.objects.filter(festival=festival, name=name)
        .exclude(pk=team.pk)
        .exists()
    ):
        raise ValidationError({"name": _("A team with this name already exists.")})
    with journal(user, f"Edited team {team.name}", festival=festival):
        team.name = name
        team.capacity = capacity
        team.swap_locked = swap_locked
        team.save(update_fields=["name", "capacity", "swap_locked"])
    return team


def delete_team(user: User, festival: Festival, team: FestivalTeam) -> None:
    _check_admin(user, festival)
    with journal(user, f"Deleted team {team.name}", festival=festival):
        # Children are read on their own (shifts by festival, choices by
        # application), so they have to follow the team down rather than linger
        # pointing at something that no longer shows up anywhere.
        for shift in team.shifts.all():
            for assignment in shift.assignments.all():
                assignment.delete()
            shift.delete()
        for choice in team.applications.all():
            choice.delete()
        team.delete()


def reorder_teams(
    user: User, festival: Festival, ordered_ids: list[int]
) -> list[FestivalTeam]:
    _check_admin(user, festival)
    teams = {t.pk: t for t in FestivalTeam.objects.filter(festival=festival)}
    if set(ordered_ids) != set(teams):
        raise ValidationError(
            {"ids": _("Provided IDs do not match this festival's teams.")}
        )
    with journal(user, "Reordered teams", festival=festival):
        # save() per row rather than a queryset update(): update() emits no
        # signals, so the journal would record nothing.
        for i, team_id in enumerate(ordered_ids):
            team = teams[team_id]
            team.order = i
            team.save(update_fields=["order"])
    return list(FestivalTeam.objects.filter(festival=festival))
