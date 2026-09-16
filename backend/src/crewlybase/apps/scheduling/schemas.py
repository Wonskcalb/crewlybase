from datetime import date, datetime

from ninja import Field, Schema


class ShiftIn(Schema):
    team_id: int | None = None
    title: str = ""
    start: datetime
    end: datetime
    capacity: int = 1
    location: str = ""
    notes: str = ""
    # Same window repeated on other days; None/0 slot_minutes means one shift.
    extra_days: list[date] = Field(default_factory=list)
    slot_minutes: int | None = None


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
    """Resolved from an Assignment: the volunteer acts on their row, not the shift."""

    id: int
    assignment_id: int
    open_for_swap: bool
    swappable: bool
    festival_id: int
    festival_name: str
    team_name: str | None
    title: str
    start: datetime
    end: datetime
    location: str
    notes: str

    @staticmethod
    def resolve_id(obj) -> int:
        return obj.shift_id

    @staticmethod
    def resolve_assignment_id(obj) -> int:
        return obj.pk

    @staticmethod
    def resolve_swappable(obj) -> bool:
        from crewlybase.apps.scheduling.services import can_offer_swap

        return can_offer_swap(obj.shift)

    @staticmethod
    def resolve_festival_id(obj) -> int:
        return obj.shift.festival_id

    @staticmethod
    def resolve_festival_name(obj) -> str:
        return obj.shift.festival.name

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

    @staticmethod
    def resolve_notes(obj) -> str:
        return obj.shift.notes


class OpenSwapOut(Schema):
    """An offered shift, as seen by someone who could take it."""

    assignment_id: int
    shift_id: int
    held_by: str
    team_name: str | None
    title: str
    start: datetime
    end: datetime
    location: str

    @staticmethod
    def resolve_assignment_id(obj) -> int:
        return obj.pk

    @staticmethod
    def resolve_shift_id(obj) -> int:
        return obj.shift_id

    @staticmethod
    def resolve_held_by(obj) -> str:
        user = obj.application.applicant
        return user.get_full_name() or user.email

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


class OfferSwapIn(Schema):
    open_for_swap: bool


# ── Auto-assign ───────────────────────────────────────────────────────────────


class AutoAssignPreviewIn(Schema):
    team_ids: list[int] | None = None
    date_from: date | None = None
    date_to: date | None = None


class AutoAssignApplyIn(Schema):
    input_fingerprint: str
    team_ids: list[int] | None = None
    date_from: date | None = None
    date_to: date | None = None


class AssignmentRecordOut(Schema):
    shift_id: int
    application_id: int
    volunteer: str
    score: int
    reasons: list[str]


class ClosestCandidateOut(Schema):
    application_id: int
    volunteer: str
    blocking: str


class UnfilledSeatOut(Schema):
    shift_id: int
    seats_missing: int
    blocked: dict
    closest: list[ClosestCandidateOut]


class FairnessStatsOut(Schema):
    mean_hours: float
    min_hours: float
    max_hours: float
    p90_hours: float
    over_tolerance: list[dict]


class RepairRecordOut(Schema):
    moved: str
    from_shift_id: int
    to_shift_id: int
    so_that: str


class PlanOut(Schema):
    mode: str
    input_fingerprint: str
    filled: int
    seats: int
    unfilled: int
    assignments: list[AssignmentRecordOut]
    unfilled_seats: list[UnfilledSeatOut]
    fairness: FairnessStatsOut
    repairs: list[RepairRecordOut]
    warnings: list[str]
