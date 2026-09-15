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


class AssignmentOut(Schema):
    id: int  # the assignment row, not the applicant — needed to move it
    application_id: int
    first_name: str
    last_name: str

    @staticmethod
    def resolve_first_name(obj) -> str:
        return obj.application.applicant.first_name

    @staticmethod
    def resolve_last_name(obj) -> str:
        return obj.application.applicant.last_name


class AssignableOut(Schema):
    application_id: int
    first_name: str
    last_name: str
    team_ids: list[int]

    @staticmethod
    def resolve_application_id(obj) -> int:
        return obj.pk

    @staticmethod
    def resolve_first_name(obj) -> str:
        return obj.applicant.first_name

    @staticmethod
    def resolve_last_name(obj) -> str:
        return obj.applicant.last_name

    @staticmethod
    def resolve_team_ids(obj) -> list[int]:
        return [tc.team_id for tc in obj.team_choices.all()]


class AssignIn(Schema):
    application_id: int


class MoveAssignmentIn(Schema):
    target_shift_id: int
    # Set when the target is full and the admin picked who steps out — the two
    # trade places atomically. Left null, a full target is simply refused.
    swap_with_application_id: int | None = None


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
    assignments: list[AssignmentOut]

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


class MyShiftOut(Schema):
    id: int
    festival_id: int
    festival_name: str
    team_name: str | None
    title: str
    start: datetime
    end: datetime
    location: str
    notes: str

    @staticmethod
    def resolve_festival_name(obj) -> str:
        return obj.festival.name

    @staticmethod
    def resolve_team_name(obj) -> str | None:
        return obj.team.name if obj.team_id else None
