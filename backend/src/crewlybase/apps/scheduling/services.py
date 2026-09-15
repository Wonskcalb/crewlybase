import datetime

from django.contrib.auth.models import User
from django.core.exceptions import ValidationError
from django.utils import timezone as dj_tz

from crewlybase.apps.applications.models import Application, ApplicationStatus
from crewlybase.apps.festivals.models import Festival, FestivalStatus, FestivalTeam
from crewlybase.apps.festivals.services import is_festival_admin, rule_value
from crewlybase.apps.journal.services import journal
from crewlybase.apps.scheduling.models import Assignment, Shift

MAX_REPEAT_DAYS = 60


def _check_admin(user: User, festival: Festival) -> None:
    if not is_festival_admin(user, festival):
        raise ValidationError({"festival": "You are not an admin of this festival."})
    if festival.status == FestivalStatus.CLOSED:
        raise ValidationError({"festival": "This festival is closed."})


def _check_window(festival: Festival, start: datetime.datetime, end: datetime.datetime):
    if end <= start:
        raise ValidationError({"end": "end must be after start."})
    ops_start, ops_end = festival.ops_window
    if dj_tz.localtime(start).date() < ops_start:
        raise ValidationError(
            {"start": f"Shift starts before the operational window ({ops_start})."}
        )
    if dj_tz.localtime(end).date() > ops_end:
        raise ValidationError(
            {"end": f"Shift ends after the operational window ({ops_end})."}
        )


def _resolve_team(festival: Festival, team_id: int | None) -> FestivalTeam | None:
    if team_id is None:
        return None
    team = FestivalTeam.objects.filter(pk=team_id, festival=festival).first()
    if team is None:
        raise ValidationError({"team_id": "Team not found in this festival."})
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
    repeat_until: datetime.date | None = None,
) -> list[Shift]:
    """Create one shift, or one per day up to repeat_until (inclusive)."""
    _check_admin(user, festival)
    team = _resolve_team(festival, team_id)
    _check_window(festival, start, end)

    days = 1
    if repeat_until is not None:
        days = (repeat_until - dj_tz.localtime(start).date()).days + 1
        if days < 1:
            raise ValidationError(
                {"repeat_until": "repeat_until must be on or after the start date."}
            )
        if days > MAX_REPEAT_DAYS:
            raise ValidationError(
                {
                    "repeat_until": f"Cannot repeat over more than {MAX_REPEAT_DAYS} days."
                }
            )
        # Validate the last occurrence too — the rest fall in between.
        offset = datetime.timedelta(days=days - 1)
        _check_window(festival, start + offset, end + offset)

    shifts = [
        Shift(
            festival=festival,
            team=team,
            title=title,
            start=start + datetime.timedelta(days=i),
            end=end + datetime.timedelta(days=i),
            capacity=capacity,
            location=location,
            notes=notes,
        )
        for i in range(days)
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


def assign_volunteer(user: User, shift: Shift, application_id: int) -> Assignment:
    festival = shift.festival
    _check_admin(user, festival)

    application = Application.objects.filter(
        pk=application_id, festival=festival
    ).first()
    if application is None:
        raise ValidationError(
            {"application_id": "Applicant not found in this festival."}
        )
    if application.status != ApplicationStatus.ACCEPTED:
        raise ValidationError(
            {"application_id": "Only accepted applicants can be assigned."}
        )

    existing = Assignment.all_objects.filter(
        shift=shift, application=application
    ).first()
    if existing is not None and existing.deleted_at is None:
        raise ValidationError({"application_id": "Already assigned to this shift."})

    if Assignment.objects.filter(shift=shift).count() >= shift.capacity:
        raise ValidationError(
            {"shift": "This shift is full. Raise its capacity to add more."}
        )

    clash = (
        Assignment.objects.filter(
            application=application,
            shift__start__lt=shift.end,
            shift__end__gt=shift.start,
        )
        .select_related("shift")
        .first()
    )
    if clash is not None:
        raise ValidationError(
            {"application_id": f"Already on an overlapping shift ({clash.shift})."}
        )

    cap = rule_value(festival.series_id, "max_assignments_per_day")
    if cap is not None:
        day = dj_tz.localtime(shift.start).date()
        same_day = Assignment.objects.filter(
            application=application, shift__start__date=day
        ).count()
        if same_day >= cap["max"]:
            raise ValidationError(
                {
                    "application_id": (
                        f"Already on {same_day} shift(s) on {day} — the series caps "
                        f"this at {cap['max']} per day."
                    )
                }
            )

    name = application.applicant.get_full_name() or application.applicant.email
    with journal(user, f"Assigned {name} to {shift}", festival=festival):
        if existing is not None:
            # Revive rather than re-create: the unique constraint still holds the
            # slot, and keeping the pk keeps the row's journal history usable.
            existing.deleted_at = None
            existing.save(update_fields=["deleted_at"])
            return existing
        return Assignment.objects.create(shift=shift, application=application)


def unassign_volunteer(user: User, shift: Shift, application_id: int) -> None:
    _check_admin(user, shift.festival)
    assignment = Assignment.objects.filter(
        shift=shift, application_id=application_id
    ).first()
    if assignment is None:
        return
    name = assignment.application.applicant.get_full_name() or "volunteer"
    with journal(user, f"Unassigned {name} from {shift}", festival=shift.festival):
        assignment.delete()


# ── Volunteer view ────────────────────────────────────────────────────────────


def list_my_shifts(user: User):
    """Every shift this user is assigned to, across all festivals, soonest first."""
    return (
        Shift.objects.filter(assignments__application__applicant=user)
        .select_related("team", "festival")
        .order_by("start", "id")
    )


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
