from datetime import date, datetime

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
    created_at: datetime


class FestivalStatusIn(Schema):
    status: str
