import datetime

import pytest
from django.core.exceptions import ValidationError
from django.utils import timezone as dj_tz

from crewlybase.apps.applications.models import ApplicationStatus
from crewlybase.apps.festivals.services import create_festival, create_team, set_rule
from crewlybase.apps.journal.services import undo
from crewlybase.apps.scheduling.services import (
    assign_volunteer,
    create_shift,
    move_assignment,
    unassign_volunteer,
)
from tests.factories import UserFactory


def _festival(user):
    return create_festival(
        user=user,
        name="SunFest 2026",
        description="Annual outdoor music festival.",
        start_date=datetime.date(2026, 8, 1),
        end_date=datetime.date(2026, 8, 3),
        location="Lyon",
    )


def _dt(day: int, hour: int) -> datetime.datetime:
    return datetime.datetime(2026, 8, day, hour, 0, tzinfo=dj_tz.get_current_timezone())


def _accepted(festival, first_name="Ada"):
    return festival.applications.create(
        applicant=UserFactory(first_name=first_name),
        status=ApplicationStatus.ACCEPTED,
    )


@pytest.mark.django_db
def test_move_to_an_empty_shift():
    """
    Given a volunteer on the morning shift and an empty evening shift
    When an admin moves them
    Then they are on the evening shift and the morning one is empty
    """
    user = UserFactory()
    festival = _festival(user)
    morning = create_shift(user, festival, start=_dt(1, 9), end=_dt(1, 12))[0]
    evening = create_shift(user, festival, start=_dt(2, 18), end=_dt(2, 22))[0]
    assignment = assign_volunteer(user, morning, _accepted(festival).pk)

    move_assignment(user, assignment, evening)

    assert morning.assignments.count() == 0
    assert [a.pk for a in evening.assignments.all()] == [assignment.pk]


@pytest.mark.django_db
def test_a_full_target_is_refused_and_names_its_occupants():
    """
    Given a target shift already at capacity
    When an admin moves someone onto it without naming a swap
    Then it is refused, and the message names who is on it so the UI can offer one
    """
    user = UserFactory()
    festival = _festival(user)
    morning = create_shift(user, festival, start=_dt(1, 9), end=_dt(1, 12))[0]
    evening = create_shift(
        user, festival, start=_dt(2, 18), end=_dt(2, 22), capacity=1
    )[0]
    assignment = assign_volunteer(user, morning, _accepted(festival, "Ada").pk)
    assign_volunteer(user, evening, _accepted(festival, "Grace").pk)

    with pytest.raises(ValidationError, match="Grace"):
        move_assignment(user, assignment, evening)

    assert [a.pk for a in morning.assignments.all()] == [assignment.pk]


@pytest.mark.django_db
def test_swap_trades_two_volunteers_between_shifts():
    """
    Given two volunteers each on a different shift
    When an admin moves one onto the other's full shift, naming them as the swap
    Then the two trade places
    """
    user = UserFactory()
    festival = _festival(user)
    morning = create_shift(user, festival, start=_dt(1, 9), end=_dt(1, 12), capacity=1)[
        0
    ]
    evening = create_shift(
        user, festival, start=_dt(2, 18), end=_dt(2, 22), capacity=1
    )[0]
    ada, grace = _accepted(festival, "Ada"), _accepted(festival, "Grace")
    ada_assignment = assign_volunteer(user, morning, ada.pk)
    assign_volunteer(user, evening, grace.pk)

    move_assignment(user, ada_assignment, evening, swap_with_application_id=grace.pk)

    assert [a.application_id for a in morning.assignments.all()] == [grace.pk]
    assert [a.application_id for a in evening.assignments.all()] == [ada.pk]


@pytest.mark.django_db
def test_swap_is_refused_when_it_would_overlap_someone_else_s_shift():
    """
    Given a swap that would drop a volunteer onto a slot clashing with another
    of their shifts
    When the admin attempts it
    Then it is refused and neither side moves
    """
    user = UserFactory()
    festival = _festival(user)
    morning = create_shift(user, festival, start=_dt(1, 9), end=_dt(1, 12), capacity=1)[
        0
    ]
    evening = create_shift(
        user, festival, start=_dt(1, 18), end=_dt(1, 22), capacity=1
    )[0]
    overlapping = create_shift(
        user, festival, start=_dt(1, 8), end=_dt(1, 13), capacity=1
    )[0]
    ada, grace = _accepted(festival, "Ada"), _accepted(festival, "Grace")
    ada_assignment = assign_volunteer(user, morning, ada.pk)
    assign_volunteer(user, evening, grace.pk)
    # Grace already covers a slot that swallows the morning shift.
    assign_volunteer(user, overlapping, grace.pk)

    with pytest.raises(ValidationError):
        move_assignment(
            user, ada_assignment, evening, swap_with_application_id=grace.pk
        )

    assert [a.application_id for a in morning.assignments.all()] == [ada.pk]
    assert [a.application_id for a in evening.assignments.all()] == [grace.pk]


@pytest.mark.django_db
def test_swap_partner_must_actually_be_on_the_target_shift():
    """
    Given a volunteer who is not on the target shift
    When an admin names them as the swap partner
    Then it is refused
    """
    user = UserFactory()
    festival = _festival(user)
    morning = create_shift(user, festival, start=_dt(1, 9), end=_dt(1, 12))[0]
    evening = create_shift(user, festival, start=_dt(2, 18), end=_dt(2, 22))[0]
    ada, grace = _accepted(festival, "Ada"), _accepted(festival, "Grace")
    assignment = assign_volunteer(user, morning, ada.pk)

    with pytest.raises(ValidationError, match="not on the target shift"):
        move_assignment(user, assignment, evening, swap_with_application_id=grace.pk)


@pytest.mark.django_db
def test_move_respects_the_series_daily_cap():
    """
    Given a series capping volunteers at one shift a day
    When an admin moves someone onto a day they already work
    Then it is refused
    """
    user = UserFactory()
    festival = _festival(user)
    create_team(user, festival, "Bar")
    day_one = create_shift(user, festival, start=_dt(1, 9), end=_dt(1, 12))[0]
    day_two_early = create_shift(user, festival, start=_dt(2, 9), end=_dt(2, 12))[0]
    day_two_late = create_shift(user, festival, start=_dt(2, 18), end=_dt(2, 22))[0]
    application = _accepted(festival)
    assignment = assign_volunteer(user, day_one, application.pk)
    assign_volunteer(user, day_two_early, application.pk)
    set_rule(user, festival.series, "max_assignments_per_day", True, {"max": 1})

    with pytest.raises(ValidationError, match="caps"):
        move_assignment(user, assignment, day_two_late)


@pytest.mark.django_db
def test_moving_back_onto_a_shift_someone_was_removed_from():
    """
    Given a volunteer removed from a shift, leaving a dead row on that slot
    When an admin later moves them back onto it
    Then the move goes through rather than hitting the unique constraint
    """
    user = UserFactory()
    festival = _festival(user)
    morning = create_shift(user, festival, start=_dt(1, 9), end=_dt(1, 12))[0]
    evening = create_shift(user, festival, start=_dt(2, 18), end=_dt(2, 22))[0]
    application = _accepted(festival)
    assign_volunteer(user, morning, application.pk)
    unassign_volunteer(user, morning, application.pk)
    assignment = assign_volunteer(user, evening, application.pk)

    move_assignment(user, assignment, morning)

    assert [a.application_id for a in morning.assignments.all()] == [application.pk]
    assert evening.assignments.count() == 0


@pytest.mark.django_db
def test_a_move_is_one_undo_step():
    """
    Given a volunteer an admin moved to another shift
    When they undo
    Then the volunteer is back where they started
    """
    user = UserFactory()
    festival = _festival(user)
    morning = create_shift(user, festival, start=_dt(1, 9), end=_dt(1, 12))[0]
    evening = create_shift(user, festival, start=_dt(2, 18), end=_dt(2, 22))[0]
    assignment = assign_volunteer(user, morning, _accepted(festival).pk)
    move_assignment(user, assignment, evening)

    undo(user, festival)

    assert [a.pk for a in morning.assignments.all()] == [assignment.pk]
    assert evening.assignments.count() == 0


@pytest.mark.django_db
def test_a_swap_is_one_undo_step():
    """
    Given two volunteers an admin swapped
    When they undo
    Then both are back on their original shifts
    """
    user = UserFactory()
    festival = _festival(user)
    morning = create_shift(user, festival, start=_dt(1, 9), end=_dt(1, 12), capacity=1)[
        0
    ]
    evening = create_shift(
        user, festival, start=_dt(2, 18), end=_dt(2, 22), capacity=1
    )[0]
    ada, grace = _accepted(festival, "Ada"), _accepted(festival, "Grace")
    ada_assignment = assign_volunteer(user, morning, ada.pk)
    assign_volunteer(user, evening, grace.pk)
    move_assignment(user, ada_assignment, evening, swap_with_application_id=grace.pk)

    undo(user, festival)

    assert [a.application_id for a in morning.assignments.all()] == [ada.pk]
    assert [a.application_id for a in evening.assignments.all()] == [grace.pk]


@pytest.mark.django_db
def test_a_non_admin_cannot_move_anyone():
    """
    Given a stranger to the festival
    When they try to move an assignment
    Then it is refused and nothing changes
    """
    user = UserFactory()
    stranger = UserFactory()
    festival = _festival(user)
    morning = create_shift(user, festival, start=_dt(1, 9), end=_dt(1, 12))[0]
    evening = create_shift(user, festival, start=_dt(2, 18), end=_dt(2, 22))[0]
    assignment = assign_volunteer(user, morning, _accepted(festival).pk)

    with pytest.raises(ValidationError):
        move_assignment(stranger, assignment, evening)

    assert [a.pk for a in morning.assignments.all()] == [assignment.pk]


@pytest.mark.django_db
def test_shifts_from_another_festival_are_refused():
    """
    Given a shift belonging to a different festival
    When an admin of both tries to move someone across
    Then it is refused — an assignment carries its festival's scope
    """
    user = UserFactory()
    festival = _festival(user)
    other = create_festival(
        user=user,
        name="MoonFest 2026",
        description="Other festival.",
        start_date=datetime.date(2026, 9, 1),
        end_date=datetime.date(2026, 9, 3),
        location="Lyon",
    )
    morning = create_shift(user, festival, start=_dt(1, 9), end=_dt(1, 12))[0]
    elsewhere = create_shift(
        user,
        other,
        start=datetime.datetime(2026, 9, 1, 9, 0, tzinfo=dj_tz.get_current_timezone()),
        end=datetime.datetime(2026, 9, 1, 12, 0, tzinfo=dj_tz.get_current_timezone()),
    )[0]
    assignment = assign_volunteer(user, morning, _accepted(festival).pk)

    with pytest.raises(ValidationError, match="same festival"):
        move_assignment(user, assignment, elsewhere)
