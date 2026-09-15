from django.contrib.auth.models import User
from django.core.exceptions import ValidationError
from django.db import IntegrityError
from django.db.models import BooleanField, Case, Value, When

from crewlybase.apps.applications.models import (
    Application,
    ApplicationStatus,
    ApplicationTeamChoice,
    FormAnswer,
)
from crewlybase.apps.festivals.models import (
    Festival,
    FestivalCoAdmin,
    FestivalStatus,
    FestivalTeam,
    FormQuestion,
)
from crewlybase.apps.festivals.services import (
    banned_user_ids_for_festival,
    rule_value,
)
from crewlybase.apps.journal.services import journal


def list_open_festivals(user: User):
    return (
        Festival.objects.filter(status=FestivalStatus.OPEN)
        .exclude(series__organizer=user)
        .exclude(
            applications__applicant=user,
            applications__status__in=[
                ApplicationStatus.PENDING,
                ApplicationStatus.ACCEPTED,
            ],
        )
        .order_by("start_date")
    )


def list_my_applications(user: User):
    return (
        Application.objects.filter(applicant=user)
        .select_related("festival")
        .prefetch_related("team_choices__team")
        .order_by("-applied_at")
    )


def list_festival_applications(user: User, festival: Festival):
    if festival.series.organizer_id != user.pk:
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
        .prefetch_related("team_choices__team")
        .annotate(
            is_banned=Case(
                When(applicant_id__in=banned_ids, then=Value(True)),
                default=Value(False),
                output_field=BooleanField(),
            )
        )
        .order_by("applied_at")
    )


def _create_team_choices(application: Application, team_ids: list[int]) -> None:
    # One save per row rather than bulk_create, which emits no signals and so
    # would be invisible to the journal when an admin action reaches this code.
    for i, tid in enumerate(team_ids):
        ApplicationTeamChoice.objects.create(
            application=application, team_id=tid, order=i
        )


def _validate_and_save_answers(
    application: Application, festival: Festival, answers: dict[int, str]
) -> None:
    questions = list(FormQuestion.objects.filter(festival=festival))
    required_ids = {q.pk for q in questions if q.required}
    provided_ids = set(answers.keys())
    missing = required_ids - provided_ids
    if missing:
        missing_texts = [q.text for q in questions if q.pk in missing]
        raise ValidationError(
            {"answers": f"Required questions not answered: {', '.join(missing_texts)}"}
        )
    valid_ids = {q.pk for q in questions}
    # Hard delete: the volunteer is replacing their own answers wholesale, so
    # there is no history worth keeping, and a soft-deleted row would keep
    # holding the unique (application, question) slot.
    FormAnswer.all_objects.filter(application=application).delete()
    for qid, answer in answers.items():
        if qid in valid_ids:
            FormAnswer.objects.create(
                application=application, question_id=qid, answer=answer
            )


def _initial_status(user: User, festival: Festival, prior_accepted_count: int) -> str:
    """PENDING, unless the series auto-accepts returning volunteers."""
    rule = rule_value(festival.series_id, "auto_accept_returning")
    if rule is None or prior_accepted_count < rule["editions"]:
        return ApplicationStatus.PENDING
    # A ban must never be bypassed by automation — let an admin look at it.
    if user.pk in banned_user_ids_for_festival(festival):
        return ApplicationStatus.PENDING
    return ApplicationStatus.ACCEPTED


def apply_to_festival(
    user: User,
    festival: Festival,
    team_ids: list[int],
    teammate_preference: str = "",
    answers: dict[int, str] | None = None,
) -> Application:
    if festival.status != FestivalStatus.OPEN:
        raise ValidationError(
            {"festival": "This festival is not open for applications."}
        )
    if festival.series.organizer_id == user.pk:
        raise ValidationError(
            {"festival": "Organizers cannot apply to their own festival."}
        )
    if not team_ids:
        raise ValidationError({"teams": "At least one team must be selected."})
    valid_ids = set(
        FestivalTeam.objects.filter(festival=festival).values_list("pk", flat=True)
    )
    if set(team_ids) - valid_ids:
        raise ValidationError(
            {"teams": "One or more selected teams do not belong to this festival."}
        )
    prior_accepted_count = (
        Application.objects.filter(
            applicant=user,
            festival__series=festival.series,
            status=ApplicationStatus.ACCEPTED,
        )
        .exclude(festival=festival)
        .count()
    )

    status = _initial_status(user, festival, prior_accepted_count)

    withdrawn = Application.objects.filter(
        festival=festival, applicant=user, status=ApplicationStatus.WITHDRAWN
    ).first()
    if withdrawn:
        withdrawn.status = status
        withdrawn.teammate_preference = teammate_preference
        withdrawn.prior_accepted_count = prior_accepted_count
        withdrawn.save(
            update_fields=["status", "teammate_preference", "prior_accepted_count"]
        )
        # Hard delete, same reasoning as the answers above: the volunteer is
        # replacing their own picks, and the unique slot has to come free.
        ApplicationTeamChoice.all_objects.filter(application=withdrawn).delete()
        _create_team_choices(withdrawn, team_ids)
        if answers is not None:
            _validate_and_save_answers(withdrawn, festival, answers)
        return withdrawn
    try:
        application = Application.objects.create(
            festival=festival,
            applicant=user,
            status=status,
            teammate_preference=teammate_preference,
            prior_accepted_count=prior_accepted_count,
        )
    except IntegrityError:
        raise ValidationError(
            {"festival": "You have already applied to this festival."}
        )
    _create_team_choices(application, team_ids)
    if answers is not None:
        _validate_and_save_answers(application, festival, answers)
    return application


def update_answers(
    user: User, application: Application, answers: dict[int, str]
) -> list[FormAnswer]:
    if application.applicant_id != user.pk:
        raise ValidationError({"application": "This is not your application."})
    if application.status != ApplicationStatus.PENDING:
        raise ValidationError(
            {"application": "Answers can only be updated on pending applications."}
        )
    if application.festival.status != FestivalStatus.OPEN:
        raise ValidationError(
            {"application": "Answers can only be updated while the festival is open."}
        )
    _validate_and_save_answers(application, application.festival, answers)
    return list(
        FormAnswer.objects.filter(application=application).select_related("question")
    )


def get_application_detail(user, festival, application: Application) -> Application:
    if festival.series.organizer_id != user.pk:
        is_co_admin = FestivalCoAdmin.objects.filter(
            festival=festival, user=user
        ).exists()
        if not is_co_admin:
            raise ValidationError(
                {"application": "You do not have access to this festival."}
            )
    if application.festival_id != festival.pk:
        raise ValidationError(
            {"application": "Application not found in this festival."}
        )
    prior = list(
        Application.objects.filter(
            applicant=application.applicant,
            festival__series=festival.series,
            status=ApplicationStatus.ACCEPTED,
        )
        .exclude(festival=festival)
        .select_related("festival")
        .order_by("festival__start_date")
    )
    application._prior_accepted_festivals = [a.festival.name for a in prior]
    return application


def withdraw_application(user: User, application: Application) -> Application:
    if application.applicant_id != user.pk:
        raise ValidationError({"application": "This is not your application."})
    if application.status != ApplicationStatus.PENDING:
        raise ValidationError(
            {"application": "Only pending applications can be withdrawn."}
        )
    application.status = ApplicationStatus.WITHDRAWN
    application.save(update_fields=["status"])
    return application


def review_application(
    user: User, application: Application, new_status: str
) -> Application:
    if application.festival.series.organizer_id != user.pk:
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
    name = application.applicant.get_full_name() or application.applicant.email
    verb = "Accepted" if new_status == ApplicationStatus.ACCEPTED else "Rejected"
    with journal(user, f"{verb} {name}", festival=application.festival):
        application.status = new_status
        application.save(update_fields=["status"])
    return application
