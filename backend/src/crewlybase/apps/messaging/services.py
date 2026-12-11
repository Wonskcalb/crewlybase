from datetime import UTC, datetime

from django.conf import settings
from django.contrib.auth.models import User
from django.core.exceptions import ValidationError
from django.core.mail import send_mail
from django.db.models import Q

from crewlybase.apps.applications.models import Application, ApplicationStatus
from crewlybase.apps.festivals.models import Festival
from crewlybase.apps.messaging.models import Announcement, AnnouncementRead


def post_announcement(user: User, festival: Festival, data: dict) -> Announcement:
    """Create an announcement and email every accepted volunteer."""
    if not user.account.is_organizer:
        raise ValidationError({"festival": "Only organizers can post announcements."})

    announcement = Announcement.objects.create(festival=festival, author=user, **data)

    recipients = Application.objects.filter(
        festival=festival,
        status=ApplicationStatus.ACCEPTED,
        notify_by_email=True,
    )
    for application in recipients:
        send_mail(
            subject=announcement.title,
            message=announcement.body,
            from_email=settings.DEFAULT_FROM_EMAIL,
            recipient_list=[application.applicant.email],
        )
    return announcement


def list_announcements(user: User, festival: Festival) -> list[Announcement]:
    """Published announcements of a festival, newest first, with read state."""
    announcements = Announcement.objects.filter(festival=festival).filter(
        Q(publish_at__isnull=True) | Q(publish_at__lte=datetime.now(UTC))
    )
    result = []
    for announcement in announcements:
        announcement.is_read = announcement.reads.filter(user=user).exists()
        result.append(announcement)
    return result


def mark_read(user: User, announcement: Announcement) -> None:
    if not AnnouncementRead.objects.filter(
        announcement=announcement, user=user
    ).exists():
        AnnouncementRead.objects.create(announcement=announcement, user=user)
