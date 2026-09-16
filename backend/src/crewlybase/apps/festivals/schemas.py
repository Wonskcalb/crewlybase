from datetime import date, datetime
from typing import Literal

from ninja import Field, Schema


class FestivalIn(Schema):
    name: str
    description: str
    start_date: date
    end_date: date
    location: str


class FestivalPatchIn(Schema):
    name: str | None = None
    description: str | None = None
    start_date: date | None = None
    end_date: date | None = None
    location: str | None = None


class FestivalOut(Schema):
    id: int
    series_id: int
    name: str
    description: str
    start_date: date
    end_date: date
    location: str
    status: str
    ops_start_date: date | None
    ops_end_date: date | None
    organizer_id: int
    created_at: datetime

    @staticmethod
    def resolve_organizer_id(obj) -> int:
        return obj.series.organizer_id


class SeriesEditionOut(Schema):
    id: int
    name: str
    description: str
    start_date: date
    end_date: date
    location: str
    status: str


class SeriesOut(Schema):
    id: int
    name: str
    editions: list[SeriesEditionOut]


class SeriesRuleOut(Schema):
    key: str
    label: str
    help: str
    inputs: dict  # {input_name: {"label": str, "min": int}} — drives the form
    enabled: bool
    value: dict


class SeriesRuleIn(Schema):
    enabled: bool
    value: dict


class FestivalEditionIn(Schema):
    name: str
    description: str
    start_date: date
    end_date: date
    location: str


class FestivalStatusIn(Schema):
    status: str


class JoinAdminIn(Schema):
    code: str


class AccessCodeOut(Schema):
    access_code: str


class TransferOwnershipIn(Schema):
    user_id: int


class TeamMemberOut(Schema):
    user_id: int
    first_name: str
    last_name: str
    location: str | None
    role: Literal["ORGANIZER", "CO_ADMIN"]
    joined_at: datetime


class FestivalTeamIn(Schema):
    name: str
    capacity: int = 0
    swap_locked: bool = False


class FestivalTeamOut(Schema):
    id: int
    name: str
    order: int
    capacity: int
    swap_locked: bool


class ReorderTeamsIn(Schema):
    ids: list[int]


class FormQuestionOut(Schema):
    id: int
    text: str
    type: str
    choices: list[str]
    required: bool
    order: int


class FormQuestionIn(Schema):
    text: str
    type: str = "short_text"
    choices: list[str] = Field(default_factory=list)
    required: bool = True


class ReorderQuestionsIn(Schema):
    ids: list[int]


class FestivalFormOut(Schema):
    id: int
    name: str
    teams: list[FestivalTeamOut]
    questions: list[FormQuestionOut]
    previous_edition_name: str | None


class TeamRequirementOut(Schema):
    id: int
    question_id: int
    question_text: str
    accepted: list[str]

    @staticmethod
    def resolve_question_text(obj) -> str:
        return obj.question.text


class TeamRequirementIn(Schema):
    question_id: int
    accepted: list[str]


class BanIn(Schema):
    user_id: int
    reason: str


class BanOut(Schema):
    id: int
    user_id: int
    first_name: str
    last_name: str
    reason: str
    created_at: datetime

    @staticmethod
    def resolve_user_id(obj):
        return obj.banned_user_id

    @staticmethod
    def resolve_first_name(obj):
        return obj.banned_user.first_name

    @staticmethod
    def resolve_last_name(obj):
        return obj.banned_user.last_name
