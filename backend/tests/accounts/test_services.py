import pytest
from django.contrib.auth.models import User
from django.core.exceptions import ValidationError

from crewlybase.apps.accounts.models import Token
from crewlybase.apps.accounts.services import (
    authenticate_user,
    get_token,
    register_user,
    revoke_token,
)
from tests.factories import TokenFactory, UserFactory


@pytest.mark.django_db
def test_register_success(db):
    """
    Given a visitor with no account
    When they submit valid registration details (email, password, first_name, last_name)
    Then their account is created with an associated Account and they can authenticate
    """
    from datetime import date

    user = register_user(
        email="ada@festival.com",
        password="securepass",
        first_name="Ada",
        last_name="Lovelace",
        birth_date=date(1990, 1, 1),
        location="London",
    )
    assert user.pk is not None
    assert user.email == "ada@festival.com"
    assert user.username == "ada@festival.com"
    assert user.first_name == "Ada"
    assert user.check_password("securepass")
    assert hasattr(user, "account")
    assert user.account.is_organizer is False
    assert user.account.birth_date == date(1990, 1, 1)
    assert user.account.location == "London"


@pytest.mark.django_db
def test_register_duplicate_email(db):
    """
    Given a visitor
    When they register with an email already in use
    Then a ValidationError is raised and no duplicate account is created
    """
    from datetime import date

    bd = date(1990, 1, 1)
    register_user("ada@festival.com", "securepass", "Ada", "Lovelace", bd, "London")
    with pytest.raises(ValidationError, match="email"):
        register_user("ada@festival.com", "otherpass", "Other", "Person", bd, "Paris")
    assert User.objects.filter(email="ada@festival.com").count() == 1


@pytest.mark.django_db
def test_register_short_password(db):
    """
    Given a visitor
    When they submit a password shorter than 8 characters
    Then a ValidationError is raised and no account is created
    """
    from datetime import date

    with pytest.raises(ValidationError):
        register_user(
            "ada@festival.com", "short", "Ada", "Lovelace", date(1990, 1, 1), "London"
        )
    assert User.objects.count() == 0


@pytest.mark.django_db
def test_get_token_creates_token():
    """
    Given a registered user
    When get_token is called
    Then a Token is created and returned
    """
    user = UserFactory()
    token = get_token(user)
    assert token.user == user
    assert Token.objects.filter(user=user).exists()


@pytest.mark.django_db
def test_get_token_replaces_existing():
    """
    Given a user with an existing token
    When get_token is called again
    Then the old token is replaced with a new one
    """
    user = UserFactory()
    old = TokenFactory(user=user)
    new = get_token(user)
    assert new.token != old.token
    assert Token.objects.filter(user=user).count() == 1


@pytest.mark.django_db
def test_authenticate_user_success():
    """
    Given a registered user
    When they authenticate with correct credentials
    Then the User object is returned
    """
    user = UserFactory(email="ada@festival.com", password="securepass")
    result = authenticate_user("ada@festival.com", "securepass")
    assert result == user


@pytest.mark.django_db
def test_authenticate_user_wrong_password():
    """
    Given a registered user
    When they authenticate with incorrect password
    Then None is returned
    """
    UserFactory(email="ada@festival.com", password="securepass")
    assert authenticate_user("ada@festival.com", "wrongpass") is None


@pytest.mark.django_db
def test_revoke_token_removes_token():
    """
    Given a user with an active token
    When revoke_token is called
    Then the token no longer exists
    """
    user = UserFactory()
    TokenFactory(user=user)
    revoke_token(user)
    assert not Token.objects.filter(user=user).exists()


@pytest.mark.django_db
def test_revoke_token_noop_when_none():
    """
    Given a user with no token
    When revoke_token is called
    Then no error is raised
    """
    user = UserFactory()
    revoke_token(user)  # must not raise
