import datetime

from django.contrib.auth.models import User
from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils import timezone as dj_tz

from crewlybase.apps.festivals.models import Festival, FestivalTeam
from crewlybase.apps.festivals.services import is_festival_admin
from crewlybase.apps.scheduling.models import Shift

MAX_REPEAT_DAYS = 60


def _check_admin(user: User, festival: Festival) -> None:
    if not is_festival_admin(user, festival):
        raise ValidationError({"festival": "You are not an admin of this festival."})


def _check_window(festival: Festival, start: datetime.datetime, end: datetime.datetime):
    if end <= start:
        raise ValidationError({"end": "end must be after start."})
    ops_start, ops_end = festival.ops_window
    if dj_tz.localtime(start).date() < ops_start:
        raise ValidationError(
            {"start": f"Shift starts before the operational window ({ops_start})."}
        )
    if dj_tz.localtime(end).date() > ops_end:
        raise ValidationError(
            {"end": f"Shift ends after the operational window ({ops_end})."}
        )


def _resolve_team(festival: Festival, team_id: int | None) -> FestivalTeam | None:
    if team_id is None:
        return None
    team = FestivalTeam.objects.filter(pk=team_id, festival=festival).first()
    if team is None:
        raise ValidationError({"team_id": "Team not found in this festival."})
    return team


def list_shifts(
    festival: Festival,
    team_id: int | None = None,
    date_from: datetime.date | None = None,
    date_to: datetime.date | None = None,
):
    qs = Shift.objects.filter(festival=festival).select_related("team")
    if team_id is not None:
        qs = qs.filter(team_id=team_id)
    if date_from is not None:
        qs = qs.filter(start__date__gte=date_from)
    if date_to is not None:
        qs = qs.filter(start__date__lte=date_to)
    return qs


def create_shift(
    user: User,
    festival: Festival,
    start: datetime.datetime,
    end: datetime.datetime,
    team_id: int | None = None,
    title: str = "",
    capacity: int = 1,
    location: str = "",
    notes: str = "",
    repeat_until: datetime.date | None = None,
) -> list[Shift]:
    """Create one shift, or one per day up to repeat_until (inclusive)."""
    _check_admin(user, festival)
    team = _resolve_team(festival, team_id)
    _check_window(festival, start, end)

    days = 1
    if repeat_until is not None:
        days = (repeat_until - dj_tz.localtime(start).date()).days + 1
        if days < 1:
            raise ValidationError(
                {"repeat_until": "repeat_until must be on or after the start date."}
            )
        if days > MAX_REPEAT_DAYS:
            raise ValidationError(
                {
                    "repeat_until": f"Cannot repeat over more than {MAX_REPEAT_DAYS} days."
                }
            )
        # Validate the last occurrence too — the rest fall in between.
        offset = datetime.timedelta(days=days - 1)
        _check_window(festival, start + offset, end + offset)

    shifts = [
        Shift(
            festival=festival,
            team=team,
            title=title,
            start=start + datetime.timedelta(days=i),
            end=end + datetime.timedelta(days=i),
            capacity=capacity,
            location=location,
            notes=notes,
        )
        for i in range(days)
    ]
    with transaction.atomic():
        Shift.objects.bulk_create(shifts)
    return shifts


def update_shift(
    user: User,
    shift: Shift,
    start: datetime.datetime,
    end: datetime.datetime,
    team_id: int | None = None,
    title: str = "",
    capacity: int = 1,
    location: str = "",
    notes: str = "",
) -> Shift:
    festival = shift.festival
    _check_admin(user, festival)
    team = _resolve_team(festival, team_id)
    _check_window(festival, start, end)
    shift.team = team
    shift.title = title
    shift.start = start
    shift.end = end
    shift.capacity = capacity
    shift.location = location
    shift.notes = notes
    shift.save()
    return shift


def delete_shift(user: User, shift: Shift) -> None:
    _check_admin(user, shift.festival)
    shift.delete()
