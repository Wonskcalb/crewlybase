import datetime

import pytest
from django.core.exceptions import ValidationError
from django.utils import timezone as dj_tz

from crewlybase.apps.applications.models import ApplicationStatus
from crewlybase.apps.applications.services import review_application
from crewlybase.apps.festivals.models import Festival, FestivalBan, FestivalStatus
from crewlybase.apps.festivals.services import ban_user, create_festival
from crewlybase.apps.journal.services import undo
from crewlybase.apps.scheduling.models import Assignment
from crewlybase.apps.scheduling.services import (
    assign_volunteer,
    create_shift,
    move_assignment,
)
from tests.factories import UserFactory


def _festival(organizer, status=FestivalStatus.DRAFT):
    festival = create_festival(
        user=organizer,
        name="SunFest 2026",
        description="Annual outdoor music festival.",
        start_date=datetime.date(2026, 8, 1),
        end_date=datetime.date(2026, 8, 3),
        location="Lyon",
    )
    return _set_status(festival, status)


def _set_status(festival, status):
    # update() rather than transition_festival: these tests need a status, not a
    # legal path to it, and transitions have prerequisites of their own.
    Festival.objects.filter(pk=festival.pk).update(status=status)
    festival.refresh_from_db()
    return festival


def _past_edition(festival, status=FestivalStatus.DRAFT):
    return Festival.objects.create(
        series=festival.series,
        name="SunFest 2025",
        description="Last year.",
        start_date=datetime.date(2025, 8, 1),
        end_date=datetime.date(2025, 8, 3),
        location="Lyon",
        status=status,
    )


def _dt(day: int, hour: int, year: int = 2026) -> datetime.datetime:
    return datetime.datetime(year, 8, day, hour, 0, tzinfo=dj_tz.get_current_timezone())


def _accepted(festival, first_name="Ada"):
    return festival.applications.create(
        applicant=UserFactory(first_name=first_name),
        status=ApplicationStatus.ACCEPTED,
    )


def _ban_row(festival, user, organizer):
    """The ban row on its own, without ban_user's cascade.

    The scheduling guards have to hold whatever else is true of the row — the
    cascade is not the only way an application can end up ACCEPTED (the Django
    admin edits status straight on the model).
    """
    return FestivalBan.objects.create(
        series=festival.series,
        banned_user=user,
        banned_by=organizer,
        reason="No-show",
    )


@pytest.mark.django_db
def test_accepting_a_banned_applicant_is_refused():
    """
    Given a pending applicant banned from the series
    When the organizer tries to accept them
    Then a ValidationError points at the ban and the application stays PENDING
    """
    organizer = UserFactory()
    festival = _festival(organizer)
    volunteer = UserFactory(first_name="Ada")
    application = festival.applications.create(
        applicant=volunteer, status=ApplicationStatus.PENDING
    )
    ban_user(organizer, festival, volunteer.pk, reason="No-show")
    _set_status(festival, FestivalStatus.REVIEWING)
    application.refresh_from_db()

    with pytest.raises(ValidationError, match="banned"):
        review_application(organizer, application, ApplicationStatus.ACCEPTED)

    application.refresh_from_db()
    assert application.status == ApplicationStatus.PENDING


@pytest.mark.django_db
def test_rejecting_a_banned_applicant_is_still_allowed():
    """
    Given a pending applicant banned from the series
    When the organizer rejects them while clearing the queue
    Then the rejection goes through
    """
    organizer = UserFactory()
    festival = _festival(organizer)
    volunteer = UserFactory(first_name="Ada")
    application = festival.applications.create(
        applicant=volunteer, status=ApplicationStatus.PENDING
    )
    ban_user(organizer, festival, volunteer.pk, reason="No-show")
    _set_status(festival, FestivalStatus.REVIEWING)
    application.refresh_from_db()

    review_application(organizer, application, ApplicationStatus.REJECTED)

    application.refresh_from_db()
    assert application.status == ApplicationStatus.REJECTED


@pytest.mark.django_db
def test_assigning_a_banned_volunteer_is_refused():
    """
    Given an accepted volunteer who is banned from the series
    When an admin tries to put them on a shift
    Then a ValidationError is raised and the shift stays empty
    """
    organizer = UserFactory()
    festival = _festival(organizer)
    shift = create_shift(organizer, festival, start=_dt(1, 9), end=_dt(1, 12))[0]
    application = _accepted(festival)
    _ban_row(festival, application.applicant, organizer)

    with pytest.raises(ValidationError, match="banned"):
        assign_volunteer(organizer, shift, application.pk)

    assert shift.assignments.count() == 0


@pytest.mark.django_db
def test_moving_a_banned_volunteer_is_refused():
    """
    Given a volunteer already on a shift who is banned afterwards
    When an admin tries to move them to another shift
    Then a ValidationError is raised and they stay put
    """
    organizer = UserFactory()
    festival = _festival(organizer)
    morning = create_shift(organizer, festival, start=_dt(1, 9), end=_dt(1, 12))[0]
    evening = create_shift(organizer, festival, start=_dt(2, 18), end=_dt(2, 22))[0]
    application = _accepted(festival)
    assignment = assign_volunteer(organizer, morning, application.pk)
    # The bare ban row: ban_user would have cleared the assignment before the
    # move could even be tried, and the move guard is what is under test here.
    _ban_row(festival, application.applicant, organizer)

    with pytest.raises(ValidationError, match="banned"):
        move_assignment(organizer, assignment, evening)

    assignment.refresh_from_db()
    assert assignment.shift_id == morning.pk


@pytest.mark.django_db
def test_banning_rejects_the_application_and_clears_the_shifts():
    """
    Given an accepted volunteer assigned to two shifts
    When an admin bans them from the series
    Then the application is REJECTED and both assignments are gone
    """
    organizer = UserFactory()
    festival = _festival(organizer)
    morning = create_shift(organizer, festival, start=_dt(1, 9), end=_dt(1, 12))[0]
    evening = create_shift(organizer, festival, start=_dt(2, 18), end=_dt(2, 22))[0]
    application = _accepted(festival)
    assign_volunteer(organizer, morning, application.pk)
    assign_volunteer(organizer, evening, application.pk)

    ban_user(organizer, festival, application.applicant_id, reason="No-show")

    application.refresh_from_db()
    assert application.status == ApplicationStatus.REJECTED
    assert Assignment.objects.filter(application=application).count() == 0
    # Soft-deleted, not erased — undo has to be able to bring them back.
    assert Assignment.all_objects.filter(application=application).count() == 2


@pytest.mark.django_db
def test_banning_leaves_a_closed_edition_untouched():
    """
    Given a volunteer accepted and assigned on a past CLOSED edition
    When they are banned while also accepted on the live one
    Then only the live edition is cleared — the archive keeps its history
    """
    organizer = UserFactory()
    live = _festival(organizer)
    past = _past_edition(live)
    volunteer = UserFactory(first_name="Ada")
    past_application = past.applications.create(
        applicant=volunteer, status=ApplicationStatus.ACCEPTED
    )
    past_shift = create_shift(
        organizer, past, start=_dt(1, 9, year=2025), end=_dt(1, 12, year=2025)
    )[0]
    assign_volunteer(organizer, past_shift, past_application.pk)
    _set_status(past, FestivalStatus.CLOSED)
    live_application = live.applications.create(
        applicant=volunteer, status=ApplicationStatus.ACCEPTED
    )
    live_shift = create_shift(organizer, live, start=_dt(1, 9), end=_dt(1, 12))[0]
    assign_volunteer(organizer, live_shift, live_application.pk)

    ban_user(organizer, live, volunteer.pk, reason="No-show")

    past_application.refresh_from_db()
    assert past_application.status == ApplicationStatus.ACCEPTED
    assert Assignment.objects.filter(application=past_application).count() == 1
    live_application.refresh_from_db()
    assert live_application.status == ApplicationStatus.REJECTED
    assert Assignment.objects.filter(application=live_application).count() == 0


@pytest.mark.django_db
def test_undoing_a_ban_restores_the_application_and_the_shifts():
    """
    Given a ban that rejected an application and cleared two shifts
    When the admin undoes it
    Then one step puts the ban, the acceptance and both assignments back
    """
    organizer = UserFactory()
    festival = _festival(organizer)
    morning = create_shift(organizer, festival, start=_dt(1, 9), end=_dt(1, 12))[0]
    evening = create_shift(organizer, festival, start=_dt(2, 18), end=_dt(2, 22))[0]
    application = _accepted(festival)
    assign_volunteer(organizer, morning, application.pk)
    assign_volunteer(organizer, evening, application.pk)
    ban_user(organizer, festival, application.applicant_id, reason="No-show")

    undo(organizer, festival)

    application.refresh_from_db()
    assert application.status == ApplicationStatus.ACCEPTED
    assert Assignment.objects.filter(application=application).count() == 2
    assert FestivalBan.objects.filter(series=festival.series).count() == 0
