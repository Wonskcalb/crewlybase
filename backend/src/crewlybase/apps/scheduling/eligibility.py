"""Pure eligibility checking — no DB, no Django ORM, no exceptions.

violations() is the single implementation of "can this person take this shift?".
It is called by _check_assignable (one-off state from DB, raises on blocking
violations) and by the solver (state built once for the whole festival, called
a hundred thousand times).

H1 (ACCEPTED status) is enforced by _resolve_applicant before this module is
reached. H2-H9 are all here.
"""

import datetime
from dataclasses import dataclass, field

from django.utils import timezone as dj_tz

from crewlybase.apps.applications.models import Application
from crewlybase.apps.scheduling.models import Shift


@dataclass
class Violation:
    code: str
    message: str
    # False = warning on manual path; the solver never assigns on a warning.
    blocking: bool = True


@dataclass
class EligibilityState:
    """Pre-fetched data needed by violations(). Pure: no DB access after construction."""

    banned_ids: set[int]
    # Application's existing live assignments (excl. excluded ids): (start, end, label).
    # Label is the shift __str__ used in error messages.
    application_intervals: list[tuple[datetime.datetime, datetime.datetime, str]] = (
        field(default_factory=list)
    )
    # Per-day assignment count for this application
    assignments_per_day: dict[datetime.date, int] = field(default_factory=dict)
    # Total live assignment count for this application
    total_count: int = 0
    # Current occupancy for the target shift
    shift_occupancy: int = 0
    # Comma-joined names of current occupants (for capacity error messages)
    shift_occupants_str: str = ""
    # Rules (None = not configured for this series)
    rest_hours: int | None = None
    max_shifts_festival: int | None = None
    max_shifts_per_day: int | None = None
    # Application-level override (admin-set; overrides downward only)
    application_max_shifts: int | None = None
    # Declared availability windows [(start, end)]. Empty = opt-out, always available.
    availabilities: list[tuple[datetime.datetime, datetime.datetime]] = field(
        default_factory=list
    )
    # None = shift's team has no requirements → qualifies by default.
    # True = qualifies. False = does not qualify.
    team_qualified: bool | None = None


def _name(application: Application) -> str:
    return application.applicant.get_full_name() or application.applicant.email


def violations(
    application: Application, shift: Shift, state: EligibilityState
) -> list[Violation]:
    """Return every constraint violation for this (application, shift) pair.

    Pure function: reads application and shift attributes only (no lazy FK hits
    beyond what's already on the object). The caller pre-fetches everything into
    state before calling.
    """
    result: list[Violation] = []

    # H2 — banned
    if application.applicant_id in state.banned_ids:
        result.append(
            Violation(
                code="banned",
                message=f"{_name(application)} is banned from this festival series.",
            )
        )
        # No point checking further — the volunteer cannot be placed at all.
        return result

    # H3 — capacity
    if state.shift_occupancy >= shift.capacity:
        result.append(
            Violation(
                code="capacity",
                message=(
                    f"This shift is full ({state.shift_occupants_str}). Raise its "
                    f"capacity, or swap with someone already on it."
                ),
            )
        )

    # H4 — overlap
    for s, e, label in state.application_intervals:
        if s < shift.end and e > shift.start:
            result.append(
                Violation(
                    code="overlap",
                    message=f"Already on an overlapping shift ({label}).",
                )
            )
            break

    # H5 — daily cap
    if state.max_shifts_per_day is not None:
        day = dj_tz.localtime(shift.start).date()
        same_day = state.assignments_per_day.get(day, 0)
        if same_day >= state.max_shifts_per_day:
            result.append(
                Violation(
                    code="daily_cap",
                    message=(
                        f"Already on {same_day} shift(s) on {day} — the series caps "
                        f"this at {state.max_shifts_per_day} per day."
                    ),
                )
            )

    # H6 — minimum rest between shifts
    if state.rest_hours is not None:
        rest = datetime.timedelta(hours=state.rest_hours)
        for s, e, _label in state.application_intervals:
            gap_before = shift.start - e if e <= shift.start else None
            gap_after = s - shift.end if shift.end <= s else None
            gap = gap_before if gap_before is not None else gap_after
            if gap is not None and gap < rest:
                actual_h = int(gap.total_seconds() // 3600)
                result.append(
                    Violation(
                        code="rest_period",
                        message=(
                            f"Needs {state.rest_hours}h rest between shifts; "
                            f"has {actual_h}h."
                        ),
                    )
                )
                break

    # H7 — festival shift cap (series rule, overridden downward by application cap)
    effective_cap = state.max_shifts_festival
    if state.application_max_shifts is not None:
        effective_cap = (
            min(effective_cap, state.application_max_shifts)
            if effective_cap is not None
            else state.application_max_shifts
        )
    if effective_cap is not None and state.total_count >= effective_cap:
        result.append(
            Violation(
                code="shift_cap",
                message=(
                    f"Already on {state.total_count} shift(s) — capped at "
                    f"{effective_cap} for this festival."
                ),
            )
        )

    # H8 — availability windows (only when the volunteer declared any)
    if state.availabilities:
        covered = any(
            av_start <= shift.start and av_end >= shift.end
            for av_start, av_end in state.availabilities
        )
        if not covered:
            result.append(
                Violation(
                    code="unavailable",
                    message="This volunteer is not available during this shift.",
                )
            )

    # H9 — team qualification (warning on manual path; solver never places unqualified)
    if state.team_qualified is False:
        result.append(
            Violation(
                code="not_qualified",
                message="This volunteer does not meet the team's requirements for this shift.",
                blocking=False,
            )
        )

    return result
