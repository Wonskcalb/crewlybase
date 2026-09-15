from datetime import date, datetime

from ninja import Schema


class ShiftIn(Schema):
    team_id: int | None = None
    title: str = ""
    start: datetime
    end: datetime
    capacity: int = 1
    location: str = ""
    notes: str = ""
    repeat_until: date | None = None


class ShiftOut(Schema):
    id: int
    team_id: int | None
    team_name: str | None
    title: str
    start: datetime
    end: datetime
    capacity: int
    location: str
    notes: str

    @staticmethod
    def resolve_team_name(obj) -> str | None:
        return obj.team.name if obj.team_id else None


class OpsWindowIn(Schema):
    ops_start_date: date | None = None
    ops_end_date: date | None = None


class OpsWindowOut(Schema):
    ops_start_date: date | None
    ops_end_date: date | None
    window_start: date
    window_end: date

    @staticmethod
    def resolve_window_start(obj) -> date:
        return obj.ops_window[0]

    @staticmethod
    def resolve_window_end(obj) -> date:
        return obj.ops_window[1]
