import datetime

from django.contrib.auth.models import User
from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils import timezone as dj_tz
from django.utils.translation import gettext_lazy as _

from crewlybase.apps.applications.models import (
    Application,
    ApplicationStatus,
    Availability,
)
from crewlybase.apps.festivals.models import (
    Festival,
    FestivalStatus,
    FestivalTeam,
    TeamRequirement,
)
from crewlybase.apps.festivals.services import (
    banned_user_ids_for_festival,
    is_festival_admin,
    qualifies,
    rule_value,
)
from crewlybase.apps.journal.services import journal
from crewlybase.apps.scheduling.eligibility import EligibilityState, violations
from crewlybase.apps.scheduling.models import Assignment, Shift

MAX_REPEAT_DAYS = 60
MAX_SHIFTS_PER_CREATE = 200
MAX_SHIFT_DURATION = datetime.timedelta(hours=24)


def _check_admin(user: User, festival: Festival) -> None:
    if not is_festival_admin(user, festival):
        raise ValidationError({"festival": _("You are not an admin of this festival.")})
    if festival.status == FestivalStatus.CLOSED:
        raise ValidationError({"festival": _("This festival is closed.")})


def _check_window(festival: Festival, start: datetime.datetime, end: datetime.datetime):
    """A shift must start inside the window and last at most a day.

    The end is deliberately unchecked: a night shift on the last operational day
    ends the morning after it, and that is normal, not an overflow.
    """
    if end <= start:
        raise ValidationError({"end": _("end must be after start.")})
    if end - start > MAX_SHIFT_DURATION:
        raise ValidationError({"end": _("A shift cannot last more than 24 hours.")})
    ops_start, ops_end = festival.ops_window
    day = dj_tz.localtime(start).date()
    if day < ops_start:
        raise ValidationError(
            {
                "start": _("Shift starts before the operational window (%(date)s).")
                % {"date": ops_start}
            }
        )
    if day > ops_end:
        raise ValidationError(
            {
                "start": _("Shift starts after the operational window (%(date)s).")
                % {"date": ops_end}
            }
        )


def _same_time_next_days(dt: datetime.datetime, days: int) -> datetime.datetime:
    """The same wall clock, `days` later — adding a timedelta would drift over DST."""
    local = dj_tz.localtime(dt)
    return dj_tz.make_aware(
        datetime.datetime.combine(
            local.date() + datetime.timedelta(days=days), local.time()
        )
    )


def _slots(
    start: datetime.datetime, end: datetime.datetime, slot_minutes: int | None
) -> list[tuple[datetime.datetime, datetime.datetime]]:
    """Cut [start, end) into back-to-back shifts of `slot_minutes`.

    The last slot absorbs whatever does not divide evenly rather than leaving a
    runt: 16:00→19:15 by 1h gives 16–17, 17–18, 18–19:15. No split when
    `slot_minutes` is unset or longer than the window.
    """
    # ponytail: one rule, no threshold. Add a keep/merge choice if anyone
    # actually wants the short tail shift.
    if not slot_minutes or slot_minutes <= 0:
        return [(start, end)]
    step = datetime.timedelta(minutes=slot_minutes)
    out = []
    cursor = start
    while end - cursor >= 2 * step:
        out.append((cursor, cursor + step))
        cursor += step
    out.append((cursor, end))
    return out


def _resolve_team(festival: Festival, team_id: int | None) -> FestivalTeam | None:
    if team_id is None:
        return None
    team = FestivalTeam.objects.filter(pk=team_id, festival=festival).first()
    if team is None:
        raise ValidationError({"team_id": _("Team not found in this festival.")})
    return team


def list_shifts(
    festival: Festival,
    team_id: int | None = None,
    date_from: datetime.date | None = None,
    date_to: datetime.date | None = None,
):
    qs = (
        Shift.objects.filter(festival=festival)
        .select_related("team")
        .prefetch_related("assignments__application__applicant")
    )
    if team_id is not None:
        qs = qs.filter(team_id=team_id)
    if date_from is not None:
        qs = qs.filter(start__date__gte=date_from)
    if date_to is not None:
        qs = qs.filter(start__date__lte=date_to)
    return qs


def create_shift(
    user: User,
    festival: Festival,
    start: datetime.datetime,
    end: datetime.datetime,
    team_id: int | None = None,
    title: str = "",
    capacity: int = 1,
    location: str = "",
    notes: str = "",
    extra_days: list[datetime.date] | None = None,
    slot_minutes: int | None = None,
) -> list[Shift]:
    """Create the whole matrix at once: one row per day, one column per slot.

    `start`/`end` describe the window covered on the anchor day and may end the
    next morning. `extra_days` repeats that window on other days, `slot_minutes`
    cuts each window into back-to-back shifts.
    """
    _check_admin(user, festival)
    team = _resolve_team(festival, team_id)
    _check_window(festival, start, end)

    anchor = dj_tz.localtime(start).date()
    offsets = sorted(
        {0} | {(day - anchor).days for day in (extra_days or []) if day != anchor}
    )
    if len(offsets) > MAX_REPEAT_DAYS:
        raise ValidationError(
            {
                "extra_days": _("Cannot spread over more than %(max)s days.")
                % {"max": MAX_REPEAT_DAYS}
            }
        )

    windows = []
    for offset in offsets:
        day_start = _same_time_next_days(start, offset)
        day_end = _same_time_next_days(end, offset)
        # Every day is checked, not just the ends: the set is arbitrary.
        _check_window(festival, day_start, day_end)
        windows.append((day_start, day_end))

    rows = [
        slot
        for day_start, day_end in windows
        for slot in _slots(day_start, day_end, slot_minutes)
    ]
    if len(rows) > MAX_SHIFTS_PER_CREATE:
        raise ValidationError(
            {
                "slot_minutes": _(
                    "That would create %(count)s shifts, more than the %(max)s allowed at once."
                )
                % {"count": len(rows), "max": MAX_SHIFTS_PER_CREATE}
            }
        )

    shifts = [
        Shift(
            festival=festival,
            team=team,
            title=title,
            start=slot_start,
            end=slot_end,
            capacity=capacity,
            location=location,
            notes=notes,
        )
        for slot_start, slot_end in rows
    ]
    label = f"Created {len(shifts)} shift{'s' if len(shifts) > 1 else ''}"
    with journal(user, label, festival=festival):
        # Saved one by one rather than bulk_create: the journal listens on
        # post_save, and bulk_create does not emit it.
        for shift in shifts:
            shift.save()
    return shifts


def update_shift(
    user: User,
    shift: Shift,
    start: datetime.datetime,
    end: datetime.datetime,
    team_id: int | None = None,
    title: str = "",
    capacity: int = 1,
    location: str = "",
    notes: str = "",
) -> Shift:
    festival = shift.festival
    _check_admin(user, festival)
    team = _resolve_team(festival, team_id)
    _check_window(festival, start, end)
    with journal(user, f"Edited shift {shift}", festival=festival):
        shift.team = team
        shift.title = title
        shift.start = start
        shift.end = end
        shift.capacity = capacity
        shift.location = location
        shift.notes = notes
        shift.save()
    return shift


def delete_shift(user: User, shift: Shift) -> None:
    _check_admin(user, shift.festival)
    with journal(user, f"Deleted shift {shift}", festival=shift.festival):
        # A soft-deleted parent no longer cascades — Django only cascades on a
        # hard delete — so the assignments come along explicitly, in the same
        # entry, and undo brings the whole shift back staffed.
        for assignment in shift.assignments.all():
            assignment.delete()
        shift.delete()


# ── Assignments ───────────────────────────────────────────────────────────────


def list_assignable(festival: Festival):
    """Accepted applicants — the only people who can be put on a shift."""
    return (
        Application.objects.filter(festival=festival, status=ApplicationStatus.ACCEPTED)
        .select_related("applicant")
        .prefetch_related("team_choices")
        .order_by("applicant__first_name", "applicant__last_name")
    )


def _volunteer_name(application: Application) -> str:
    return application.applicant.get_full_name() or application.applicant.email


def _resolve_applicant(festival: Festival, application_id: int) -> Application:
    application = Application.objects.filter(
        pk=application_id, festival=festival
    ).first()
    if application is None:
        raise ValidationError(
            {"application_id": _("Applicant not found in this festival.")}
        )
    if application.status != ApplicationStatus.ACCEPTED:
        raise ValidationError(
            {"application_id": _("Only accepted applicants can be assigned.")}
        )
    return application


def _build_eligibility_state(
    application: Application,
    shift: Shift,
    live,  # pre-filtered Assignment queryset (excluded ids already removed)
) -> EligibilityState:
    """Build EligibilityState from DB for one-off manual checks."""
    series_id = shift.festival.series_id

    # Existing assignments for this application (excl. excluded ids, excl. target shift)
    existing_assignments = list(
        live.filter(application=application)
        .exclude(shift=shift)
        .select_related("shift")
    )
    application_intervals = [
        (a.shift.start, a.shift.end, str(a.shift)) for a in existing_assignments
    ]
    assignments_per_day: dict = {}
    for a in existing_assignments:
        day = dj_tz.localtime(a.shift.start).date()
        assignments_per_day[day] = assignments_per_day.get(day, 0) + 1

    # Shift occupancy
    occupant_qs = live.filter(shift=shift).select_related("application__applicant")
    shift_occupants_str = ", ".join(_volunteer_name(a.application) for a in occupant_qs)

    # Rules
    rest_rule = rule_value(series_id, "min_rest_hours")
    cap_rule = rule_value(series_id, "max_shifts_per_festival")
    day_rule = rule_value(series_id, "max_assignments_per_day")

    # Availability windows
    avail_qs = Availability.objects.filter(application=application)
    availabilities = [(av.start, av.end) for av in avail_qs]

    # Team qualification (H9)
    team_qualified: bool | None = None
    if shift.team_id is not None:
        reqs = list(
            TeamRequirement.objects.filter(
                team_id=shift.team_id,
                question__deleted_at__isnull=True,
            ).select_related("question")
        )
        if reqs:
            answers = {
                fa.question_id: fa.answer
                for fa in application.answers.filter(
                    question_id__in=[r.question_id for r in reqs]
                )
            }
            team_qualified = all(
                qualifies(answers.get(r.question_id, ""), r.accepted) for r in reqs
            )

    return EligibilityState(
        banned_ids=banned_user_ids_for_festival(shift.festival),
        application_intervals=application_intervals,
        assignments_per_day=assignments_per_day,
        total_count=len(existing_assignments),
        shift_occupancy=occupant_qs.count(),
        shift_occupants_str=shift_occupants_str,
        rest_hours=rest_rule["hours"] if rest_rule else None,
        max_shifts_festival=cap_rule["max"] if cap_rule else None,
        max_shifts_per_day=day_rule["max"] if day_rule else None,
        application_max_shifts=application.max_shifts,
        availabilities=availabilities,
        team_qualified=team_qualified,
    )


def _check_assignable(
    application: Application,
    shift: Shift,
    exclude_assignment_ids: tuple[int, ...] = (),
) -> None:
    """Can this volunteer take this shift?

    Shared by assigning, moving and swapping. `exclude_assignment_ids` are the
    rows about to be moved off: during a swap each side has to be judged as if
    the other had already stepped aside, or every swap looks like a clash with
    itself.

    Delegates to eligibility.violations() so the solver uses the same rules.
    H9 (qualification) is a warning on this path — admins can override with
    knowledge the solver cannot have.
    """
    live = Assignment.objects.exclude(pk__in=exclude_assignment_ids)

    # "Already assigned" is a special case outside violations(): it's not a
    # capacity or overlap issue — the row already exists and must be revived.
    if live.filter(shift=shift, application=application).exists():
        raise ValidationError({"application_id": _("Already assigned to this shift.")})

    state = _build_eligibility_state(application, shift, live)
    viols = violations(application, shift, state)

    # Blocking violations become ValidationErrors. Non-blocking (H9) are warnings
    # on the manual path — the admin answers for them, and the journal records it.
    blocking = [v for v in viols if v.blocking]
    if blocking:
        # First violation wins — same single-error UX as before.
        v = blocking[0]
        key = "application_id" if v.code != "capacity" else "shift"
        raise ValidationError({key: v.message})


def assign_volunteer(user: User, shift: Shift, application_id: int) -> Assignment:
    festival = shift.festival
    _check_admin(user, festival)
    application = _resolve_applicant(festival, application_id)

    # all_objects: a removed assignment still holds the unique (shift, applicant)
    # slot, so it gets revived rather than duplicated.
    existing = Assignment.all_objects.filter(
        shift=shift, application=application
    ).first()
    _check_assignable(application, shift)

    name = _volunteer_name(application)
    with journal(user, f"Assigned {name} to {shift}", festival=festival):
        if existing is not None:
            # Reviving keeps the pk, and with it the row's journal history.
            existing.deleted_at = None
            existing.save(update_fields=["deleted_at"])
            return existing
        return Assignment.objects.create(shift=shift, application=application)


def _clear_stale_slot(application: Application, shift: Shift, keep_pk: int) -> None:
    """Drop a dead row holding the unique (shift, applicant) slot we are moving into.

    Someone removed from a shift leaves a soft-deleted row behind; moving them
    back onto it would hit the unique constraint. That row's history is about to
    be superseded, so it goes for real — and outside the journal, which refuses
    hard deletes of tracked rows mid-action.
    """
    Assignment.all_objects.filter(
        shift=shift, application=application, deleted_at__isnull=False
    ).exclude(pk=keep_pk).delete()


def move_assignment(
    user: User,
    assignment: Assignment,
    target_shift: Shift,
    swap_with_application_id: int | None = None,
) -> Assignment:
    """Move a volunteer to another shift, optionally swapping with an occupant.

    No cascading auto-resolution. A solver that shuffles third parties to make
    room quietly undoes a hand-tuned schedule and is impossible to explain
    afterwards; a swap the admin named explicitly reads clearly in the journal.
    When the target is full, the error names its occupants so the UI can offer
    exactly that.
    """
    festival = target_shift.festival
    _check_admin(user, festival)
    if assignment.shift.festival_id != festival.pk:
        raise ValidationError(
            {"target_shift_id": _("Both shifts must belong to the same festival.")}
        )
    if assignment.shift_id == target_shift.pk:
        raise ValidationError(
            {"target_shift_id": _("This volunteer is already on that shift.")}
        )

    moving = assignment.application
    origin = assignment.shift

    if swap_with_application_id is None:
        _check_assignable(moving, target_shift, exclude_assignment_ids=(assignment.pk,))
        _clear_stale_slot(moving, target_shift, assignment.pk)
        label = f"Moved {_volunteer_name(moving)} to {target_shift}"
        with journal(user, label, festival=festival):
            assignment.shift = target_shift
            assignment.save(update_fields=["shift"])
        return assignment

    counterpart = Assignment.objects.filter(
        shift=target_shift, application_id=swap_with_application_id
    ).first()
    if counterpart is None:
        raise ValidationError(
            {
                "swap_with_application_id": _(
                    "That volunteer is not on the target shift."
                )
            }
        )
    both = (assignment.pk, counterpart.pk)
    _check_assignable(moving, target_shift, exclude_assignment_ids=both)
    _check_assignable(counterpart.application, origin, exclude_assignment_ids=both)
    _clear_stale_slot(moving, target_shift, assignment.pk)
    _clear_stale_slot(counterpart.application, origin, counterpart.pk)

    label = (
        f"Swapped {_volunteer_name(moving)} and "
        f"{_volunteer_name(counterpart.application)}"
    )
    with journal(user, label, festival=festival):
        assignment.shift = target_shift
        assignment.save(update_fields=["shift"])
        counterpart.shift = origin
        counterpart.save(update_fields=["shift"])
    return assignment


def unassign_volunteer(user: User, shift: Shift, application_id: int) -> None:
    _check_admin(user, shift.festival)
    assignment = Assignment.objects.filter(
        shift=shift, application_id=application_id
    ).first()
    if assignment is None:
        return
    name = _volunteer_name(assignment.application)
    with journal(user, f"Unassigned {name} from {shift}", festival=shift.festival):
        assignment.delete()


# ── Volunteer view ────────────────────────────────────────────────────────────


def list_my_assignments(user: User):
    """Every shift this user is on, across all festivals, soonest first.

    Assignment-shaped rather than Shift-shaped: the volunteer view now needs the
    row's own state (is it up for grabs?) and its id, which a Shift cannot carry
    without a second query per row.
    """
    return (
        Assignment.objects.filter(application__applicant=user)
        .select_related("shift__team", "shift__festival")
        .order_by("shift__start", "shift_id")
    )


def list_my_shifts(user: User):
    """The same schedule, as plain shifts — what the calendar export wants."""
    return [a.shift for a in list_my_assignments(user)]


def _ics_escape(text: str) -> str:
    return (
        text.replace("\\", "\\\\")
        .replace(";", "\\;")
        .replace(",", "\\,")
        .replace("\n", "\\n")
    )


def _ics_stamp(value: datetime.datetime) -> str:
    return value.astimezone(datetime.UTC).strftime("%Y%m%dT%H%M%SZ")


def build_ics(shifts) -> str:
    """Minimal RFC 5545 calendar — enough for Apple, Google and Outlook to import."""
    now = _ics_stamp(dj_tz.now())
    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Crewlybase//Schedule//EN",
        "CALSCALE:GREGORIAN",
    ]
    for shift in shifts:
        label = shift.title or (shift.team.name if shift.team_id else "Shift")
        lines += [
            "BEGIN:VEVENT",
            f"UID:shift-{shift.pk}@crewlybase",
            f"DTSTAMP:{now}",
            f"DTSTART:{_ics_stamp(shift.start)}",
            f"DTEND:{_ics_stamp(shift.end)}",
            f"SUMMARY:{_ics_escape(f'{label} — {shift.festival.name}')}",
        ]
        if shift.location:
            lines.append(f"LOCATION:{_ics_escape(shift.location)}")
        if shift.notes:
            lines.append(f"DESCRIPTION:{_ics_escape(shift.notes)}")
        lines.append("END:VEVENT")
    lines.append("END:VCALENDAR")
    return "\r\n".join(lines) + "\r\n"


# ── Volunteer-to-volunteer swaps ──────────────────────────────────────────────


def _own_assignment(user: User, assignment: Assignment) -> Application:
    if assignment.application.applicant_id != user.pk:
        raise ValidationError({"assignment": _("This is not your shift.")})
    return assignment.application


def _check_swappable(shift: Shift) -> None:
    """Gates that apply to both sides of a swap: team lock, and the freeze date."""
    festival = shift.festival
    if festival.status == FestivalStatus.CLOSED:
        raise ValidationError({"festival": _("This festival is closed.")})
    if shift.team_id is not None and shift.team.swap_locked:
        raise ValidationError(
            {
                "shift": _("%(team)s shifts cannot be swapped between volunteers.")
                % {"team": shift.team.name}
            }
        )
    freeze = rule_value(festival.series_id, "swap_freeze_days_before")
    if freeze is not None:
        deadline = festival.start_date - datetime.timedelta(days=freeze["days"])
        if dj_tz.now().date() >= deadline:
            raise ValidationError(
                {
                    "shift": _("Swaps closed on %(deadline)s; ask an admin instead.")
                    % {"deadline": deadline}
                }
            )


def can_offer_swap(shift: Shift) -> bool:
    """_check_swappable as a boolean — the UI hides the button rather than
    letting someone press it into an error."""
    try:
        _check_swappable(shift)
    except ValidationError:
        return False
    return True


def offer_swap(user: User, assignment: Assignment, open_for_swap: bool) -> Assignment:
    """The holder puts their shift up for grabs, or takes the offer back."""
    _own_assignment(user, assignment)
    _check_swappable(assignment.shift)
    assignment.open_for_swap = open_for_swap
    assignment.save(update_fields=["open_for_swap"])
    return assignment


def list_open_swaps(user: User, festival: Festival):
    """Offered shifts this volunteer could actually take — the rest is noise."""
    mine = Application.objects.filter(
        festival=festival, applicant=user, status=ApplicationStatus.ACCEPTED
    ).first()
    if mine is None:
        return []
    offers = (
        Assignment.objects.filter(open_for_swap=True, shift__festival=festival)
        .exclude(application=mine)
        .select_related("shift__team", "application__applicant")
    )
    takeable = []
    for offer in offers:
        try:
            _check_swappable(offer.shift)
            _check_assignable(mine, offer.shift, exclude_assignment_ids=(offer.pk,))
        except ValidationError:
            continue
        takeable.append(offer)
    return takeable


def take_swap(user: User, assignment: Assignment) -> Assignment:
    """Take over an offered shift. First come, first served — no approval step."""
    festival = assignment.shift.festival
    taker = Application.objects.filter(
        festival=festival, applicant=user, status=ApplicationStatus.ACCEPTED
    ).first()
    if taker is None:
        raise ValidationError(
            {
                "assignment": _(
                    "Only accepted volunteers of this festival can take a shift."
                )
            }
        )
    # _check_assignable below catches this too; kept here for the second person
    # wording a volunteer should read, and to fail before taking the row lock.
    if taker.applicant_id in banned_user_ids_for_festival(festival):
        raise ValidationError({"assignment": _("You are banned from this festival.")})

    with transaction.atomic():
        # Lock the row, then re-read the flag: two volunteers clicking at once
        # must not both walk away thinking they got it.
        locked = Assignment.objects.select_for_update().filter(pk=assignment.pk).first()
        if locked is None or not locked.open_for_swap:
            raise ValidationError(
                {"assignment": _("This shift is no longer up for grabs.")}
            )
        if locked.application_id == taker.pk:
            raise ValidationError({"assignment": _("This shift is already yours.")})
        _check_swappable(locked.shift)
        _check_assignable(taker, locked.shift, exclude_assignment_ids=(locked.pk,))

        giver = _volunteer_name(locked.application)
        label = f"{_volunteer_name(taker)} took over from {giver} on {locked.shift}"
        # Journalled under the festival even though a volunteer did it: an admin
        # may well want to undo a swap they disagree with.
        with journal(user, label, festival=festival):
            locked.application = taker
            locked.open_for_swap = False
            locked.save(update_fields=["application", "open_for_swap"])
    return locked


# ── Auto-assign ───────────────────────────────────────────────────────────────


def clear_assignments(
    user: User,
    festival: Festival,
    team_ids: list[int] | None = None,
    date_from=None,
    date_to=None,
) -> int:
    """Soft-delete assignments within the given scope. Returns count deleted."""
    _check_admin(user, festival)
    qs = Assignment.objects.filter(shift__festival=festival)
    if team_ids:
        qs = qs.filter(shift__team_id__in=team_ids)
    if date_from:
        qs = qs.filter(shift__start__date__gte=date_from)
    if date_to:
        qs = qs.filter(shift__start__date__lte=date_to)

    count = qs.count()
    if count == 0:
        return 0

    scope = "all assignments"
    if team_ids or date_from or date_to:
        parts = []
        if team_ids:
            parts.append(f"teams {team_ids}")
        if date_from:
            parts.append(f"from {date_from}")
        if date_to:
            parts.append(f"to {date_to}")
        scope = ", ".join(parts)

    with journal(user, f"Cleared {count} assignment(s) ({scope})", festival=festival):
        for assignment in qs:
            assignment.delete()
    return count


def preview_auto_assign(
    user: User,
    festival: Festival,
    team_ids: list[int] | None = None,
    date_from=None,
    date_to=None,
):
    """Compute and return a Plan without writing anything to the DB."""
    from crewlybase.apps.scheduling.autoassign import load_snapshot, solve

    _check_admin(user, festival)
    snapshot = load_snapshot(
        festival, team_ids=team_ids, date_from=date_from, date_to=date_to
    )
    return solve(snapshot)


def apply_auto_assign(
    user: User,
    festival: Festival,
    input_fingerprint: str,
    team_ids: list[int] | None = None,
    date_from=None,
    date_to=None,
):
    """Apply the solver plan to the DB.

    Refuses if the current fingerprint doesn't match input_fingerprint — the
    schedule changed between preview and apply (new pinned assignments, new
    volunteers, rule edits, etc.).
    """
    from crewlybase.apps.scheduling.autoassign import load_snapshot, solve

    _check_admin(user, festival)
    snapshot = load_snapshot(
        festival, team_ids=team_ids, date_from=date_from, date_to=date_to
    )
    if snapshot.input_fingerprint != input_fingerprint:
        raise ValidationError(
            {
                "input_fingerprint": _(
                    "The schedule changed since the preview was generated. "
                    "Re-run the preview to get a fresh fingerprint."
                )
            }
        )
    plan = solve(snapshot)

    label = f"Auto-assign: {plan.filled} seat(s) filled for {festival}"
    with journal(user, label, festival=festival):
        for rec in plan.assignments:
            app = Application.objects.get(pk=rec.application_id)
            shift = Shift.objects.get(pk=rec.shift_id)
            existing = Assignment.all_objects.filter(
                shift=shift, application=app
            ).first()
            if existing is not None:
                if existing.deleted_at is not None:
                    existing.deleted_at = None
                    existing.save(update_fields=["deleted_at"])
            else:
                Assignment.objects.create(shift=shift, application=app)

    return plan
