from datetime import date, datetime
from typing import Literal

from ninja import Schema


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
    name: str
    description: str
    start_date: date
    end_date: date
    location: str
    status: str
    organizer_id: int
    created_at: datetime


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
