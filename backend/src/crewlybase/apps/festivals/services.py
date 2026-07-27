from datetime import date

from django.contrib.auth.models import User
from django.core.exceptions import ValidationError
from django.db import transaction

from crewlybase.apps.festivals.models import Festival


def _validate_dates(start_date: date, end_date: date) -> None:
    if end_date < start_date:
        raise ValidationError({"end_date": "end_date must be on or after start_date."})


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
        festival = Festival.objects.create(
            organizer=user,
            name=name,
            description=description,
            start_date=start_date,
            end_date=end_date,
            location=location,
        )
        account = user.account
        if not account.is_organizer:
            account.is_organizer = True
            account.save(update_fields=["is_organizer"])
    return festival


def list_festivals(user: User):
    return Festival.objects.filter(organizer=user).order_by("-created_at")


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
