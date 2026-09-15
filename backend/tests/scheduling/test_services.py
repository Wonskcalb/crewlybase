from datetime import date, datetime, timedelta

import pytest
from django.core.exceptions import ValidationError
from django.utils import timezone as dj_tz

from crewlybase.apps.applications.models import Application, ApplicationStatus
from crewlybase.apps.festivals.models import FestivalStatus
from crewlybase.apps.festivals.services import (
    create_festival,
    create_team,
    set_ops_window,
)
from crewlybase.apps.scheduling.models import Assignment
from crewlybase.apps.scheduling.services import (
    assign_volunteer,
    build_ics,
    create_shift,
    delete_shift,
    list_assignable,
    list_my_shifts,
    list_shifts,
    unassign_volunteer,
    update_shift,
)
from tests.factories import UserFactory


def _festival(user):
    return create_festival(
        user=user,
        name="SunFest 2026",
        description="Annual outdoor music festival.",
        start_date=date(2026, 8, 1),
        end_date=date(2026, 8, 3),
        location="Lyon",
    )


def _dt(day: int, hour: int, month: int = 8) -> datetime:
    return datetime(2026, month, day, hour, 0, tzinfo=dj_tz.get_current_timezone())


@pytest.mark.django_db
def test_create_shift_success():
    """
    Given a festival admin and a team
    When they create a shift inside the operational window
    Then one shift is stored with that team and those times
    """
    user = UserFactory()
    festival = _festival(user)
    team = create_team(user, festival, "Bar")

    shifts = create_shift(
        user, festival, start=_dt(1, 9), end=_dt(1, 13), team_id=team.pk, capacity=4
    )

    assert len(shifts) == 1
    assert shifts[0].team == team
    assert shifts[0].capacity == 4
    assert list_shifts(festival).count() == 1


@pytest.mark.django_db
def test_create_shift_outside_window_rejected():
    """
    Given a festival running Aug 1-3 with no widened operational window
    When an admin creates a shift on Jul 30 (build-up)
    Then a ValidationError is raised
    """
    user = UserFactory()
    festival = _festival(user)

    with pytest.raises(ValidationError):
        create_shift(
            user,
            festival,
            start=_dt(30, 9, month=7),
            end=_dt(30, 13, month=7),
        )


@pytest.mark.django_db
def test_create_shift_inside_widened_ops_window():
    """
    Given a festival whose operational window is widened for build-up
    When an admin creates a shift on a build-up day
    Then the shift is accepted
    """
    user = UserFactory()
    festival = _festival(user)
    set_ops_window(user, festival, date(2026, 7, 29), date(2026, 8, 5))

    shifts = create_shift(
        user,
        festival,
        start=_dt(30, 9, month=7),
        end=_dt(30, 13, month=7),
        title="Stage build-up",
    )

    assert len(shifts) == 1
    assert shifts[0].title == "Stage build-up"


@pytest.mark.django_db
def test_create_shift_overnight_is_allowed():
    """
    Given a festival admin
    When they create a shift crossing midnight
    Then the shift is stored spanning both days
    """
    user = UserFactory()
    festival = _festival(user)

    shifts = create_shift(user, festival, start=_dt(1, 23), end=_dt(2, 3))

    assert shifts[0].end - shifts[0].start == timedelta(hours=4)


@pytest.mark.django_db
def test_create_shift_end_before_start_rejected():
    """
    Given a festival admin
    When end is not after start
    Then a ValidationError is raised
    """
    user = UserFactory()
    festival = _festival(user)

    with pytest.raises(ValidationError):
        create_shift(user, festival, start=_dt(1, 13), end=_dt(1, 9))


@pytest.mark.django_db
def test_create_shift_repeat_daily():
    """
    Given a festival admin creating a recurring daily shift
    When they pass repeat_until
    Then one shift per day is created at the same time of day
    """
    user = UserFactory()
    festival = _festival(user)

    shifts = create_shift(
        user, festival, start=_dt(1, 9), end=_dt(1, 13), repeat_until=date(2026, 8, 3)
    )

    assert len(shifts) == 3
    assert [s.start.astimezone(dj_tz.get_current_timezone()).day for s in shifts] == [
        1,
        2,
        3,
    ]


@pytest.mark.django_db
def test_create_shift_repeat_past_window_rejected():
    """
    Given a festival ending Aug 3
    When an admin repeats a shift until Aug 10
    Then a ValidationError is raised
    """
    user = UserFactory()
    festival = _festival(user)

    with pytest.raises(ValidationError):
        create_shift(
            user,
            festival,
            start=_dt(1, 9),
            end=_dt(1, 13),
            repeat_until=date(2026, 8, 10),
        )


@pytest.mark.django_db
def test_non_admin_cannot_create_shift():
    """
    Given a user who is not an admin of the festival
    When they try to create a shift
    Then a ValidationError is raised
    """
    owner = UserFactory()
    outsider = UserFactory()
    festival = _festival(owner)

    with pytest.raises(ValidationError):
        create_shift(outsider, festival, start=_dt(1, 9), end=_dt(1, 13))


@pytest.mark.django_db
def test_list_shifts_filtered_by_team():
    """
    Given shifts on two different teams
    When listing shifts filtered by one team
    Then only that team's shifts are returned
    """
    user = UserFactory()
    festival = _festival(user)
    bar = create_team(user, festival, "Bar")
    gate = create_team(user, festival, "Gate")
    create_shift(user, festival, start=_dt(1, 9), end=_dt(1, 13), team_id=bar.pk)
    create_shift(user, festival, start=_dt(1, 9), end=_dt(1, 13), team_id=gate.pk)

    assert list_shifts(festival, team_id=bar.pk).count() == 1
    assert list_shifts(festival).count() == 2


@pytest.mark.django_db
def test_update_and_delete_shift():
    """
    Given an existing shift
    When an admin updates then deletes it
    Then the changes apply and the shift disappears
    """
    user = UserFactory()
    festival = _festival(user)
    shift = create_shift(user, festival, start=_dt(1, 9), end=_dt(1, 13))[0]

    updated = update_shift(
        user, shift, start=_dt(1, 10), end=_dt(1, 14), title="Late bar", capacity=2
    )
    assert updated.title == "Late bar"
    assert updated.capacity == 2

    delete_shift(user, shift)
    assert list_shifts(festival).count() == 0


@pytest.mark.django_db
def test_set_ops_window_end_before_start_rejected():
    """
    Given a festival admin
    When they set an operational window ending before it starts
    Then a ValidationError is raised
    """
    user = UserFactory()
    festival = _festival(user)

    with pytest.raises(ValidationError):
        set_ops_window(user, festival, date(2026, 8, 5), date(2026, 7, 29))


@pytest.mark.django_db
def test_ops_window_falls_back_to_festival_dates():
    """
    Given a festival with no operational window set
    When reading its ops_window
    Then it equals the public festival dates
    """
    user = UserFactory()
    festival = _festival(user)

    assert festival.ops_window == (date(2026, 8, 1), date(2026, 8, 3))


# ── Assignments ───────────────────────────────────────────────────────────────


def _accepted(festival, status=ApplicationStatus.ACCEPTED):
    return Application.objects.create(
        festival=festival, applicant=UserFactory(), status=status
    )


@pytest.mark.django_db
def test_assign_accepted_volunteer():
    """
    Given a shift with free slots and an accepted applicant
    When an admin assigns them
    Then the assignment is stored
    """
    user = UserFactory()
    festival = _festival(user)
    shift = create_shift(user, festival, start=_dt(1, 9), end=_dt(1, 13), capacity=2)[0]
    application = _accepted(festival)

    assign_volunteer(user, shift, application.pk)

    assert shift.assignments.count() == 1
    assert list_assignable(festival).count() == 1


@pytest.mark.django_db
def test_assign_pending_applicant_rejected():
    """
    Given an applicant who has not been accepted
    When an admin tries to assign them to a shift
    Then a ValidationError is raised
    """
    user = UserFactory()
    festival = _festival(user)
    shift = create_shift(user, festival, start=_dt(1, 9), end=_dt(1, 13))[0]
    application = _accepted(festival, status=ApplicationStatus.PENDING)

    with pytest.raises(ValidationError):
        assign_volunteer(user, shift, application.pk)


@pytest.mark.django_db
def test_assign_beyond_capacity_rejected():
    """
    Given a shift with a single slot already taken
    When an admin assigns a second volunteer
    Then a ValidationError is raised
    """
    user = UserFactory()
    festival = _festival(user)
    shift = create_shift(user, festival, start=_dt(1, 9), end=_dt(1, 13), capacity=1)[0]
    assign_volunteer(user, shift, _accepted(festival).pk)

    with pytest.raises(ValidationError):
        assign_volunteer(user, shift, _accepted(festival).pk)


@pytest.mark.django_db
def test_assign_twice_to_same_shift_rejected():
    """
    Given a volunteer already on a shift
    When an admin assigns them to the same shift again
    Then a ValidationError is raised
    """
    user = UserFactory()
    festival = _festival(user)
    shift = create_shift(user, festival, start=_dt(1, 9), end=_dt(1, 13), capacity=5)[0]
    application = _accepted(festival)
    assign_volunteer(user, shift, application.pk)

    with pytest.raises(ValidationError):
        assign_volunteer(user, shift, application.pk)


@pytest.mark.django_db
def test_assign_overlapping_shift_rejected():
    """
    Given a volunteer already on a 09:00-13:00 shift
    When an admin assigns them to an overlapping 12:00-16:00 shift
    Then a ValidationError is raised
    """
    user = UserFactory()
    festival = _festival(user)
    morning = create_shift(user, festival, start=_dt(1, 9), end=_dt(1, 13))[0]
    afternoon = create_shift(user, festival, start=_dt(1, 12), end=_dt(1, 16))[0]
    application = _accepted(festival)
    assign_volunteer(user, morning, application.pk)

    with pytest.raises(ValidationError):
        assign_volunteer(user, afternoon, application.pk)


@pytest.mark.django_db
def test_assign_back_to_back_shifts_allowed():
    """
    Given a volunteer on a 09:00-13:00 shift
    When an admin assigns them to a 13:00-17:00 shift
    Then the assignment succeeds — touching edges do not overlap
    """
    user = UserFactory()
    festival = _festival(user)
    morning = create_shift(user, festival, start=_dt(1, 9), end=_dt(1, 13))[0]
    afternoon = create_shift(user, festival, start=_dt(1, 13), end=_dt(1, 17))[0]
    application = _accepted(festival)
    assign_volunteer(user, morning, application.pk)

    assign_volunteer(user, afternoon, application.pk)

    assert afternoon.assignments.count() == 1


@pytest.mark.django_db
def test_non_admin_cannot_assign():
    """
    Given a user who is not an admin of the festival
    When they try to assign a volunteer
    Then a ValidationError is raised
    """
    owner = UserFactory()
    outsider = UserFactory()
    festival = _festival(owner)
    shift = create_shift(owner, festival, start=_dt(1, 9), end=_dt(1, 13))[0]
    application = _accepted(festival)

    with pytest.raises(ValidationError):
        assign_volunteer(outsider, shift, application.pk)


@pytest.mark.django_db
def test_unassign_volunteer():
    """
    Given a volunteer assigned to a shift
    When an admin unassigns them
    Then the shift has no assignments left
    """
    user = UserFactory()
    festival = _festival(user)
    shift = create_shift(user, festival, start=_dt(1, 9), end=_dt(1, 13))[0]
    application = _accepted(festival)
    assign_volunteer(user, shift, application.pk)

    unassign_volunteer(user, shift, application.pk)

    assert shift.assignments.count() == 0


@pytest.mark.django_db
def test_deleting_shift_drops_assignments():
    """
    Given a shift with an assigned volunteer
    When the shift is deleted
    Then its assignments are gone too
    """
    user = UserFactory()
    festival = _festival(user)
    shift = create_shift(user, festival, start=_dt(1, 9), end=_dt(1, 13))[0]
    assign_volunteer(user, shift, _accepted(festival).pk)

    delete_shift(user, shift)

    assert Assignment.objects.count() == 0


# ── Closed festivals ──────────────────────────────────────────────────────────


def _close(festival):
    festival.status = FestivalStatus.CLOSED
    festival.save(update_fields=["status"])


@pytest.mark.django_db
def test_cannot_create_shift_on_closed_festival():
    """
    Given a festival that has been closed
    When an admin creates a shift
    Then a ValidationError is raised
    """
    user = UserFactory()
    festival = _festival(user)
    _close(festival)

    with pytest.raises(ValidationError):
        create_shift(user, festival, start=_dt(1, 9), end=_dt(1, 13))


@pytest.mark.django_db
def test_cannot_assign_on_closed_festival():
    """
    Given a shift on a festival that is later closed
    When an admin assigns a volunteer
    Then a ValidationError is raised
    """
    user = UserFactory()
    festival = _festival(user)
    shift = create_shift(user, festival, start=_dt(1, 9), end=_dt(1, 13))[0]
    application = _accepted(festival)
    _close(festival)
    shift.refresh_from_db()

    with pytest.raises(ValidationError):
        assign_volunteer(user, shift, application.pk)


@pytest.mark.django_db
def test_cannot_set_ops_window_on_closed_festival():
    """
    Given a festival that has been closed
    When an admin widens the operational window
    Then a ValidationError is raised
    """
    user = UserFactory()
    festival = _festival(user)
    _close(festival)

    with pytest.raises(ValidationError):
        set_ops_window(user, festival, date(2026, 7, 29), date(2026, 8, 5))


# ── Volunteer's own schedule ──────────────────────────────────────────────────


@pytest.mark.django_db
def test_list_my_shifts_returns_only_own_assignments():
    """
    Given two volunteers assigned to different shifts
    When one of them lists their schedule
    Then only their own shift comes back
    """
    admin = UserFactory()
    festival = _festival(admin)
    morning = create_shift(admin, festival, start=_dt(1, 9), end=_dt(1, 13))[0]
    afternoon = create_shift(admin, festival, start=_dt(1, 14), end=_dt(1, 18))[0]
    mine = _accepted(festival)
    theirs = _accepted(festival)
    assign_volunteer(admin, morning, mine.pk)
    assign_volunteer(admin, afternoon, theirs.pk)

    result = list(list_my_shifts(mine.applicant))

    assert result == [morning]


@pytest.mark.django_db
def test_build_ics_contains_one_event_per_shift():
    """
    Given a volunteer assigned to two shifts
    When their calendar is exported
    Then it holds one VEVENT per shift with escaped text
    """
    admin = UserFactory()
    festival = _festival(admin)
    first = create_shift(
        admin, festival, start=_dt(1, 9), end=_dt(1, 13), title="Bar, front"
    )[0]
    create_shift(admin, festival, start=_dt(1, 14), end=_dt(1, 18))[0]
    application = _accepted(festival)
    assign_volunteer(admin, first, application.pk)
    assign_volunteer(
        admin,
        create_shift(admin, festival, start=_dt(2, 9), end=_dt(2, 13))[0],
        application.pk,
    )

    ics = build_ics(list_my_shifts(application.applicant))

    assert ics.startswith("BEGIN:VCALENDAR")
    assert ics.rstrip().endswith("END:VCALENDAR")
    assert ics.count("BEGIN:VEVENT") == 2
    # The comma in the title must be escaped, not treated as a field separator.
    assert "SUMMARY:Bar\\, front" in ics
