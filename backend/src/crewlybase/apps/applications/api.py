from django.core.exceptions import ValidationError
from ninja import Router

from crewlybase.apps.accounts.auth import BearerAuth
from crewlybase.apps.applications.models import Application
from crewlybase.apps.applications.schemas import (
    ApplicationIn,
    ApplicationOut,
    MyApplicationOut,
    OpenFestivalOut,
)
from crewlybase.apps.applications.services import (
    apply_to_festival,
    list_my_applications,
    list_open_festivals,
    withdraw_application,
)
from crewlybase.apps.festivals.models import Festival

router = Router(tags=["applications"], auth=BearerAuth())


@router.get("/open-festivals", response={200: list[OpenFestivalOut]})
def open_festivals(request):
    return 200, list(list_open_festivals(request.auth))


@router.get("/mine", response={200: list[MyApplicationOut]})
def my_applications(request):
    return 200, list(list_my_applications(request.auth))


@router.post(
    "/{application_id}/withdraw",
    response={200: MyApplicationOut, 403: dict, 404: dict, 422: dict},
)
def withdraw(request, application_id: int):
    application = (
        Application.objects.filter(pk=application_id).select_related("festival").first()
    )
    if application is None:
        return 404, {"detail": "Application not found."}
    try:
        return 200, withdraw_application(request.auth, application)
    except ValidationError as e:
        detail = " ".join(msg for msgs in e.message_dict.values() for msg in msgs)
        if "not your" in detail:
            return 403, {"detail": detail}
        return 422, {"detail": detail}


@router.post(
    "/festivals/{festival_id}/apply",
    response={201: ApplicationOut, 403: dict, 404: dict, 409: dict, 422: dict},
)
def apply(request, festival_id: int, payload: ApplicationIn):
    festival = Festival.objects.filter(pk=festival_id).select_related("series").first()
    if festival is None:
        return 404, {"detail": "Festival not found."}
    try:
        application = apply_to_festival(
            request.auth, festival, payload.team_ids, payload.teammate_preference
        )
        return 201, application
    except ValidationError as e:
        detail = " ".join(msg for msgs in e.message_dict.values() for msg in msgs)
        if "already applied" in detail:
            return 409, {"detail": detail}
        if "cannot apply" in detail.lower() or "organizer" in detail.lower():
            return 403, {"detail": detail}
        return 422, {"detail": detail}
