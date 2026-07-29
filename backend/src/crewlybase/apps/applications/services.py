from django.contrib.auth.models import User
from django.core.exceptions import ValidationError
from django.db import IntegrityError
from django.db.models import BooleanField, Case, Value, When

from crewlybase.apps.applications.models import Application, ApplicationStatus
from crewlybase.apps.festivals.models import Festival, FestivalCoAdmin, FestivalStatus
from crewlybase.apps.festivals.services import banned_user_ids_for_festival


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


def list_festival_applications(user: User, festival: Festival):
    if festival.organizer_id != user.pk:
        is_co_admin = FestivalCoAdmin.objects.filter(
            festival=festival, user=user
        ).exists()
        if not is_co_admin:
            raise ValidationError(
                {"festival": "You do not have access to this festival."}
            )
    # Fetch banned IDs once (expected: small set), annotate in Python-side Case/When.
    # 2 queries total; avoids correlated subquery per application row.
    banned_ids = banned_user_ids_for_festival(festival)
    return (
        Application.objects.filter(festival=festival)
        .select_related("applicant__account")
        .annotate(
            is_banned=Case(
                When(applicant_id__in=banned_ids, then=Value(True)),
                default=Value(False),
                output_field=BooleanField(),
            )
        )
        .order_by("applied_at")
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


def review_application(
    user: User, application: Application, new_status: str
) -> Application:
    if application.festival.organizer_id != user.pk:
        raise ValidationError({"application": "You do not own this festival."})
    if application.festival.status != FestivalStatus.REVIEWING:
        raise ValidationError(
            {
                "application": "Applications can only be reviewed when the festival is in REVIEWING status."
            }
        )
    if application.status != ApplicationStatus.PENDING:
        raise ValidationError(
            {"application": "This application has already been reviewed."}
        )
    if new_status not in (ApplicationStatus.ACCEPTED, ApplicationStatus.REJECTED):
        raise ValidationError({"application": "Status must be ACCEPTED or REJECTED."})
    application.status = new_status
    application.save(update_fields=["status"])
    return application
