from django.contrib.auth.models import User
from django.core.exceptions import ValidationError
from django.db import IntegrityError

from crewlybase.apps.applications.models import Application
from crewlybase.apps.festivals.models import Festival, FestivalStatus


def list_open_festivals(user: User):
    return (
        Festival.objects.filter(status=FestivalStatus.OPEN)
        .exclude(organizer=user)
        .exclude(applications__applicant=user)
        .order_by("start_date")
    )


def list_my_applications(user: User):
    return (
        Application.objects.filter(applicant=user)
        .select_related("festival")
        .order_by("-applied_at")
    )


def apply_to_festival(user: User, festival: Festival) -> Application:
    if festival.status != FestivalStatus.OPEN:
        raise ValidationError(
            {"festival": "This festival is not open for applications."}
        )
    if festival.organizer_id == user.pk:
        raise ValidationError(
            {"festival": "Organizers cannot apply to their own festival."}
        )
    try:
        return Application.objects.create(festival=festival, applicant=user)
    except IntegrityError:
        raise ValidationError(
            {"festival": "You have already applied to this festival."}
        )
