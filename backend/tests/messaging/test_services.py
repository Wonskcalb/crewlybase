from datetime import date

import pytest
from django.core import mail

from crewlybase.apps.applications.models import Application, ApplicationStatus
from crewlybase.apps.festivals.services import create_festival
from crewlybase.apps.messaging.models import AnnouncementRead
from crewlybase.apps.messaging.services import (
    list_announcements,
    mark_read,
    post_announcement,
)
from tests.factories import UserFactory


def _organizer():
    user = UserFactory()
    user.account.is_organizer = True
    user.account.save()
    return user


def _festival(organizer):
    return create_festival(
        organizer, "Fest", "desc", date(2026, 8, 1), date(2026, 8, 3), "Lyon"
    )


@pytest.mark.django_db
def test_post_announcement_emails_accepted_volunteers():
    """
    Given a festival with two accepted volunteers
    When the organizer posts an announcement
    Then both volunteers receive an email
    """
    organizer = _organizer()
    festival = _festival(organizer)
    for _ in range(2):
        Application.objects.create(
            festival=festival,
            applicant=UserFactory(),
            status=ApplicationStatus.ACCEPTED,
        )

    post_announcement(organizer, festival, {"title": "Hello", "body": "Welcome!"})

    assert len(mail.outbox) == 2


@pytest.mark.django_db
def test_list_announcements_shows_read_state():
    """
    Given an announcement the volunteer has read
    When the volunteer lists the announcements
    Then it is marked as read
    """
    organizer = _organizer()
    festival = _festival(organizer)
    volunteer = UserFactory()
    announcement = post_announcement(
        organizer, festival, {"title": "Hello", "body": "Welcome!"}
    )

    mark_read(volunteer, announcement)
    result = list_announcements(volunteer, festival)

    assert len(result) == 1
    assert result[0].is_read is True
    assert AnnouncementRead.objects.count() == 1
