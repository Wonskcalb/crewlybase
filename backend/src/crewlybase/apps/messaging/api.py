from django.core.exceptions import ValidationError
from ninja import Router

from crewlybase.apps.accounts.auth import BearerAuth
from crewlybase.apps.festivals.models import Festival
from crewlybase.apps.messaging.models import Announcement
from crewlybase.apps.messaging.schemas import AnnouncementIn, AnnouncementOut
from crewlybase.apps.messaging.services import (
    list_announcements,
    mark_read,
    post_announcement,
)

router = Router(tags=["messaging"], auth=BearerAuth())


@router.post(
    "/{festival_id}/announcements",
    response={201: AnnouncementOut, 403: dict},
)
def create_announcement(request, festival_id: int, payload: AnnouncementIn):
    festival = Festival.objects.get(pk=festival_id)
    try:
        announcement = post_announcement(request.auth, festival, payload.dict())
    except ValidationError as e:
        return 403, {"detail": " ".join(e.messages)}
    return 201, announcement


@router.get(
    "/{festival_id}/announcements",
    response={200: list[AnnouncementOut], 404: dict},
)
def announcements(request, festival_id: int):
    festival = Festival.objects.filter(pk=festival_id).first()
    if festival is None:
        return 404, {"detail": "Not Found"}
    return 200, list_announcements(request.auth, festival)


@router.post("/announcements/{announcement_id}/read", response={204: None, 404: dict})
def read_announcement(request, announcement_id: int):
    announcement = Announcement.objects.filter(pk=announcement_id).first()
    if announcement is None:
        return 404, {"detail": "Not Found"}
    mark_read(request.auth, announcement)
    return 204, None
