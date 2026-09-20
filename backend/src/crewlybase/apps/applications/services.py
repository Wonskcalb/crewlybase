from django.contrib.auth.models import User
from django.core.exceptions import ValidationError
from django.db import IntegrityError
from django.db.models import BooleanField, Case, Count, Value, When
from django.utils.translation import gettext_lazy as _

from crewlybase.apps.applications.models import (
    Application,
    ApplicationStatus,
    ApplicationTeamChoice,
    FormAnswer,
)
from crewlybase.apps.festivals.models import (
    Festival,
    FestivalBan,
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
from crewlybase.apps.scheduling.models import Assignment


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


def _check_festival_access(user: User, festival: Festival) -> None:
    if festival.series.organizer_id == user.pk:
        return
    if not FestivalCoAdmin.objects.filter(festival=festival, user=user).exists():
        raise ValidationError(
            {"festival": _("You do not have access to this festival.")}
        )


def prior_accepted_counts(festival: Festival) -> dict[int, int]:
    """How many earlier editions of this series each applicant was accepted for.

    Counted on read rather than stored. A snapshot taken when someone applies is
    the version least likely to be right: volunteers apply to next year's edition
    while this year's review is still running, so their acceptances land after
    the snapshot and it never catches up.
    """
    rows = (
        Application.objects.filter(
            festival__series_id=festival.series_id,
            status=ApplicationStatus.ACCEPTED,
        )
        .exclude(festival_id=festival.pk)
        .values("applicant_id")
        .annotate(n=Count("pk"))
    )
    return {row["applicant_id"]: row["n"] for row in rows}


def list_festival_applications(user: User, festival: Festival):
    _check_festival_access(user, festival)
    # Fetch banned IDs once (expected: small set), annotate in Python-side Case/When.
    # Avoids a correlated subquery per application row.
    banned_ids = banned_user_ids_for_festival(festival)
    applications = list(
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
    counts = prior_accepted_counts(festival)
    for application in applications:
        application.prior_accepted_count = counts.get(application.applicant_id, 0)
    return applications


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
            {
                "answers": _("Required questions not answered: %(list)s")
                % {"list": ", ".join(missing_texts)}
            }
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
            {"festival": _("This festival is not open for applications.")}
        )
    if festival.series.organizer_id == user.pk:
        raise ValidationError(
            {"festival": _("Organizers cannot apply to their own festival.")}
        )
    if not team_ids:
        raise ValidationError({"teams": _("At least one team must be selected.")})
    valid_ids = set(
        FestivalTeam.objects.filter(festival=festival).values_list("pk", flat=True)
    )
    if set(team_ids) - valid_ids:
        raise ValidationError(
            {"teams": _("One or more selected teams do not belong to this festival.")}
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
        withdrawn.save(update_fields=["status", "teammate_preference"])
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
        )
    except IntegrityError:
        raise ValidationError(
            {"festival": _("You have already applied to this festival.")}
        )
    _create_team_choices(application, team_ids)
    if answers is not None:
        _validate_and_save_answers(application, festival, answers)
    return application


def update_answers(
    user: User, application: Application, answers: dict[int, str]
) -> list[FormAnswer]:
    if application.applicant_id != user.pk:
        raise ValidationError({"application": _("This is not your application.")})
    if application.status != ApplicationStatus.PENDING:
        raise ValidationError(
            {"application": _("Answers can only be updated on pending applications.")}
        )
    if application.festival.status != FestivalStatus.OPEN:
        raise ValidationError(
            {
                "application": _(
                    "Answers can only be updated while the festival is open."
                )
            }
        )
    _validate_and_save_answers(application, application.festival, answers)
    return list(
        FormAnswer.objects.filter(application=application).select_related("question")
    )


def get_application_detail(user, festival, application: Application) -> Application:
    _check_festival_access(user, festival)
    if application.festival_id != festival.pk:
        raise ValidationError(
            {"application": _("Application not found in this festival.")}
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
    application.prior_accepted_count = len(prior)
    return application


def withdraw_application(user: User, application: Application) -> Application:
    if application.applicant_id != user.pk:
        raise ValidationError({"application": _("This is not your application.")})
    if application.status != ApplicationStatus.PENDING:
        raise ValidationError(
            {"application": _("Only pending applications can be withdrawn.")}
        )
    application.status = ApplicationStatus.WITHDRAWN
    application.save(update_fields=["status"])
    return application


def review_application(
    user: User, application: Application, new_status: str
) -> Application:
    if application.festival.series.organizer_id != user.pk:
        raise ValidationError({"application": _("You do not own this festival.")})
    if application.festival.status != FestivalStatus.REVIEWING:
        raise ValidationError(
            {
                "application": _(
                    "Applications can only be reviewed when the festival is in REVIEWING status."
                )
            }
        )
    if application.status != ApplicationStatus.PENDING:
        raise ValidationError(
            {"application": _("This application has already been reviewed.")}
        )
    if new_status not in (ApplicationStatus.ACCEPTED, ApplicationStatus.REJECTED):
        raise ValidationError(
            {"application": _("Status must be ACCEPTED or REJECTED.")}
        )
    # Rejecting a banned applicant stays allowed — clearing the queue must not jam.
    if (
        new_status == ApplicationStatus.ACCEPTED
        and application.applicant_id
        in banned_user_ids_for_festival(application.festival)
    ):
        raise ValidationError(
            {
                "application": _(
                    "This person is banned from this festival series. "
                    "Lift the ban before accepting them."
                )
            }
        )
    name = application.applicant.get_full_name() or application.applicant.email
    verb = "Accepted" if new_status == ApplicationStatus.ACCEPTED else "Rejected"
    with journal(user, f"{verb} {name}", festival=application.festival):
        application.status = new_status
        application.save(update_fields=["status"])
    return application


# ── Series roster ─────────────────────────────────────────────────────────────


class SeriesVolunteer:
    """One person's whole history with a series, across every edition."""

    def __init__(self, applicant, is_banned: bool):
        self.user_id = applicant.pk
        self.first_name = applicant.first_name
        self.last_name = applicant.last_name
        self.email = applicant.email
        self.location = getattr(applicant.account, "location", "") or None
        self.is_banned = is_banned
        self.accepted_editions: list[str] = []
        self.applied_count = 0
        self.current_status: str | None = None

    @property
    def accepted_count(self) -> int:
        return len(self.accepted_editions)

    def add(self, application: Application, current_festival_id: int) -> None:
        """Fold one application of the series into this person's history."""
        self.applied_count += 1
        if application.festival_id == current_festival_id:
            self.current_status = application.status
        elif application.status == ApplicationStatus.ACCEPTED:
            self.accepted_editions.append(application.festival.name)


class SeriesVolunteerDetail(SeriesVolunteer):
    """The same person, unpacked: why they are banned, this edition, their shifts."""

    def __init__(self, applicant, ban):
        super().__init__(applicant, ban is not None)
        self.ban_reason = ban.reason if ban is not None else None
        self.banned_at = ban.created_at if ban is not None else None
        self.current_application: Application | None = None
        self.shifts: list = []

    def add(self, application: Application, current_festival_id: int) -> None:
        super().add(application, current_festival_id)
        if application.festival_id == current_festival_id:
            self.current_application = application


def _series_applications(festival: Festival):
    return (
        Application.objects.filter(festival__series_id=festival.series_id)
        .exclude(status=ApplicationStatus.WITHDRAWN)
        .select_related("applicant__account", "festival")
        .order_by("festival__start_date")
    )


def list_series_volunteers(user: User, festival: Festival) -> list[SeriesVolunteer]:
    """Everyone who ever applied to this series, newest veterans first.

    Grouped in Python rather than by SQL aggregate: a series is a handful of
    editions and a few hundred people, and the per-person edition names are
    wanted anyway, which an aggregate would not give without a second pass.
    """
    _check_festival_access(user, festival)
    banned_ids = banned_user_ids_for_festival(festival)
    applications = _series_applications(festival)

    roster: dict[int, SeriesVolunteer] = {}
    for application in applications:
        volunteer = roster.get(application.applicant_id)
        if volunteer is None:
            volunteer = SeriesVolunteer(
                application.applicant, application.applicant_id in banned_ids
            )
            roster[application.applicant_id] = volunteer
        volunteer.add(application, festival.pk)

    return sorted(
        roster.values(),
        key=lambda v: (-v.accepted_count, v.last_name.lower(), v.first_name.lower()),
    )


def get_series_volunteer_detail(
    user: User, festival: Festival, user_id: int
) -> SeriesVolunteerDetail:
    """One roster row, opened up — history, this edition's application, this
    edition's shifts.

    One call rather than three: the screen shows all of it at once, and a
    volunteer of this series is a handful of rows either way.
    """
    _check_festival_access(user, festival)
    applications = list(
        _series_applications(festival)
        .filter(applicant_id=user_id)
        .prefetch_related("team_choices__team", "answers__question")
    )
    if not applications:
        # Refused rather than empty: an id from another series must not read as
        # "this person simply did nothing here".
        raise ValidationError(
            {"user_id": _("This volunteer has no history with this series.")}
        )

    ban = FestivalBan.objects.filter(
        series_id=festival.series_id, banned_user_id=user_id
    ).first()
    detail = SeriesVolunteerDetail(applications[0].applicant, ban)
    for application in applications:
        detail.add(application, festival.pk)

    if detail.current_application is not None:
        detail.shifts = list(
            Assignment.objects.filter(application=detail.current_application)
            .select_related("shift__team")
            .order_by("shift__start")
        )
    return detail
