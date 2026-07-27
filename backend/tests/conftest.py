import pytest
from django.contrib.auth.models import User

from crewlybase.apps.accounts.models import Account, Token


@pytest.fixture
def make_user(db):
    def _make(
        email="user@test.com",
        password="securepass",
        first_name="Test",
        last_name="User",
    ):
        user = User.objects.create_user(
            username=email,
            email=email,
            password=password,
            first_name=first_name,
            last_name=last_name,
        )
        Account.objects.create(user=user)
        return user

    return _make


@pytest.fixture
def make_token(db):
    def _make(user):
        Token.objects.filter(user=user).delete()
        return Token.objects.create(user=user)

    return _make


@pytest.fixture
def auth_headers(make_user, make_token):
    user = make_user()
    token = make_token(user)
    return user, {"HTTP_AUTHORIZATION": f"Bearer {token.token}"}
