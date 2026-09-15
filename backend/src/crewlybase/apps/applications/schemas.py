from datetime import date, datetime

from django.utils import timezone as dj_dt
from ninja import Field, Schema


class OpenFestivalOut(Schema):
    id: int
    name: str
    description: str
    start_date: date
    end_date: date
    location: str


class ApplicationOut(Schema):
    id: int
    festival_id: int
    applied_at: datetime


class FestivalBriefOut(Schema):
    id: int
    name: str
    description: str
    start_date: date
    end_date: date
    location: str
    status: str


class ApplicantOut(Schema):
    first_name: str
    last_name: str
    age: int | None
    location: str | None

    @staticmethod
    def resolve_age(obj):
        bd = obj.account.birth_date
        if bd is None:
            return None

        today = dj_dt.now().date()
        return today.year - bd.year - ((today.month, today.day) < (bd.month, bd.day))

    @staticmethod
    def resolve_location(obj):
        return obj.account.location


class ApplicationTeamChoiceOut(Schema):
    team_id: int
    team_name: str
    order: int

    @staticmethod
    def resolve_team_name(obj):
        return obj.team.name


class FormAnswerOut(Schema):
    question_id: int
    question_text: str
    question_type: str
    answer: str

    @staticmethod
    def resolve_question_id(obj):
        return obj.question_id

    @staticmethod
    def resolve_question_text(obj):
        return obj.question.text

    @staticmethod
    def resolve_question_type(obj):
        return obj.question.type


class MyApplicationOut(Schema):
    id: int
    applied_at: datetime
    status: str
    festival: FestivalBriefOut
    team_choices: list[ApplicationTeamChoiceOut]
    teammate_preference: str
    answers: list[FormAnswerOut]

    @staticmethod
    def resolve_team_choices(obj):
        return list(obj.team_choices.all())

    @staticmethod
    def resolve_answers(obj):
        return list(obj.answers.select_related("question").order_by("question__order"))


class ApplicationAdminOut(Schema):
    id: int
    applied_at: datetime
    status: str
    is_banned: bool = False
    applicant_id: int
    applicant: ApplicantOut
    team_choices: list[ApplicationTeamChoiceOut]
    teammate_preference: str
    prior_accepted_count: int = 0
    answers: list[FormAnswerOut]

    @staticmethod
    def resolve_applicant_id(obj):
        return obj.applicant_id

    @staticmethod
    def resolve_team_choices(obj):
        return list(obj.team_choices.all())

    @staticmethod
    def resolve_teammate_preference(obj):
        return obj.teammate_preference

    @staticmethod
    def resolve_answers(obj):
        return list(obj.answers.select_related("question").order_by("question__order"))


class ApplicationDetailOut(Schema):
    id: int
    applied_at: datetime
    status: str
    is_banned: bool = False
    applicant_id: int
    applicant: ApplicantOut
    team_choices: list[ApplicationTeamChoiceOut]
    teammate_preference: str
    prior_accepted_count: int = 0
    prior_accepted_festivals: list[str]
    answers: list[FormAnswerOut]

    @staticmethod
    def resolve_applicant_id(obj):
        return obj.applicant_id

    @staticmethod
    def resolve_team_choices(obj):
        return list(obj.team_choices.all())

    @staticmethod
    def resolve_teammate_preference(obj):
        return obj.teammate_preference

    @staticmethod
    def resolve_prior_accepted_festivals(obj):
        return getattr(obj, "_prior_accepted_festivals", [])

    @staticmethod
    def resolve_answers(obj):
        return list(obj.answers.select_related("question").order_by("question__order"))


class SeriesVolunteerOut(Schema):
    user_id: int
    first_name: str
    last_name: str
    email: str
    location: str | None
    is_banned: bool
    """How many earlier editions of the series accepted them."""
    accepted_count: int
    accepted_editions: list[str]
    applied_count: int
    # None when they never applied to the edition currently being viewed.
    current_status: str | None


class VolunteerShiftOut(Schema):
    """One shift of the current edition, resolved from the Assignment that holds
    it — the admin acts on the row (move/swap), not on the shift."""

    assignment_id: int
    shift_id: int
    team_name: str | None
    title: str
    start: datetime
    end: datetime
    location: str

    @staticmethod
    def resolve_assignment_id(obj) -> int:
        return obj.pk

    @staticmethod
    def resolve_team_name(obj) -> str | None:
        return obj.shift.team.name if obj.shift.team_id else None

    @staticmethod
    def resolve_title(obj) -> str:
        return obj.shift.title

    @staticmethod
    def resolve_start(obj):
        return obj.shift.start

    @staticmethod
    def resolve_end(obj):
        return obj.shift.end

    @staticmethod
    def resolve_location(obj) -> str:
        return obj.shift.location


class SeriesVolunteerDetailOut(SeriesVolunteerOut):
    ban_reason: str | None
    banned_at: datetime | None
    # Null when they did not apply to the edition being viewed. MyApplicationOut
    # already carries exactly what the detail panel shows.
    current_application: MyApplicationOut | None
    shifts: list[VolunteerShiftOut]


class ApplicationReviewIn(Schema):
    status: str


class UpdateAnswersIn(Schema):
    answers: dict[int, str]


class ApplicationIn(Schema):
    team_ids: list[int]
    teammate_preference: str = ""
    answers: dict[int, str] = Field(default_factory=dict)
