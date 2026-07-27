from datetime import date, datetime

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
    festival: FestivalBriefOut
