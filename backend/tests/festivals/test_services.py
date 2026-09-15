from datetime import date

import pytest
from django.core.exceptions import ValidationError

from crewlybase.apps.festivals.services import (
    create_festival,
    create_team,
    delete_festival,
    get_festival,
    list_festivals,
    transition_festival,
    update_festival,
)
from tests.factories import UserFactory


@pytest.mark.django_db
def test_create_festival_success():
    """
    Given an authenticated organizer
    When they submit valid festival details
    Then a festival is created, linked to that user, and the user becomes an organizer
    """
    user = UserFactory()
    festival = create_festival(
        user=user,
        name="SunFest 2026",
        description="Annual outdoor music festival.",
        start_date=date(2026, 8, 1),
        end_date=date(2026, 8, 3),
        location="Lyon",
    )
    assert festival.pk is not None
    assert festival.series.organizer == user
    assert festival.name == "SunFest 2026"
    user.account.refresh_from_db()
    assert user.account.is_organizer is True


@pytest.mark.django_db
def test_create_festival_end_before_start():
    """
    Given an organizer
    When end_date is before start_date
    Then a ValidationError is raised and no festival is created
    """
    user = UserFactory()
    with pytest.raises(ValidationError, match="end_date"):
        create_festival(
            user=user,
            name="Bad Dates Fest",
            description="desc",
            start_date=date(2026, 8, 3),
            end_date=date(2026, 8, 1),
            location="Somewhere",
        )


@pytest.mark.django_db
def test_list_festivals_returns_own():
    """
    Given two organizers each with festivals
    When list_festivals is called for one organizer
    Then only their festivals are returned
    """
    user1 = UserFactory(email="alice@test.com")
    user2 = UserFactory(email="bob@test.com")
    create_festival(user1, "Fest A", "desc", date(2026, 8, 1), date(2026, 8, 3), "Lyon")
    create_festival(
        user2, "Fest B", "desc", date(2026, 8, 1), date(2026, 8, 3), "Paris"
    )

    result = list_festivals(user1)
    assert len(result) == 1
    assert result[0].name == "Fest A"


@pytest.mark.django_db
def test_list_festivals_empty():
    """
    Given an organizer with no festivals
    When list_festivals is called
    Then an empty list is returned
    """
    user = UserFactory()
    assert list(list_festivals(user)) == []


@pytest.mark.django_db
def test_get_festival_success():
    """
    Given an organizer with a festival
    When get_festival is called with the correct user
    Then the festival is returned
    """
    user = UserFactory()
    festival = create_festival(
        user, "SunFest", "desc", date(2026, 8, 1), date(2026, 8, 3), "Lyon"
    )
    result = get_festival(user, festival.pk)
    assert result.pk == festival.pk


@pytest.mark.django_db
def test_get_festival_not_found():
    """
    Given an organizer
    When get_festival is called with a nonexistent ID
    Then None is returned
    """
    user = UserFactory()
    assert get_festival(user, 99999) is None


@pytest.mark.django_db
def test_get_festival_wrong_organizer():
    """
    Given two organizers and a festival belonging to one
    When the other organizer calls get_festival
    Then None is returned (not their festival)
    """
    user1 = UserFactory(email="alice@test.com")
    user2 = UserFactory(email="bob@test.com")
    festival = create_festival(
        user1, "SunFest", "desc", date(2026, 8, 1), date(2026, 8, 3), "Lyon"
    )
    assert get_festival(user2, festival.pk) is None


@pytest.mark.django_db
def test_update_festival_success():
    """
    Given an organizer with a festival
    When update_festival is called with new data
    Then the festival fields are updated
    """
    user = UserFactory()
    festival = create_festival(
        user, "Old Name", "desc", date(2026, 8, 1), date(2026, 8, 3), "Lyon"
    )
    updated = update_festival(
        user=user,
        festival=festival,
        name="New Name",
        description="new desc",
        start_date=date(2026, 9, 1),
        end_date=date(2026, 9, 3),
        location="Bordeaux",
    )
    assert updated.name == "New Name"
    assert updated.location == "Bordeaux"


@pytest.mark.django_db
def test_update_festival_end_before_start():
    """
    Given a festival
    When update_festival is called with end_date before start_date
    Then a ValidationError is raised
    """
    user = UserFactory()
    festival = create_festival(
        user, "Fest", "desc", date(2026, 8, 1), date(2026, 8, 3), "Lyon"
    )
    with pytest.raises(ValidationError, match="end_date"):
        update_festival(
            user=user,
            festival=festival,
            name="Fest",
            description="desc",
            start_date=date(2026, 8, 3),
            end_date=date(2026, 8, 1),
            location="Lyon",
        )


@pytest.mark.django_db
def test_delete_festival():
    """
    Given an organizer with a festival
    When delete_festival is called
    Then the festival no longer exists
    """
    from crewlybase.apps.festivals.models import Festival

    user = UserFactory()
    festival = create_festival(
        user, "Gone Fest", "desc", date(2026, 8, 1), date(2026, 8, 3), "Lyon"
    )
    delete_festival(festival)
    assert not Festival.objects.filter(pk=festival.pk).exists()


@pytest.mark.django_db
def test_transition_draft_to_open():
    """
    Given a festival in DRAFT status with a team
    When transitioned to OPEN
    Then status becomes OPEN
    """
    user = UserFactory()
    festival = create_festival(
        user, "Fest", "desc", date(2026, 8, 1), date(2026, 8, 3), "Lyon"
    )
    create_team(user, festival, "General")
    result = transition_festival(festival, "OPEN")
    assert result.status == "OPEN"


@pytest.mark.django_db
def test_transition_open_to_reviewing():
    """
    Given a festival in OPEN status
    When transitioned to REVIEWING
    Then status becomes REVIEWING
    """
    user = UserFactory()
    festival = create_festival(
        user, "Fest", "desc", date(2026, 8, 1), date(2026, 8, 3), "Lyon"
    )
    create_team(user, festival, "General")
    transition_festival(festival, "OPEN")
    result = transition_festival(festival, "REVIEWING")
    assert result.status == "REVIEWING"


@pytest.mark.django_db
def test_transition_reviewing_to_closed():
    """
    Given a festival in REVIEWING status
    When transitioned to CLOSED
    Then status becomes CLOSED
    """
    user = UserFactory()
    festival = create_festival(
        user, "Fest", "desc", date(2026, 8, 1), date(2026, 8, 3), "Lyon"
    )
    create_team(user, festival, "General")
    transition_festival(festival, "OPEN")
    transition_festival(festival, "REVIEWING")
    result = transition_festival(festival, "CLOSED")
    assert result.status == "CLOSED"


@pytest.mark.django_db
def test_transition_invalid_raises():
    """
    Given a festival in CLOSED status
    When transitioned back to OPEN
    Then a ValidationError is raised
    """
    user = UserFactory()
    festival = create_festival(
        user, "Fest", "desc", date(2026, 8, 1), date(2026, 8, 3), "Lyon"
    )
    create_team(user, festival, "General")
    transition_festival(festival, "OPEN")
    transition_festival(festival, "REVIEWING")
    transition_festival(festival, "CLOSED")
    with pytest.raises(ValidationError, match="Cannot transition"):
        transition_festival(festival, "OPEN")
