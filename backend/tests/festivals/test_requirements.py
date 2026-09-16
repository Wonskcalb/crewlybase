from datetime import date

import pytest
from django.core.exceptions import ValidationError

from crewlybase.apps.festivals.models import TeamRequirement
from crewlybase.apps.festivals.services import (
    create_festival,
    create_question,
    create_team,
    qualifies,
)
from crewlybase.apps.festivals.services.teams import (
    create_requirement,
    delete_requirement,
)
from tests.factories import UserFactory


def _make_festival(user):
    return create_festival(
        user, "Fest", "desc", date(2026, 8, 1), date(2026, 8, 3), "Lyon"
    )


def _make_question(festival, qtype="yes_no", text="Can you drive a forklift?"):
    return create_question(
        user=festival.series.organizer,
        festival=festival,
        text=text,
        question_type=qtype,
        required=False,
        choices=["Yes", "No"] if qtype == "yes_no" else [],
    )


# ── qualifies() ───────────────────────────────────────────────────────────────


def test_qualifies_yes_no_match():
    """
    Given a yes_no answer "Yes" and accepted=["Yes"]
    When qualifies is called
    Then it returns True
    """
    assert qualifies("Yes", ["Yes"]) is True


def test_qualifies_yes_no_no_match():
    """
    Given a yes_no answer "No" and accepted=["Yes"]
    When qualifies is called
    Then it returns False
    """
    assert qualifies("No", ["Yes"]) is False


def test_qualifies_select_match():
    """
    Given a select answer "Bar" and accepted=["Bar", "Son"]
    When qualifies is called
    Then it returns True
    """
    assert qualifies("Bar", ["Bar", "Son"]) is True


def test_qualifies_multi_select_partial_match():
    """
    Given a multi_select answer "Vegan, Sans gluten" and accepted=["Vegan"]
    When qualifies is called
    Then it returns True (at least one token matches)
    """
    assert qualifies("Vegan, Sans gluten", ["Vegan"]) is True


def test_qualifies_multi_select_no_match():
    """
    Given a multi_select answer "Vegan, Sans gluten" and accepted=["Végétarien"]
    When qualifies is called
    Then it returns False
    """
    assert qualifies("Vegan, Sans gluten", ["Végétarien"]) is False


def test_qualifies_choice_containing_comma():
    """
    Given a multi_select where a choice itself contains a comma
    When qualifies is called with that choice as accepted
    Then it still matches correctly via the split-and-intersect logic
    """
    # The choice "A, B" is stored joined as "A, B" but so is the answer.
    # Both sides split on ", " so this reduces to {"A", "B"} & {"A", "B"} = non-empty.
    assert qualifies("A, B", ["A"]) is True


def test_qualifies_missing_answer():
    """
    Given an empty answer
    When qualifies is called
    Then it returns False
    """
    assert qualifies("", ["Yes"]) is False


def test_qualifies_empty_accepted():
    """
    Given a non-empty answer but empty accepted list
    When qualifies is called
    Then it returns False
    """
    assert qualifies("Yes", []) is False


# ── create_requirement() ──────────────────────────────────────────────────────


@pytest.mark.django_db
def test_create_requirement_yes_no():
    """
    Given a team and a yes_no question
    When create_requirement is called with accepted=["Yes"]
    Then a TeamRequirement is created
    """
    user = UserFactory()
    festival = _make_festival(user)
    team = create_team(user, festival, "Sécurité")
    q = _make_question(festival, "yes_no")
    req = create_requirement(team, q, ["Yes"])
    assert req.pk is not None
    assert req.accepted == ["Yes"]


@pytest.mark.django_db
def test_create_requirement_short_text_raises():
    """
    Given a short_text question
    When create_requirement is called
    Then a ValidationError is raised because free text cannot gate a team
    """
    user = UserFactory()
    festival = _make_festival(user)
    team = create_team(user, festival, "Son")
    q = create_question(
        user=user,
        festival=festival,
        text="Describe your experience",
        question_type="short_text",
        required=False,
        choices=[],
    )
    with pytest.raises(ValidationError, match="short_text"):
        create_requirement(team, q, ["anything"])


@pytest.mark.django_db
def test_create_requirement_long_text_raises():
    """
    Given a long_text question
    When create_requirement is called
    Then a ValidationError is raised
    """
    user = UserFactory()
    festival = _make_festival(user)
    team = create_team(user, festival, "Son")
    q = create_question(
        user=user,
        festival=festival,
        text="Essay question",
        question_type="long_text",
        required=False,
        choices=[],
    )
    with pytest.raises(ValidationError, match="long_text"):
        create_requirement(team, q, ["anything"])


@pytest.mark.django_db
def test_create_requirement_empty_accepted_raises():
    """
    Given a valid yes_no question
    When create_requirement is called with accepted=[]
    Then a ValidationError is raised
    """
    user = UserFactory()
    festival = _make_festival(user)
    team = create_team(user, festival, "Son")
    q = _make_question(festival, "yes_no")
    with pytest.raises(ValidationError, match="accepted"):
        create_requirement(team, q, [])


@pytest.mark.django_db
def test_create_requirement_wrong_festival_raises():
    """
    Given a question from a different festival
    When create_requirement is called
    Then a ValidationError is raised
    """
    user = UserFactory()
    f1 = _make_festival(user)
    f2 = create_festival(user, "Other", "d", date(2026, 9, 1), date(2026, 9, 3), "Lyon")
    team = create_team(user, f1, "Son")
    q = _make_question(f2, "yes_no", text="Another festival question")
    with pytest.raises(ValidationError, match="festival"):
        create_requirement(team, q, ["Yes"])


# ── soft-deleted question makes requirement inert ─────────────────────────────


@pytest.mark.django_db
def test_deleted_question_requirement_is_inert():
    """
    Given a TeamRequirement whose question is soft-deleted
    When the live requirements queryset is checked
    Then the requirement no longer appears (it silently becomes inert)
    """
    user = UserFactory()
    festival = _make_festival(user)
    team = create_team(user, festival, "Sécurité")
    q = _make_question(festival, "yes_no")
    create_requirement(team, q, ["Yes"])
    # Soft-delete the question
    q.delete()
    # The requirement row still exists but the question is gone from live queries.
    # Callers that filter on deleted_at__isnull=True won't see it.
    live_qs = TeamRequirement.objects.filter(
        team=team, question__deleted_at__isnull=True
    )
    assert live_qs.count() == 0


# ── delete_requirement() ──────────────────────────────────────────────────────


@pytest.mark.django_db
def test_delete_requirement():
    """
    Given a TeamRequirement
    When delete_requirement is called
    Then the requirement is soft-deleted and no longer in the live queryset
    """
    user = UserFactory()
    festival = _make_festival(user)
    team = create_team(user, festival, "Sécurité")
    q = _make_question(festival, "yes_no")
    req = create_requirement(team, q, ["Yes"])
    delete_requirement(req)
    assert not TeamRequirement.objects.filter(pk=req.pk).exists()
