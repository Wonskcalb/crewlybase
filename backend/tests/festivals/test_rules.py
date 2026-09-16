import datetime

import pytest
from django.core.exceptions import ValidationError
from django.utils import timezone as dj_tz

from crewlybase.apps.applications.models import ApplicationStatus
from crewlybase.apps.applications.services import apply_to_festival
from crewlybase.apps.festivals.models import Festival, FestivalStatus, SeriesRule
from crewlybase.apps.festivals.services import (
    ban_user,
    create_festival,
    create_team,
    list_rules,
    rule_value,
    set_rule,
)
from crewlybase.apps.scheduling.services import assign_volunteer, create_shift
from tests.factories import UserFactory


def _festival(organizer, name="SunFest 2026", status=FestivalStatus.OPEN):
    festival = create_festival(
        user=organizer,
        name=name,
        description="Annual outdoor music festival.",
        start_date=datetime.date(2026, 8, 1),
        end_date=datetime.date(2026, 8, 3),
        location="Lyon",
    )
    festival.status = status
    festival.save(update_fields=["status"])
    return festival


def _dt(day, hour):
    return datetime.datetime(2026, 8, day, hour, 0, tzinfo=dj_tz.get_current_timezone())


# ── Registry & storage ────────────────────────────────────────────────────────


@pytest.mark.django_db
def test_list_rules_returns_every_known_rule_unconfigured():
    """
    Given a brand new series with no rules stored
    When the organizer lists its rules
    Then every known rule comes back disabled, carrying its default value
    """
    organizer = UserFactory()
    festival = _festival(organizer)

    rules = list_rules(organizer, festival.series)

    assert {r["key"] for r in rules} == {
        "auto_accept_returning",
        "max_assignments_per_day",
        "swap_freeze_days_before",
        "min_rest_hours",
        "max_shifts_per_festival",
        "fair_share_tolerance",
    }
    assert all(r["enabled"] is False for r in rules)
    cap = next(r for r in rules if r["key"] == "max_assignments_per_day")
    assert cap["value"] == {"max": 1}


@pytest.mark.django_db
def test_disabling_a_rule_keeps_its_configured_value():
    """
    Given a rule configured with a non-default value
    When the organizer switches it off
    Then the value survives, so switching it back on needs no retyping
    """
    organizer = UserFactory()
    festival = _festival(organizer)

    set_rule(organizer, festival.series, "max_assignments_per_day", True, {"max": 3})
    off = set_rule(
        organizer, festival.series, "max_assignments_per_day", False, {"max": 3}
    )

    assert off["enabled"] is False
    assert off["value"] == {"max": 3}
    assert rule_value(festival.series_id, "max_assignments_per_day") is None


@pytest.mark.django_db
def test_set_rule_is_idempotent_on_the_same_key():
    """
    Given a rule already stored for a series
    When the organizer saves it again with a new value
    Then the existing row is updated rather than duplicated
    """
    organizer = UserFactory()
    festival = _festival(organizer)

    set_rule(organizer, festival.series, "max_assignments_per_day", True, {"max": 2})
    set_rule(organizer, festival.series, "max_assignments_per_day", True, {"max": 5})

    assert SeriesRule.objects.filter(series=festival.series).count() == 1
    assert rule_value(festival.series_id, "max_assignments_per_day") == {"max": 5}


@pytest.mark.django_db
def test_set_rule_rejects_unknown_key_and_malformed_value():
    """
    Given an organizer
    When they save an unknown rule, a wrong shape, a bool, or an out-of-range number
    Then each attempt is refused
    """
    organizer = UserFactory()
    festival = _festival(organizer)
    series = festival.series

    with pytest.raises(ValidationError):
        set_rule(organizer, series, "no_such_rule", True, {"x": 1})
    with pytest.raises(ValidationError):
        set_rule(organizer, series, "max_assignments_per_day", True, {"wrong": 1})
    with pytest.raises(ValidationError):
        set_rule(organizer, series, "max_assignments_per_day", True, {"max": True})
    with pytest.raises(ValidationError):
        set_rule(organizer, series, "max_assignments_per_day", True, {"max": 0})


@pytest.mark.django_db
def test_only_the_series_organizer_can_read_or_write_rules():
    """
    Given a series owned by someone else
    When a stranger lists or sets a rule
    Then both are refused
    """
    organizer = UserFactory()
    stranger = UserFactory()
    festival = _festival(organizer)

    with pytest.raises(ValidationError):
        list_rules(stranger, festival.series)
    with pytest.raises(ValidationError):
        set_rule(stranger, festival.series, "max_assignments_per_day", True, {"max": 1})


# ── auto_accept_returning ─────────────────────────────────────────────────────


def _veteran_with_prior_editions(organizer, count):
    """A user accepted on `count` earlier editions of the same series."""
    volunteer = UserFactory()
    first = _festival(organizer)
    for i in range(count):
        edition = Festival.objects.create(
            series=first.series,
            name=f"SunFest 202{i}",
            description="Past edition",
            start_date=datetime.date(2020 + i, 8, 1),
            end_date=datetime.date(2020 + i, 8, 3),
            location="Lyon",
            status=FestivalStatus.CLOSED,
        )
        edition.applications.create(
            applicant=volunteer, status=ApplicationStatus.ACCEPTED
        )
    return volunteer, first


@pytest.mark.django_db
def test_returning_volunteer_is_auto_accepted_when_the_rule_is_on():
    """
    Given a series that auto-accepts volunteers with 2 accepted prior editions
    When a volunteer with exactly 2 applies
    Then the application skips review and lands ACCEPTED
    """
    organizer = UserFactory()
    volunteer, festival = _veteran_with_prior_editions(organizer, 2)
    team = create_team(organizer, festival, "Bar")
    set_rule(organizer, festival.series, "auto_accept_returning", True, {"editions": 2})

    application = apply_to_festival(volunteer, festival, [team.pk])

    assert application.status == ApplicationStatus.ACCEPTED


@pytest.mark.django_db
def test_volunteer_below_the_threshold_still_waits_for_review():
    """
    Given a series that auto-accepts at 3 accepted prior editions
    When a volunteer with only 2 applies
    Then the application stays PENDING
    """
    organizer = UserFactory()
    volunteer, festival = _veteran_with_prior_editions(organizer, 2)
    team = create_team(organizer, festival, "Bar")
    set_rule(organizer, festival.series, "auto_accept_returning", True, {"editions": 3})

    application = apply_to_festival(volunteer, festival, [team.pk])

    assert application.status == ApplicationStatus.PENDING


@pytest.mark.django_db
def test_disabled_rule_does_not_auto_accept():
    """
    Given the auto-accept rule configured but switched off
    When a qualifying volunteer applies
    Then the application stays PENDING
    """
    organizer = UserFactory()
    volunteer, festival = _veteran_with_prior_editions(organizer, 5)
    team = create_team(organizer, festival, "Bar")
    set_rule(
        organizer, festival.series, "auto_accept_returning", False, {"editions": 2}
    )

    application = apply_to_festival(volunteer, festival, [team.pk])

    assert application.status == ApplicationStatus.PENDING


@pytest.mark.django_db
def test_banned_veteran_is_never_auto_accepted():
    """
    Given a qualifying returning volunteer who is banned from the series
    When they apply while auto-accept is on
    Then the application stays PENDING so an admin sees it
    """
    organizer = UserFactory()
    volunteer, festival = _veteran_with_prior_editions(organizer, 4)
    team = create_team(organizer, festival, "Bar")
    set_rule(organizer, festival.series, "auto_accept_returning", True, {"editions": 2})
    ban_user(organizer, festival, volunteer.pk, reason="No-show last year")

    application = apply_to_festival(volunteer, festival, [team.pk])

    assert application.status == ApplicationStatus.PENDING


@pytest.mark.django_db
def test_reapplying_after_withdrawal_also_auto_accepts():
    """
    Given a qualifying volunteer who withdrew and applies again
    When auto-accept is on
    Then the revived application is ACCEPTED, not reset to PENDING
    """
    organizer = UserFactory()
    volunteer, festival = _veteran_with_prior_editions(organizer, 2)
    team = create_team(organizer, festival, "Bar")
    application = apply_to_festival(volunteer, festival, [team.pk])
    application.status = ApplicationStatus.WITHDRAWN
    application.save(update_fields=["status"])
    set_rule(organizer, festival.series, "auto_accept_returning", True, {"editions": 2})

    revived = apply_to_festival(volunteer, festival, [team.pk])

    assert revived.pk == application.pk
    assert revived.status == ApplicationStatus.ACCEPTED


# ── max_assignments_per_day ───────────────────────────────────────────────────


@pytest.mark.django_db
def test_daily_cap_blocks_a_second_shift_on_the_same_day():
    """
    Given a series capping volunteers at one shift per day
    When an admin assigns someone to a second, non-overlapping shift that day
    Then the assignment is refused
    """
    organizer = UserFactory()
    festival = _festival(organizer)
    team = create_team(organizer, festival, "Bar")
    volunteer = UserFactory()
    application = festival.applications.create(
        applicant=volunteer, status=ApplicationStatus.ACCEPTED
    )
    morning = create_shift(
        organizer, festival, start=_dt(1, 9), end=_dt(1, 12), team_id=team.pk
    )[0]
    evening = create_shift(
        organizer, festival, start=_dt(1, 18), end=_dt(1, 22), team_id=team.pk
    )[0]
    set_rule(organizer, festival.series, "max_assignments_per_day", True, {"max": 1})

    assign_volunteer(organizer, morning, application.pk)

    with pytest.raises(ValidationError):
        assign_volunteer(organizer, evening, application.pk)


@pytest.mark.django_db
def test_daily_cap_leaves_the_next_day_free():
    """
    Given the same one-per-day cap and a volunteer already booked on day 1
    When an admin assigns them on day 2
    Then it goes through
    """
    organizer = UserFactory()
    festival = _festival(organizer)
    team = create_team(organizer, festival, "Bar")
    volunteer = UserFactory()
    application = festival.applications.create(
        applicant=volunteer, status=ApplicationStatus.ACCEPTED
    )
    day_one = create_shift(
        organizer, festival, start=_dt(1, 9), end=_dt(1, 12), team_id=team.pk
    )[0]
    day_two = create_shift(
        organizer, festival, start=_dt(2, 9), end=_dt(2, 12), team_id=team.pk
    )[0]
    set_rule(organizer, festival.series, "max_assignments_per_day", True, {"max": 1})

    assign_volunteer(organizer, day_one, application.pk)
    assign_volunteer(organizer, day_two, application.pk)

    assert day_two.assignments.count() == 1


@pytest.mark.django_db
def test_no_cap_configured_allows_several_shifts_a_day():
    """
    Given a series with no daily cap
    When an admin books the same volunteer on two shifts the same day
    Then both stick
    """
    organizer = UserFactory()
    festival = _festival(organizer)
    team = create_team(organizer, festival, "Bar")
    volunteer = UserFactory()
    application = festival.applications.create(
        applicant=volunteer, status=ApplicationStatus.ACCEPTED
    )
    morning = create_shift(
        organizer, festival, start=_dt(1, 9), end=_dt(1, 12), team_id=team.pk
    )[0]
    evening = create_shift(
        organizer, festival, start=_dt(1, 18), end=_dt(1, 22), team_id=team.pk
    )[0]

    assign_volunteer(organizer, morning, application.pk)
    assign_volunteer(organizer, evening, application.pk)

    assert morning.assignments.count() == 1
    assert evening.assignments.count() == 1
