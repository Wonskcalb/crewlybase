from unittest.mock import patch

import pytest
from django.db.utils import OperationalError
from django.test import Client


@pytest.mark.django_db
def test_health_ok():
    """Given a working DB, when hitting /health/, then it returns 200."""
    response = Client().get("/health/")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_health_db_down():
    """Given a DB that raises, when hitting /health/, then it returns 503."""
    with patch("crewlybase.urls.connection.cursor", side_effect=OperationalError):
        response = Client().get("/health/")
    assert response.status_code == 503
    assert response.json() == {"status": "error"}
