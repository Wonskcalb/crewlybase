import base64
import json
from datetime import date

import altcha
import pytest
from django.contrib.auth.models import User
from django.core.exceptions import ValidationError

from crewlybase.apps.accounts.models import SolvedCaptcha, Token
from crewlybase.apps.accounts.services import (
    authenticate_user,
    create_captcha_challenge,
    get_token,
    register_user,
    revoke_token,
    update_account,
    verify_captcha,
)
from tests.factories import TokenFactory, UserFactory


def solved_captcha() -> str:
    """A fresh, valid Altcha payload (single-use, like a real browser solve)."""
    c = create_captcha_challenge()
    sol = altcha.solve_challenge_v1(
        c["challenge"], c["salt"], c["algorithm"], c["maxnumber"], 0
    )
    payload = {
        "algorithm": c["algorithm"],
        "challenge": c["challenge"],
        "number": sol.number,
        "salt": c["salt"],
        "signature": c["signature"],
    }
    return base64.b64encode(json.dumps(payload).encode()).decode()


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
        captcha=solved_captcha(),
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
    register_user(
        "ada@festival.com",
        "securepass",
        "Ada",
        "Lovelace",
        bd,
        "London",
        solved_captcha(),
    )
    with pytest.raises(ValidationError, match="email"):
        register_user(
            "ada@festival.com",
            "otherpass",
            "Other",
            "Person",
            bd,
            "Paris",
            solved_captcha(),
        )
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
            "ada@festival.com",
            "short",
            "Ada",
            "Lovelace",
            date(1990, 1, 1),
            "London",
            solved_captcha(),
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


@pytest.mark.django_db
def test_verify_captcha_valid(db):
    """
    Given a freshly solved Altcha challenge
    When verify_captcha is called
    Then it passes and records the challenge as consumed
    """
    verify_captcha(solved_captcha())
    assert SolvedCaptcha.objects.count() == 1


@pytest.mark.django_db
def test_verify_captcha_invalid_payload(db):
    """
    Given a garbage/tampered captcha payload
    When verify_captcha is called
    Then a ValidationError is raised and nothing is consumed
    """
    with pytest.raises(ValidationError, match="captcha"):
        verify_captcha("not-a-valid-payload")
    assert SolvedCaptcha.objects.count() == 0


@pytest.mark.django_db
def test_verify_captcha_replay_rejected(db):
    """
    Given a captcha payload that was already spent
    When verify_captcha is called again with the same payload
    Then a ValidationError is raised (anti-replay)
    """
    payload = solved_captcha()
    verify_captcha(payload)
    with pytest.raises(ValidationError, match="already used"):
        verify_captcha(payload)
    assert SolvedCaptcha.objects.count() == 1


@pytest.mark.django_db
def test_update_account_persists_language(db):
    """
    Given an existing user with the default English preference
    When update_account is called with language="fr"
    Then the Account stores "fr"
    """
    user = UserFactory()
    assert user.account.language == "en"
    update_account(
        user,
        first_name="A",
        last_name="B",
        birth_date=date(1990, 1, 1),
        location="Paris",
        language="fr",
    )
    user.account.refresh_from_db()
    assert user.account.language == "fr"


@pytest.mark.django_db
def test_update_account_rejects_unknown_language(db):
    """
    Given an existing user
    When update_account is called with an unsupported language code
    Then a ValidationError is raised and the stored preference is unchanged
    """
    user = UserFactory()
    with pytest.raises(ValidationError, match="language"):
        update_account(
            user,
            first_name="A",
            last_name="B",
            birth_date=date(1990, 1, 1),
            location="Paris",
            language="de",
        )
    user.account.refresh_from_db()
    assert user.account.language == "en"


@pytest.mark.django_db
def test_update_account_default_theme_is_dark(db):
    """
    Given a newly registered user
    When no theme has ever been set
    Then the Account defaults to "DARK"
    """
    user = UserFactory()
    assert user.account.theme == "DARK"


@pytest.mark.django_db
def test_update_account_persists_theme(db):
    """
    Given an existing user with the default DARK theme
    When update_account is called with theme="LIGHT"
    Then the Account stores "LIGHT"
    """
    user = UserFactory()
    update_account(
        user,
        first_name="A",
        last_name="B",
        birth_date=date(1990, 1, 1),
        location="Paris",
        theme="LIGHT",
    )
    user.account.refresh_from_db()
    assert user.account.theme == "LIGHT"


@pytest.mark.django_db
def test_update_account_rejects_unknown_theme(db):
    """
    Given an existing user
    When update_account is called with an unsupported theme value
    Then a ValidationError is raised and the stored preference is unchanged
    """
    user = UserFactory()
    with pytest.raises(ValidationError, match="theme"):
        update_account(
            user,
            first_name="A",
            last_name="B",
            birth_date=date(1990, 1, 1),
            location="Paris",
            theme="BLUE",
        )
    user.account.refresh_from_db()
    assert user.account.theme == "DARK"


@pytest.mark.django_db
def test_update_account_theme_only_does_not_require_profile_fields(db):
    """
    Given an existing user with no birth_date or location set
    When update_account is called with only theme="LIGHT"
    Then it succeeds and leaves birth_date/location untouched
    """
    user = UserFactory()
    user.account.birth_date = None
    user.account.location = ""
    user.account.save(update_fields=["birth_date", "location"])

    update_account(user, theme="LIGHT")

    user.account.refresh_from_db()
    assert user.account.theme == "LIGHT"
    assert user.account.birth_date is None
    assert user.account.location == ""
