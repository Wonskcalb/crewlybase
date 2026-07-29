import pytest

from tests.factories import TokenFactory, UserFactory


@pytest.fixture
def auth_headers(db):
    user = UserFactory()
    token = TokenFactory(user=user)
    return user, {"HTTP_AUTHORIZATION": f"Bearer {token.token}"}
