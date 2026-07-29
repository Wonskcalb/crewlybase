from datetime import date

import pytest
from django.core.exceptions import ValidationError

from crewlybase.apps.festivals.models import FestivalTeam
from crewlybase.apps.festivals.services import (
    create_festival,
    create_team,
    delete_team,
    list_teams,
    reorder_teams,
    transition_festival,
    update_team,
)
from tests.factories import UserFactory


def _make_festival(user):
    return create_festival(
        user, "Fest", "desc", date(2026, 8, 1), date(2026, 8, 3), "Lyon"
    )


@pytest.mark.django_db
def test_create_team_success():
    """
    Given an organizer with a festival
    When create_team is called with a valid name
    Then a FestivalTeam is created
    """
    user = UserFactory()
    festival = _make_festival(user)
    team = create_team(user, festival, "Sound")
    assert team.pk is not None
    assert team.name == "Sound"
    assert team.festival == festival


@pytest.mark.django_db
def test_create_team_order_increments():
    """
    Given a festival with one team
    When a second team is created
    Then its order is 1 greater
    """
    user = UserFactory()
    festival = _make_festival(user)
    t1 = create_team(user, festival, "Sound")
    t2 = create_team(user, festival, "Light")
    assert t2.order > t1.order


@pytest.mark.django_db
def test_create_team_duplicate_name_raises():
    """
    Given a festival with a team named "Sound"
    When another team with the same name is created
    Then a ValidationError is raised
    """
    user = UserFactory()
    festival = _make_festival(user)
    create_team(user, festival, "Sound")
    with pytest.raises(ValidationError, match="name"):
        create_team(user, festival, "Sound")


@pytest.mark.django_db
def test_create_team_non_admin_raises():
    """
    Given a user who is not an admin of the festival
    When they try to create a team
    Then a ValidationError is raised
    """
    owner = UserFactory(email="owner@test.com")
    other = UserFactory(email="other@test.com")
    festival = _make_festival(owner)
    with pytest.raises(ValidationError):
        create_team(other, festival, "Sound")


@pytest.mark.django_db
def test_update_team_success():
    """
    Given a festival with a team
    When update_team is called with a new name
    Then the team name is updated
    """
    user = UserFactory()
    festival = _make_festival(user)
    team = create_team(user, festival, "Sound")
    updated = update_team(user, festival, team, "Light")
    assert updated.name == "Light"


@pytest.mark.django_db
def test_update_team_duplicate_name_raises():
    """
    Given a festival with teams "Sound" and "Light"
    When "Sound" is renamed to "Light"
    Then a ValidationError is raised
    """
    user = UserFactory()
    festival = _make_festival(user)
    t1 = create_team(user, festival, "Sound")
    create_team(user, festival, "Light")
    with pytest.raises(ValidationError, match="name"):
        update_team(user, festival, t1, "Light")


@pytest.mark.django_db
def test_delete_team_success():
    """
    Given a festival with a team
    When delete_team is called
    Then the team no longer exists
    """
    user = UserFactory()
    festival = _make_festival(user)
    team = create_team(user, festival, "Sound")
    delete_team(user, festival, team)
    assert not FestivalTeam.objects.filter(pk=team.pk).exists()


@pytest.mark.django_db
def test_reorder_teams_success():
    """
    Given a festival with three teams
    When reorder_teams is called with a new order
    Then teams are returned in the new order
    """
    user = UserFactory()
    festival = _make_festival(user)
    t1 = create_team(user, festival, "A")
    t2 = create_team(user, festival, "B")
    t3 = create_team(user, festival, "C")
    result = reorder_teams(user, festival, [t3.pk, t1.pk, t2.pk])
    assert [t.pk for t in result] == [t3.pk, t1.pk, t2.pk]


@pytest.mark.django_db
def test_reorder_teams_invalid_ids_raises():
    """
    Given a festival with two teams
    When reorder_teams is called with a wrong ID set
    Then a ValidationError is raised
    """
    user = UserFactory()
    festival = _make_festival(user)
    t1 = create_team(user, festival, "A")
    create_team(user, festival, "B")
    with pytest.raises(ValidationError, match="IDs"):
        reorder_teams(user, festival, [t1.pk, 99999])


@pytest.mark.django_db
def test_list_teams_returns_ordered():
    """
    Given a festival with teams in specific order
    When list_teams is called
    Then teams are returned ordered by order field
    """
    user = UserFactory()
    festival = _make_festival(user)
    t1 = create_team(user, festival, "A")
    t2 = create_team(user, festival, "B")
    reorder_teams(user, festival, [t2.pk, t1.pk])
    result = list(list_teams(festival))
    assert result[0].pk == t2.pk
    assert result[1].pk == t1.pk


@pytest.mark.django_db
def test_transition_to_open_without_teams_raises():
    """
    Given a festival in DRAFT with no teams
    When transition_festival to OPEN is called
    Then a ValidationError is raised
    """
    user = UserFactory()
    festival = _make_festival(user)
    with pytest.raises(ValidationError, match="team"):
        transition_festival(festival, "OPEN")


@pytest.mark.django_db
def test_transition_to_open_with_teams_succeeds():
    """
    Given a festival in DRAFT with at least one team
    When transition_festival to OPEN is called
    Then it succeeds
    """
    user = UserFactory()
    festival = _make_festival(user)
    create_team(user, festival, "Sound")
    result = transition_festival(festival, "OPEN")
    assert result.status == "OPEN"
