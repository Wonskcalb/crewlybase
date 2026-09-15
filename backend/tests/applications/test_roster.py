import datetime

import pytest
from django.core.exceptions import ValidationError
from django.utils import timezone as dj_tz

from crewlybase.apps.applications.models import Application, ApplicationStatus
from crewlybase.apps.applications.services import (
    get_series_volunteer_detail,
    list_series_volunteers,
)
from crewlybase.apps.festivals.models import Festival, FestivalStatus
from crewlybase.apps.festivals.services import ban_user, create_festival, create_team
from crewlybase.apps.scheduling.models import Assignment, Shift
from tests.factories import UserFactory


def _series_with_editions(organizer, count=3):
    first = create_festival(
        user=organizer,
        name="SunFest",
        description="Annual outdoor music festival.",
        start_date=datetime.date(2020, 8, 1),
        end_date=datetime.date(2020, 8, 3),
        location="Lyon",
    )
    editions = [first]
    for i in range(1, count):
        editions.append(
            Festival.objects.create(
                series=first.series,
                name=f"SunFest 202{i}",
                description="Edition",
                start_date=datetime.date(2020 + i, 8, 1),
                end_date=datetime.date(2020 + i, 8, 3),
                location="Lyon",
                status=FestivalStatus.CLOSED,
            )
        )
    return editions


@pytest.mark.django_db
def test_roster_counts_accepted_editions_excluding_the_one_being_viewed():
    """
    Given a volunteer accepted on two earlier editions and applying to a third
    When the organizer opens the roster from that third edition
    Then they show two prior editions, named, and their status on this one
    """
    organizer = UserFactory()
    first, second, current = _series_with_editions(organizer)
    volunteer = UserFactory(first_name="Ada", last_name="Lovelace")
    for edition in (first, second):
        edition.applications.create(
            applicant=volunteer, status=ApplicationStatus.ACCEPTED
        )
    current.applications.create(applicant=volunteer, status=ApplicationStatus.PENDING)

    roster = list_series_volunteers(organizer, current)

    assert len(roster) == 1
    entry = roster[0]
    assert entry.accepted_count == 2
    assert entry.accepted_editions == [first.name, second.name]
    assert entry.current_status == ApplicationStatus.PENDING
    assert entry.applied_count == 3


@pytest.mark.django_db
def test_roster_includes_people_who_never_applied_to_the_current_edition():
    """
    Given a veteran who sat this edition out
    When the organizer opens the roster
    Then they are still listed, with no status on the current edition
    """
    organizer = UserFactory()
    first, _second, current = _series_with_editions(organizer)
    veteran = UserFactory(first_name="Grace", last_name="Hopper")
    first.applications.create(applicant=veteran, status=ApplicationStatus.ACCEPTED)

    roster = list_series_volunteers(organizer, current)

    assert [v.user_id for v in roster] == [veteran.pk]
    assert roster[0].current_status is None
    assert roster[0].accepted_count == 1


@pytest.mark.django_db
def test_roster_puts_the_longest_serving_first():
    """
    Given volunteers with different histories in the series
    When the organizer opens the roster
    Then the most experienced come first
    """
    organizer = UserFactory()
    first, second, current = _series_with_editions(organizer)
    veteran = UserFactory(first_name="Ada", last_name="Lovelace")
    newcomer = UserFactory(first_name="Bob", last_name="Newman")
    for edition in (first, second):
        edition.applications.create(
            applicant=veteran, status=ApplicationStatus.ACCEPTED
        )
    current.applications.create(applicant=newcomer, status=ApplicationStatus.PENDING)

    roster = list_series_volunteers(organizer, current)

    assert [v.user_id for v in roster] == [veteran.pk, newcomer.pk]
    assert roster[1].accepted_count == 0


@pytest.mark.django_db
def test_roster_ignores_rejections_and_withdrawals_in_the_count():
    """
    Given a volunteer rejected once and withdrawn once
    When the organizer opens the roster
    Then neither counts as an edition done
    """
    organizer = UserFactory()
    first, second, current = _series_with_editions(organizer)
    volunteer = UserFactory(first_name="Ada", last_name="Lovelace")
    first.applications.create(applicant=volunteer, status=ApplicationStatus.REJECTED)
    second.applications.create(applicant=volunteer, status=ApplicationStatus.WITHDRAWN)
    current.applications.create(applicant=volunteer, status=ApplicationStatus.PENDING)

    roster = list_series_volunteers(organizer, current)

    assert roster[0].accepted_count == 0
    # The withdrawal is not even counted as an application.
    assert roster[0].applied_count == 2


@pytest.mark.django_db
def test_roster_flags_banned_volunteers():
    """
    Given a volunteer banned from the series
    When the organizer opens the roster
    Then they are flagged
    """
    organizer = UserFactory()
    first, _second, current = _series_with_editions(organizer)
    volunteer = UserFactory(first_name="Ada", last_name="Lovelace")
    first.applications.create(applicant=volunteer, status=ApplicationStatus.ACCEPTED)
    ban_user(organizer, current, volunteer.pk, reason="No-show")

    roster = list_series_volunteers(organizer, current)

    assert roster[0].is_banned is True


@pytest.mark.django_db
def test_a_stranger_cannot_read_the_roster():
    """
    Given someone with no admin rights on the festival
    When they ask for the roster
    Then it is refused
    """
    organizer = UserFactory()
    *_, current = _series_with_editions(organizer)

    with pytest.raises(ValidationError):
        list_series_volunteers(UserFactory(), current)


@pytest.mark.django_db
def test_roster_is_scoped_to_its_own_series():
    """
    Given a volunteer active in a different organizer's series
    When the roster is read
    Then they do not appear
    """
    organizer = UserFactory()
    other_organizer = UserFactory()
    *_, current = _series_with_editions(organizer)
    elsewhere = create_festival(
        user=other_organizer,
        name="MoonFest",
        description="Different series.",
        start_date=datetime.date(2026, 9, 1),
        end_date=datetime.date(2026, 9, 3),
        location="Nantes",
    )
    outsider = UserFactory(first_name="Zoe", last_name="Zed")
    elsewhere.applications.create(applicant=outsider, status=ApplicationStatus.ACCEPTED)

    roster = list_series_volunteers(organizer, current)

    assert outsider.pk not in [v.user_id for v in roster]
    assert Application.objects.count() == 1


# ── Per-volunteer detail ──────────────────────────────────────────────────────


def _shift(festival, day: int, hour: int = 9, team=None):
    tz = dj_tz.get_current_timezone()
    return Shift.objects.create(
        festival=festival,
        team=team,
        title="Bar service",
        start=datetime.datetime(festival.start_date.year, 8, day, hour, tzinfo=tz),
        end=datetime.datetime(festival.start_date.year, 8, day, hour + 4, tzinfo=tz),
        capacity=2,
        location="Main stage",
    )


@pytest.mark.django_db
def test_detail_shows_the_shifts_held_on_the_current_edition():
    """
    Given an accepted volunteer scheduled on two shifts of the current edition
    When the organizer opens their detail
    Then both shifts come back, soonest first, with the assignment that holds them
    """
    organizer = UserFactory()
    first, _second, current = _series_with_editions(organizer)
    volunteer = UserFactory(first_name="Ada", last_name="Lovelace")
    first.applications.create(applicant=volunteer, status=ApplicationStatus.ACCEPTED)
    application = current.applications.create(
        applicant=volunteer, status=ApplicationStatus.ACCEPTED
    )
    team = create_team(organizer, current, "Bar")
    late = Assignment.objects.create(
        shift=_shift(current, day=2, hour=14, team=team), application=application
    )
    early = Assignment.objects.create(
        shift=_shift(current, day=1, team=team), application=application
    )

    detail = get_series_volunteer_detail(organizer, current, volunteer.pk)

    assert [a.pk for a in detail.shifts] == [early.pk, late.pk]
    assert detail.shifts[0].shift.team.name == "Bar"
    assert detail.current_application.pk == application.pk
    assert detail.accepted_editions == [first.name]


@pytest.mark.django_db
def test_detail_of_an_accepted_volunteer_who_has_no_shifts_yet():
    """
    Given a volunteer accepted on the current edition but not scheduled
    When the organizer opens their detail
    Then the acceptance shows and the schedule is empty — not missing
    """
    organizer = UserFactory()
    *_, current = _series_with_editions(organizer)
    volunteer = UserFactory(first_name="Ada", last_name="Lovelace")
    current.applications.create(applicant=volunteer, status=ApplicationStatus.ACCEPTED)

    detail = get_series_volunteer_detail(organizer, current, volunteer.pk)

    assert detail.current_status == ApplicationStatus.ACCEPTED
    assert detail.shifts == []


@pytest.mark.django_db
def test_detail_of_a_veteran_who_skipped_the_current_edition():
    """
    Given a veteran of a past edition who did not apply to this one
    When the organizer opens their detail
    Then their past edition is named and there is no current application
    """
    organizer = UserFactory()
    first, _second, current = _series_with_editions(organizer)
    veteran = UserFactory(first_name="Grace", last_name="Hopper")
    first.applications.create(applicant=veteran, status=ApplicationStatus.ACCEPTED)

    detail = get_series_volunteer_detail(organizer, current, veteran.pk)

    assert detail.accepted_editions == [first.name]
    assert detail.current_application is None
    assert detail.current_status is None
    assert detail.shifts == []


@pytest.mark.django_db
def test_detail_carries_the_ban_reason():
    """
    Given a volunteer banned from the series
    When the organizer opens their detail
    Then the reason behind the flag comes with it
    """
    organizer = UserFactory()
    first, _second, current = _series_with_editions(organizer)
    volunteer = UserFactory(first_name="Ada", last_name="Lovelace")
    first.applications.create(applicant=volunteer, status=ApplicationStatus.ACCEPTED)
    ban_user(organizer, current, volunteer.pk, reason="No-show two years running")

    detail = get_series_volunteer_detail(organizer, current, volunteer.pk)

    assert detail.is_banned is True
    assert detail.ban_reason == "No-show two years running"
    assert detail.banned_at is not None


@pytest.mark.django_db
def test_a_stranger_cannot_read_a_volunteer_detail():
    """
    Given someone with no admin rights on the festival
    When they ask for a volunteer's detail
    Then it is refused
    """
    organizer = UserFactory()
    first, _second, current = _series_with_editions(organizer)
    volunteer = UserFactory()
    first.applications.create(applicant=volunteer, status=ApplicationStatus.ACCEPTED)

    with pytest.raises(ValidationError):
        get_series_volunteer_detail(UserFactory(), current, volunteer.pk)


@pytest.mark.django_db
def test_a_volunteer_of_another_series_is_refused():
    """
    Given a user id that only ever applied to a different organizer's series
    When the organizer asks for that detail from their own festival
    Then it raises rather than returning an empty shell
    """
    organizer = UserFactory()
    *_, current = _series_with_editions(organizer)
    elsewhere = create_festival(
        user=UserFactory(),
        name="MoonFest",
        description="Different series.",
        start_date=datetime.date(2026, 9, 1),
        end_date=datetime.date(2026, 9, 3),
        location="Nantes",
    )
    outsider = UserFactory(first_name="Zoe", last_name="Zed")
    elsewhere.applications.create(applicant=outsider, status=ApplicationStatus.ACCEPTED)

    with pytest.raises(ValidationError):
        get_series_volunteer_detail(organizer, current, outsider.pk)
