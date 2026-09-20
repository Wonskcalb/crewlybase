"""Auto-assignment solver — scarcity-first greedy + depth-1 repair.

solve(snapshot, mode) -> Plan is a pure function over plain dataclasses.
No ORM, no request, no clock inside solve(). load_snapshot() does all DB work.

See docs/specs/auto-assign.md for the full spec.
"""

import datetime
import hashlib
import heapq
import json
from dataclasses import dataclass

from django.utils import timezone as dj_tz
from django.utils.translation import gettext as _

# ── Scoring weights ───────────────────────────────────────────────────────────
# Module constants, not organizer-configurable rules. A weight that needs three
# decimal places to behave correctly is a weight nobody can defend.

W_TEAM_RANK_BASE = 100  # +100/(rank+1): 1st=100, 2nd=50, 3rd=33
W_CROSS_TEAM = 50  # cross-team shift (team=None), neutral bonus
W_FAIR_SHARE_PENALTY = -40  # per unit above (mean × (1 + tolerance))
W_AVAIL_SCARCITY = 15  # volunteer's window barely covers this shift
W_CONTINUITY = 25  # adjacent to a shift they already hold, same location
W_TEAMMATE = 20  # teammate_preference match
W_VETERAN_BASE = 10  # ×min(prior_editions, 3) for night/setup seats
W_CHURN = -1000  # ponytail: defined but inert in fill mode (no rebuild)

MAX_REPAIR_ATTEMPTS = 10_000


# ── Snapshot dataclasses ──────────────────────────────────────────────────────


@dataclass(frozen=True)
class ShiftRow:
    id: int
    team_id: int | None
    start: datetime.datetime
    end: datetime.datetime
    capacity: int
    location: str
    title: str
    festival_start: datetime.date  # first ops day — for veteran bonus
    festival_end: datetime.date  # last ops day


@dataclass(frozen=True)
class CandidateRow:
    application_id: int
    user_id: int
    full_name: str
    email: str
    teammate_preference: str
    applied_at: datetime.datetime
    # team_id -> rank (0-based). Missing = not a choice of this candidate.
    team_ranks: dict[int, int]
    # [(start, end)] — empty = always available
    availability: tuple[tuple[datetime.datetime, datetime.datetime], ...]
    max_shifts: int | None
    prior_editions: int
    # teams where every requirement is satisfied
    qualified_team_ids: frozenset[int]


@dataclass
class Snapshot:
    shifts: list[ShiftRow]
    candidates: list[CandidateRow]
    banned_ids: frozenset[int]
    # (shift_id, application_id) pairs the solver must not touch
    pinned: frozenset[tuple[int, int]]
    rules: dict  # rest_hours, max_shifts_festival, max_shifts_per_day, fair_share_tolerance
    input_fingerprint: str
    festival_id: int
    # team_ids that have ≥1 active requirement (for warning generation)
    teams_with_reqs: frozenset[int] = frozenset()


# ── Solver working state ──────────────────────────────────────────────────────


@dataclass
class SolverState:
    """Per-candidate in-memory tracking. Mutated during solve()."""

    # application_id -> sorted list of (start, end)
    assigned_intervals: dict[int, list[tuple[datetime.datetime, datetime.datetime]]]
    count_per_day: dict[int, dict[datetime.date, int]]
    total_count: dict[int, int]
    total_seconds: dict[int, float]
    # shift_id -> set of application_ids currently assigned
    shift_assignments: dict[int, set[int]]

    @classmethod
    def from_pinned(
        cls,
        candidates: list[CandidateRow],
        shifts: list[ShiftRow],
        pinned: frozenset[tuple[int, int]],
    ) -> "SolverState":
        shift_map = {s.id: s for s in shifts}
        state = cls(
            assigned_intervals={c.application_id: [] for c in candidates},
            count_per_day={c.application_id: {} for c in candidates},
            total_count={c.application_id: 0 for c in candidates},
            total_seconds={c.application_id: 0.0 for c in candidates},
            shift_assignments={s.id: set() for s in shifts},
        )
        for shift_id, app_id in pinned:
            if shift_id in shift_map and app_id in state.assigned_intervals:
                s = shift_map[shift_id]
                state._assign(app_id, shift_id, s.start, s.end)
        return state

    def _assign(
        self,
        app_id: int,
        shift_id: int,
        start: datetime.datetime,
        end: datetime.datetime,
    ) -> None:
        intervals = self.assigned_intervals[app_id]
        intervals.append((start, end))
        intervals.sort()
        day = dj_tz.localtime(start).date()
        self.count_per_day[app_id][day] = self.count_per_day[app_id].get(day, 0) + 1
        self.total_count[app_id] += 1
        self.total_seconds[app_id] += (end - start).total_seconds()
        self.shift_assignments[shift_id].add(app_id)

    def assign(self, candidate: CandidateRow, shift: ShiftRow) -> None:
        self._assign(candidate.application_id, shift.id, shift.start, shift.end)

    def unassign(self, candidate: CandidateRow, shift: ShiftRow) -> None:
        app_id = candidate.application_id
        self.assigned_intervals[app_id] = [
            (s, e)
            for s, e in self.assigned_intervals[app_id]
            if not (s == shift.start and e == shift.end)
        ]
        day = dj_tz.localtime(shift.start).date()
        self.count_per_day[app_id][day] = max(
            0, self.count_per_day[app_id].get(day, 0) - 1
        )
        self.total_count[app_id] = max(0, self.total_count[app_id] - 1)
        self.total_seconds[app_id] = max(
            0.0,
            self.total_seconds[app_id] - (shift.end - shift.start).total_seconds(),
        )
        self.shift_assignments[shift.id].discard(app_id)


# ── Plan / Report dataclasses ─────────────────────────────────────────────────


@dataclass
class AssignmentRecord:
    shift_id: int
    application_id: int
    volunteer: str
    score: int
    reasons: list[str]


@dataclass
class ClosestCandidate:
    application_id: int
    volunteer: str
    blocking: str


@dataclass
class UnfilledSeat:
    shift_id: int
    seats_missing: int
    blocked: dict[str, int]  # violation code -> count
    closest: list[ClosestCandidate]


@dataclass
class FairnessStats:
    mean_hours: float
    min_hours: float
    max_hours: float
    p90_hours: float
    over_tolerance: list[dict]


@dataclass
class RepairRecord:
    moved: str
    from_shift_id: int
    to_shift_id: int
    so_that: str


@dataclass
class Plan:
    mode: str
    input_fingerprint: str
    filled: int
    seats: int
    unfilled: int
    assignments: list[AssignmentRecord]
    unfilled_seats: list[UnfilledSeat]
    fairness: FairnessStats
    repairs: list[RepairRecord]
    warnings: list[str]


# ── Eligibility helpers ───────────────────────────────────────────────────────


def _overlaps_any(
    start: datetime.datetime,
    end: datetime.datetime,
    intervals: list[tuple[datetime.datetime, datetime.datetime]],
) -> bool:
    for s, e in intervals:
        if s < end and e > start:
            return True
    return False


def _rest_ok(
    start: datetime.datetime,
    end: datetime.datetime,
    intervals: list[tuple[datetime.datetime, datetime.datetime]],
    rest: datetime.timedelta,
) -> bool:
    for s, e in intervals:
        if e <= start and start - e < rest:
            return False
        if end <= s and s - end < rest:
            return False
    return True


def _available(
    start: datetime.datetime,
    end: datetime.datetime,
    availability: tuple,
) -> bool:
    if not availability:
        return True  # opt-out model: no windows = always available
    return any(av_start <= start and av_end >= end for av_start, av_end in availability)


def _qualifies_for_team(candidate: CandidateRow, shift: ShiftRow) -> bool:
    if shift.team_id is None:
        return True  # cross-team shift
    # If the team has no requirements in qualified_team_ids but also isn't in it,
    # we need a way to tell "no requirements" from "requirements not met".
    # Convention: qualified_team_ids contains team_id if qualified; a team with
    # NO requirements has every candidate qualify → loaded with all team_ids.
    return shift.team_id in candidate.qualified_team_ids


def _effective_cap(candidate: CandidateRow, max_festival: int | None) -> int | None:
    if candidate.max_shifts is not None:
        return (
            min(max_festival, candidate.max_shifts)
            if max_festival is not None
            else candidate.max_shifts
        )
    return max_festival


def _is_eligible(
    candidate: CandidateRow,
    shift: ShiftRow,
    state: SolverState,
    rules: dict,
) -> tuple[bool, str]:
    """(eligible, violation_code). Pure — reads state only."""
    app_id = candidate.application_id

    if (
        candidate.user_id in state.assigned_intervals
        and shift.id in state.shift_assignments.get(shift.id, set())
    ):
        return False, "overlap"  # already on this exact shift

    if app_id in state.shift_assignments.get(shift.id, set()):
        return False, "already_on_shift"

    intervals = state.assigned_intervals.get(app_id, [])

    if _overlaps_any(shift.start, shift.end, intervals):
        return False, "overlap"

    day = dj_tz.localtime(shift.start).date()
    max_per_day = rules.get("max_shifts_per_day")
    if (
        max_per_day is not None
        and state.count_per_day.get(app_id, {}).get(day, 0) >= max_per_day
    ):
        return False, "daily_cap"

    rest_hours = rules.get("rest_hours")
    if rest_hours is not None:
        rest = datetime.timedelta(hours=rest_hours)
        if not _rest_ok(shift.start, shift.end, intervals, rest):
            return False, "rest_period"

    cap = _effective_cap(candidate, rules.get("max_shifts_festival"))
    if cap is not None and state.total_count.get(app_id, 0) >= cap:
        return False, "shift_cap"

    if not _available(shift.start, shift.end, candidate.availability):
        return False, "unavailable"

    if not _qualifies_for_team(candidate, shift):
        return False, "not_qualified"

    return True, ""


# ── Scoring ───────────────────────────────────────────────────────────────────


def _score(
    candidate: CandidateRow,
    shift: ShiftRow,
    state: SolverState,
    mean_target_hours: float,
    tolerance: float,
    shift_candidate_names: set[str],  # full names/emails already on this shift
) -> tuple[int, list[str]]:
    """(score, reasons). Higher is better."""
    points = 0
    reasons: list[str] = []

    # Team preference
    if shift.team_id is None:
        points += W_CROSS_TEAM
    elif shift.team_id in candidate.team_ranks:
        rank = candidate.team_ranks[shift.team_id]
        bonus = W_TEAM_RANK_BASE // (rank + 1)
        points += bonus
        ordinal = ["1st", "2nd", "3rd", "4th", "5th"][min(rank, 4)]
        reasons.append(f"{ordinal} team choice")
    # Non-chosen team: +0, no reason (neutral, not negative)

    # Fair share penalty
    app_id = candidate.application_id
    assigned_seconds = state.total_seconds.get(app_id, 0.0)
    if mean_target_hours > 0:
        load_ratio = (assigned_seconds / 3600) / mean_target_hours
        excess = load_ratio - 1.0 - tolerance
        if excess > 0:
            penalty = int(W_FAIR_SHARE_PENALTY * excess)
            points += penalty
        else:
            reasons.append(
                f"below fair share ({int(assigned_seconds / 3600)} of ~{int(mean_target_hours)} h)"
            )

    # Availability scarcity: narrow window barely covers this shift
    if candidate.availability:
        for av_start, av_end in candidate.availability:
            if av_start <= shift.start and av_end >= shift.end:
                slack = (shift.start - av_start + av_end - shift.end).total_seconds()
                if slack <= 3600:  # ≤ 1h total slack around the shift
                    points += W_AVAIL_SCARCITY
                    reasons.append("scarce availability window")
                break

    # Continuity: adjacent to a shift they already hold at same location
    if shift.location:
        gap_limit = datetime.timedelta(minutes=60)
        for s, e in state.assigned_intervals.get(app_id, []):
            if (
                abs((shift.start - e).total_seconds()) <= gap_limit.total_seconds()
                or abs((s - shift.end).total_seconds()) <= gap_limit.total_seconds()
            ):
                points += W_CONTINUITY
                reasons.append("adjacent to their existing shift")
                break

    # Teammate preference
    pref = candidate.teammate_preference.lower()
    if pref:
        for name_or_email in shift_candidate_names:
            if name_or_email.lower() in pref or pref in name_or_email.lower():
                points += W_TEAMMATE
                reasons.append("teammate preference match")
                break

    # Veteran bonus for night/setup seats
    local_start = dj_tz.localtime(shift.start)
    is_night = 0 <= local_start.hour < 6
    is_setup = local_start.date() in (shift.festival_start, shift.festival_end)
    if (is_night or is_setup) and candidate.prior_editions > 0:
        bonus = W_VETERAN_BASE * min(candidate.prior_editions, 3)
        points += bonus
        reasons.append(f"veteran ({candidate.prior_editions} prior edition(s))")

    # Sort reasons by contribution (descending points is already implicit above)
    return points, reasons


# ── Load snapshot ─────────────────────────────────────────────────────────────


def load_snapshot(
    festival,
    team_ids: list[int] | None = None,
    date_from=None,
    date_to=None,
) -> Snapshot:
    """Fetch everything the solver needs in ≤ 8 queries."""
    from crewlybase.apps.applications.models import (
        Application,
        ApplicationStatus,
        ApplicationTeamChoice,
        Availability,
        FormAnswer,
    )
    from crewlybase.apps.festivals.models import TeamRequirement
    from crewlybase.apps.festivals.services import (
        banned_user_ids_for_festival,
        qualifies,
        rule_value,
    )
    from crewlybase.apps.scheduling.models import Assignment, Shift

    series_id = festival.series_id
    ops_start, ops_end = festival.ops_window

    # Q1: shifts
    shift_qs = Shift.objects.filter(festival=festival)
    if team_ids:
        shift_qs = shift_qs.filter(team_id__in=team_ids)
    if date_from:
        shift_qs = shift_qs.filter(start__date__gte=date_from)
    if date_to:
        shift_qs = shift_qs.filter(start__date__lte=date_to)
    raw_shifts = list(
        shift_qs.values(
            "id", "team_id", "start", "end", "capacity", "location", "title"
        )
    )

    # Q2: accepted applications
    raw_apps = list(
        Application.objects.filter(festival=festival, status=ApplicationStatus.ACCEPTED)
        .select_related("applicant")
        .values(
            "id",
            "applicant_id",
            "applicant__first_name",
            "applicant__last_name",
            "applicant__email",
            "teammate_preference",
            "applied_at",
            "max_shifts",
        )
    )
    app_ids = [a["id"] for a in raw_apps]

    # Q3: banned ids
    banned_ids = banned_user_ids_for_festival(festival)

    # Q4: team choices
    choices = list(
        ApplicationTeamChoice.objects.filter(application_id__in=app_ids)
        .values("application_id", "team_id", "order")
        .order_by("application_id", "order")
    )

    # Q5: availabilities
    avail_rows = list(
        Availability.objects.filter(application_id__in=app_ids).values(
            "application_id", "start", "end"
        )
    )

    # Q6: prior accepted edition counts (one query for all)
    from django.db.models import Count

    prior_counts = {
        row["applicant_id"]: row["n"]
        for row in Application.objects.filter(
            festival__series_id=series_id,
            status=ApplicationStatus.ACCEPTED,
        )
        .exclude(festival=festival)
        .values("applicant_id")
        .annotate(n=Count("pk"))
    }

    # Q7: team requirements + answers (resolve qualification at load time)
    team_id_set = {s["team_id"] for s in raw_shifts if s["team_id"] is not None}
    requirements = list(
        TeamRequirement.objects.filter(
            team_id__in=team_id_set,
            question__deleted_at__isnull=True,
        ).values("team_id", "question_id", "accepted")
    )
    # Group by team_id
    reqs_by_team: dict[int, list[dict]] = {}
    for r in requirements:
        reqs_by_team.setdefault(r["team_id"], []).append(r)

    # Q8 (part of Q6): answers for all candidates
    question_ids = {r["question_id"] for r in requirements}
    answers_by_app: dict[int, dict[int, str]] = {aid: {} for aid in app_ids}
    if question_ids:
        for fa in FormAnswer.objects.filter(
            application_id__in=app_ids, question_id__in=question_ids
        ).values("application_id", "question_id", "answer"):
            answers_by_app[fa["application_id"]][fa["question_id"]] = fa["answer"]

    # Pinned: existing assignments (all of them — solver preserves them)
    pinned_rows = list(
        Assignment.objects.filter(shift__festival=festival).values(
            "shift_id", "application_id"
        )
    )
    pinned = frozenset((p["shift_id"], p["application_id"]) for p in pinned_rows)

    # Rules
    rest_rule = rule_value(series_id, "min_rest_hours")
    cap_rule = rule_value(series_id, "max_shifts_per_festival")
    day_rule = rule_value(series_id, "max_assignments_per_day")
    tol_rule = rule_value(series_id, "fair_share_tolerance")
    rules = {
        "rest_hours": rest_rule["hours"] if rest_rule else None,
        "max_shifts_festival": cap_rule["max"] if cap_rule else None,
        "max_shifts_per_day": day_rule["max"] if day_rule else None,
        "fair_share_tolerance": (tol_rule["percent"] / 100.0) if tol_rule else 0.25,
    }

    # Build choices lookup
    choices_by_app: dict[int, dict[int, int]] = {}
    for ch in choices:
        choices_by_app.setdefault(ch["application_id"], {})[ch["team_id"]] = ch["order"]

    # Build availability lookup
    avail_by_app: dict[int, list] = {aid: [] for aid in app_ids}
    for av in avail_rows:
        avail_by_app[av["application_id"]].append((av["start"], av["end"]))

    # Resolve qualifications: for each candidate × team combination
    # A team with no requirements → candidate qualifies for it (all team_ids added)
    # We build qualified_team_ids per candidate
    teams_with_reqs = set(reqs_by_team.keys())
    # Teams in scope that have NO requirements → everyone qualifies
    teams_no_reqs = team_id_set - teams_with_reqs

    candidates = []
    for a in raw_apps:
        app_id = a["id"]
        app_answers = answers_by_app.get(app_id, {})
        qualified = set(teams_no_reqs)  # teams with no requirements
        for tid, reqs in reqs_by_team.items():
            if all(
                qualifies(app_answers.get(r["question_id"], ""), r["accepted"])
                for r in reqs
            ):
                qualified.add(tid)
        first = a["applicant__first_name"] or ""
        last = a["applicant__last_name"] or ""
        full_name = f"{first} {last}".strip() or a["applicant__email"]
        candidates.append(
            CandidateRow(
                application_id=app_id,
                user_id=a["applicant_id"],
                full_name=full_name,
                email=a["applicant__email"],
                teammate_preference=a["teammate_preference"] or "",
                applied_at=a["applied_at"],
                team_ranks=choices_by_app.get(app_id, {}),
                availability=tuple(sorted(avail_by_app.get(app_id, []))),
                max_shifts=a["max_shifts"],
                prior_editions=prior_counts.get(a["applicant_id"], 0),
                qualified_team_ids=frozenset(qualified),
            )
        )

    shifts = [
        ShiftRow(
            id=s["id"],
            team_id=s["team_id"],
            start=s["start"],
            end=s["end"],
            capacity=s["capacity"],
            location=s["location"] or "",
            title=s["title"] or "",
            festival_start=ops_start,
            festival_end=ops_end,
        )
        for s in raw_shifts
    ]

    # Fingerprint: deterministic hash over inputs
    fp_data = {
        "shift_ids": sorted(s["id"] for s in raw_shifts),
        "app_ids": sorted(app_ids),
        "pinned": sorted(
            pinned_rows, key=lambda x: (x["shift_id"], x["application_id"])
        ),
        "rules": rules,
    }
    fingerprint = (
        "sha256:"
        + hashlib.sha256(
            json.dumps(fp_data, sort_keys=True, default=str).encode()
        ).hexdigest()[:16]
    )

    return Snapshot(
        shifts=shifts,
        candidates=candidates,
        banned_ids=frozenset(banned_ids),
        pinned=pinned,
        rules=rules,
        input_fingerprint=fingerprint,
        festival_id=festival.pk,
        teams_with_reqs=frozenset(reqs_by_team.keys()),
    )


# ── Solver ────────────────────────────────────────────────────────────────────


def solve(snapshot: Snapshot) -> Plan:
    """Fill empty seats. Pure function: same inputs → same output, byte for byte."""
    shifts = snapshot.shifts
    candidates = snapshot.candidates
    rules = snapshot.rules
    banned_ids = snapshot.banned_ids
    pinned = snapshot.pinned

    # Work only on candidates not banned
    live_candidates = [c for c in candidates if c.user_id not in banned_ids]

    # Initial state from pinned assignments
    state = SolverState.from_pinned(candidates, shifts, pinned)

    # Mean target hours for fair-share scoring
    total_capacity_seconds = sum(
        (s.end - s.start).total_seconds() * s.capacity for s in shifts
    )
    n_candidates = len(live_candidates) or 1
    mean_target_hours = (total_capacity_seconds / 3600) / n_candidates
    tolerance = rules.get("fair_share_tolerance", 0.25)

    # Expand shifts into individual seats
    # seat = (shift, seat_idx)
    # seats_remaining[shift_id] = how many seats still need filling
    seats_remaining: dict[int, int] = {}
    for s in shifts:
        # Count pinned assignments for this shift
        pinned_count = sum(1 for (sid, _pinned_score) in pinned if sid == s.id)
        open_seats = max(0, s.capacity - pinned_count)
        # Subtract any live solver assignments (starts at 0)
        seats_remaining[s.id] = open_seats

    # Index structures
    shift_map = {s.id: s for s in shifts}
    candidate_map = {c.application_id: c for c in live_candidates}

    # Assignments made during this run (not pinned): list of (shift_id, application_id)
    new_assignments: list[tuple[int, int]] = []

    def count_eligible(shift: ShiftRow) -> int:
        return sum(
            1 for c in live_candidates if _is_eligible(c, shift, state, rules)[0]
        )

    # Build initial heap: (eligible_count, start, shift_id, seat_idx)
    heap: list[tuple[int, datetime.datetime, int, int]] = []
    for s in shifts:
        for seat_idx in range(seats_remaining[s.id]):
            n = count_eligible(s)
            heapq.heappush(heap, (n, s.start, s.id, seat_idx))

    # Track which (shift_id, seat_idx) pairs have been filled or are stale
    # We use seats_remaining as the authority: filled when remaining drops to 0.
    filled_seats: dict[int, int] = {
        s.id: 0 for s in shifts
    }  # shift_id -> filled count this run

    # ── Fill phase ────────────────────────────────────────────────────────────
    assignments_made: list[AssignmentRecord] = []
    unfilled: dict[int, dict[str, int]] = {}  # shift_id -> {code: count}

    while heap:
        n_stored, _start, shift_id, seat_idx = heapq.heappop(heap)
        shift = shift_map[shift_id]

        # Check if this seat slot is still needed
        if filled_seats[shift_id] >= seats_remaining[shift_id]:
            continue  # all seats for this shift already filled

        # Recompute eligibility count (lazy refresh)
        n_fresh = count_eligible(shift)
        if n_fresh < n_stored:
            # Stale — re-queue with fresh count
            heapq.heappush(heap, (n_fresh, shift.start, shift_id, seat_idx))
            continue

        # Find best candidate
        eligible = [
            c for c in live_candidates if _is_eligible(c, shift, state, rules)[0]
        ]
        if not eligible:
            # Record unfilled
            if shift_id not in unfilled:
                # Tally violation codes
                codes: dict[str, int] = {}
                for c in live_candidates:
                    if c.user_id in banned_ids:
                        codes["banned"] = codes.get("banned", 0) + 1
                        continue
                    _ok, code = _is_eligible(c, shift, state, rules)
                    if code:
                        codes[code] = codes.get(code, 0) + 1
                unfilled[shift_id] = codes
            continue

        # Score all eligible candidates
        shift_app_ids = state.shift_assignments.get(shift_id, set())
        shift_names: set[str] = set()
        for app_id in shift_app_ids:
            c = candidate_map.get(app_id)
            if c:
                shift_names.add(c.full_name.lower())
                shift_names.add(c.email.lower())

        scored = []
        for c in eligible:
            pts, reasons = _score(
                c, shift, state, mean_target_hours, tolerance, shift_names
            )
            # Tie-break: lowest total_count → earliest applied_at → lowest application_id
            scored.append(
                (
                    -pts,  # negate: heapq is min-heap
                    state.total_count.get(c.application_id, 0),
                    c.applied_at,
                    c.application_id,
                    c,
                    pts,
                    reasons,
                )
            )
        scored.sort()
        best = scored[0]
        best_candidate: CandidateRow = best[4]
        best_score: int = best[5]
        best_reasons: list[str] = best[6]

        state.assign(best_candidate, shift)
        new_assignments.append((shift_id, best_candidate.application_id))
        filled_seats[shift_id] += 1
        assignments_made.append(
            AssignmentRecord(
                shift_id=shift_id,
                application_id=best_candidate.application_id,
                volunteer=best_candidate.full_name,
                score=best_score,
                reasons=best_reasons,
            )
        )

    # ── Repair phase ─────────────────────────────────────────────────────────
    repairs: list[RepairRecord] = []
    score_evals = 0
    new_assignment_set = set(new_assignments)

    for shift_id, codes in list(unfilled.items()):
        if score_evals >= MAX_REPAIR_ATTEMPTS:
            break
        shift = shift_map[shift_id]

        # Find candidates blocked by exactly one constraint
        for candidate in live_candidates:
            if score_evals >= MAX_REPAIR_ATTEMPTS:
                break
            ok, code = _is_eligible(candidate, shift, state, rules)
            if ok:
                continue

            # Try each of this candidate's assignments that might cause the conflict
            for prev_shift_id, prev_app_id in list(new_assignment_set):
                if prev_app_id != candidate.application_id:
                    continue
                score_evals += 1
                if score_evals >= MAX_REPAIR_ATTEMPTS:
                    break
                prev_shift = shift_map.get(prev_shift_id)
                if prev_shift is None:
                    continue

                # Tentatively unassign candidate from prev_shift
                state.unassign(candidate, prev_shift)
                ok_now, _code = _is_eligible(candidate, shift, state, rules)
                if not ok_now:
                    state.assign(candidate, prev_shift)
                    continue

                # Find a replacement for prev_shift
                replacements = [
                    c
                    for c in live_candidates
                    if c.application_id != candidate.application_id
                    and _is_eligible(c, prev_shift, state, rules)[0]
                ]
                score_evals += len(replacements)
                if not replacements:
                    state.assign(candidate, prev_shift)
                    continue

                # Pick best replacement
                shift_names_prev: set[str] = set()
                for aid in state.shift_assignments.get(prev_shift_id, set()):
                    rc = candidate_map.get(aid)
                    if rc:
                        shift_names_prev.add(rc.full_name.lower())

                _ps: ShiftRow = prev_shift  # narrow: None branch continued above
                best_rep = max(
                    replacements,
                    key=lambda c: _score(
                        c, _ps, state, mean_target_hours, tolerance, shift_names_prev
                    )[0],
                )
                # Commit the repair
                state.assign(candidate, shift)
                state.assign(best_rep, prev_shift)
                new_assignment_set.discard((prev_shift_id, candidate.application_id))
                new_assignment_set.add((shift_id, candidate.application_id))
                new_assignment_set.add((prev_shift_id, best_rep.application_id))
                new_assignments.append((shift_id, candidate.application_id))
                new_assignments.append((prev_shift_id, best_rep.application_id))
                filled_seats[shift_id] = filled_seats.get(shift_id, 0) + 1

                pts_rep, reasons_rep = _score(
                    best_rep,
                    prev_shift,
                    state,
                    mean_target_hours,
                    tolerance,
                    shift_names_prev,
                )
                assignments_made.append(
                    AssignmentRecord(
                        shift_id=prev_shift_id,
                        application_id=best_rep.application_id,
                        volunteer=best_rep.full_name,
                        score=pts_rep,
                        reasons=reasons_rep,
                    )
                )
                pts_c, reasons_c = _score(
                    candidate, shift, state, mean_target_hours, tolerance, set()
                )
                assignments_made.append(
                    AssignmentRecord(
                        shift_id=shift_id,
                        application_id=candidate.application_id,
                        volunteer=candidate.full_name,
                        score=pts_c,
                        reasons=reasons_c,
                    )
                )
                repairs.append(
                    RepairRecord(
                        moved=candidate.full_name,
                        from_shift_id=prev_shift_id,
                        to_shift_id=shift_id,
                        so_that=f"{best_rep.full_name} could take shift {prev_shift_id}",
                    )
                )
                del unfilled[shift_id]
                break

    # ── Report ────────────────────────────────────────────────────────────────

    # Re-tally unfilled after repairs
    unfilled_seats: list[UnfilledSeat] = []
    for shift_id, codes in unfilled.items():
        shift = shift_map[shift_id]
        open_seats = seats_remaining.get(shift_id, 0)
        filled_this = filled_seats.get(shift_id, 0)
        missing = max(0, open_seats - filled_this)
        if missing == 0:
            continue

        # closest: candidates blocked by exactly one thing
        closest = []
        for c in live_candidates:
            if c.user_id in banned_ids:
                continue
            ok, code = _is_eligible(c, shift, state, rules)
            if not ok and code:
                # Check if removing just this one constraint would make them eligible
                # Simplification: list as "closest" any candidate blocked by a single code
                closest.append(
                    ClosestCandidate(
                        application_id=c.application_id,
                        volunteer=c.full_name,
                        blocking=code,
                    )
                )
        unfilled_seats.append(
            UnfilledSeat(
                shift_id=shift_id,
                seats_missing=missing,
                blocked=codes,
                closest=closest[:5],  # top 5 near-misses
            )
        )

    # Fairness stats
    all_hours = [
        state.total_seconds.get(c.application_id, 0) / 3600 for c in live_candidates
    ]
    if all_hours:
        all_hours_sorted = sorted(all_hours)
        mean_h = sum(all_hours) / len(all_hours)
        p90_h = all_hours_sorted[int(len(all_hours_sorted) * 0.9)]
        over_tol = [
            {
                "application_id": c.application_id,
                "hours": state.total_seconds.get(c.application_id, 0) / 3600,
            }
            for c in live_candidates
            if mean_h > 0
            and (state.total_seconds.get(c.application_id, 0) / 3600)
            > mean_h * (1 + tolerance)
        ]
        fairness = FairnessStats(
            mean_hours=round(mean_h, 1),
            min_hours=round(all_hours_sorted[0], 1),
            max_hours=round(all_hours_sorted[-1], 1),
            p90_hours=round(p90_h, 1),
            over_tolerance=over_tol,
        )
    else:
        fairness = FairnessStats(0, 0, 0, 0, [])

    # Warnings
    warnings = _build_warnings(snapshot, state)

    total_seats = sum(max(0, seats_remaining.get(s.id, 0)) for s in shifts)
    total_filled = sum(filled_seats.get(s.id, 0) for s in shifts)

    return Plan(
        mode="fill",
        input_fingerprint=snapshot.input_fingerprint,
        filled=total_filled,
        seats=total_seats,
        unfilled=total_seats - total_filled,
        assignments=assignments_made,
        unfilled_seats=unfilled_seats,
        fairness=fairness,
        repairs=repairs,
        warnings=warnings,
    )


def _build_warnings(snapshot: Snapshot, state: SolverState) -> list[str]:
    warnings = []
    live_candidates = [
        c for c in snapshot.candidates if c.user_id not in snapshot.banned_ids
    ]

    # Volunteers with no assignment at all
    unassigned = [
        c for c in live_candidates if state.total_count.get(c.application_id, 0) == 0
    ]
    if unassigned:
        warnings.append(
            _("%(count)s volunteers have no assignment at all")
            % {"count": len(unassigned)}
        )

    # Understaffed teams (>30% unfilled)
    from collections import defaultdict

    team_seats: dict[int | None, int] = defaultdict(int)
    team_unfilled: dict[int | None, int] = defaultdict(int)
    for s in snapshot.shifts:
        total = s.capacity
        pinned_here = sum(1 for (sid, _pinned_score) in snapshot.pinned if sid == s.id)
        filled = pinned_here + state.shift_assignments.get(s.id, set()).__len__()
        team_seats[s.team_id] += total
        team_unfilled[s.team_id] += max(0, total - filled)
    for team_id, seats in team_seats.items():
        if seats > 0 and team_unfilled.get(team_id, 0) / seats > 0.3:
            pct = int(100 * team_unfilled[team_id] / seats)
            warnings.append(
                _("Team id=%(team_id)s is %(pct)s%% understaffed")
                % {"team_id": team_id, "pct": pct}
            )

    # Over-restrictive requirements (uses pre-loaded snapshot data — no DB call)
    warned_teams: set[int] = set()
    for s in snapshot.shifts:
        if s.team_id is None or s.team_id in warned_teams:
            continue
        if s.team_id in snapshot.teams_with_reqs:
            qualified_count = sum(
                1 for c in live_candidates if s.team_id in c.qualified_team_ids
            )
            if qualified_count < len(live_candidates) * 0.1:
                warnings.append(
                    _(
                        "Team id=%(team_id)s has requirements; only %(qualified)s of %(total)s volunteers qualify"
                    )
                    % {
                        "team_id": s.team_id,
                        "qualified": qualified_count,
                        "total": len(live_candidates),
                    }
                )
            warned_teams.add(s.team_id)

    return warnings
