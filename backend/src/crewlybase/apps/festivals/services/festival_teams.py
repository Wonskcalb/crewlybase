from django.contrib.auth.models import User
from django.core.exceptions import ValidationError
from django.db import transaction

from crewlybase.apps.festivals.models import Festival, FestivalTeam
from crewlybase.apps.festivals.services.core import is_festival_admin


def _check_admin(user: User, festival: Festival) -> None:
    if not is_festival_admin(user, festival):
        raise ValidationError({"festival": "You are not an admin of this festival."})


def list_teams(festival: Festival):
    return FestivalTeam.objects.filter(festival=festival)


def create_team(
    user: User, festival: Festival, name: str, capacity: int = 0
) -> FestivalTeam:
    _check_admin(user, festival)
    if FestivalTeam.objects.filter(festival=festival, name=name).exists():
        raise ValidationError({"name": "A team with this name already exists."})
    next_order = FestivalTeam.objects.filter(festival=festival).count()
    return FestivalTeam.objects.create(
        festival=festival, name=name, order=next_order, capacity=capacity
    )


def update_team(
    user: User, festival: Festival, team: FestivalTeam, name: str, capacity: int = 0
) -> FestivalTeam:
    _check_admin(user, festival)
    if (
        FestivalTeam.objects.filter(festival=festival, name=name)
        .exclude(pk=team.pk)
        .exists()
    ):
        raise ValidationError({"name": "A team with this name already exists."})
    team.name = name
    team.capacity = capacity
    team.save(update_fields=["name", "capacity"])
    return team


def delete_team(user: User, festival: Festival, team: FestivalTeam) -> None:
    _check_admin(user, festival)
    team.delete()


def reorder_teams(
    user: User, festival: Festival, ordered_ids: list[int]
) -> list[FestivalTeam]:
    _check_admin(user, festival)
    existing_ids = set(
        FestivalTeam.objects.filter(festival=festival).values_list("pk", flat=True)
    )
    if set(ordered_ids) != existing_ids:
        raise ValidationError(
            {"ids": "Provided IDs do not match this festival's teams."}
        )
    with transaction.atomic():
        for i, team_id in enumerate(ordered_ids):
            FestivalTeam.objects.filter(pk=team_id).update(order=i)
    return list(FestivalTeam.objects.filter(festival=festival))
