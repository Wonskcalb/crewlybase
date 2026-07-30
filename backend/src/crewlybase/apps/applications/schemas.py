from datetime import date, datetime

from django.utils import timezone as dj_dt
from ninja import Schema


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


class MyApplicationOut(Schema):
    id: int
    applied_at: datetime
    status: str
    festival: FestivalBriefOut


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

    @staticmethod
    def resolve_applicant_id(obj):
        return obj.applicant_id

    @staticmethod
    def resolve_team_choices(obj):
        return list(obj.team_choices.all())

    @staticmethod
    def resolve_teammate_preference(obj):
        return obj.teammate_preference


class ApplicationReviewIn(Schema):
    status: str


class ApplicationIn(Schema):
    team_ids: list[int]
    teammate_preference: str = ""
