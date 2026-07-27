from django.core.exceptions import ValidationError
from ninja import Router

from crewlybase.apps.accounts.auth import BearerAuth
from crewlybase.apps.applications.models import Application
from crewlybase.apps.applications.schemas import (
    ApplicationAdminOut,
    ApplicationReviewIn,
)
from crewlybase.apps.applications.services import (
    list_festival_applications,
    review_application,
)
from crewlybase.apps.festivals.models import Festival
from crewlybase.apps.festivals.schemas import (
    FestivalIn,
    FestivalOut,
    FestivalPatchIn,
    FestivalStatusIn,
)
from crewlybase.apps.festivals.services import (
    create_festival,
    delete_festival,
    list_festivals,
    transition_festival,
    update_festival,
)

router = Router(tags=["festivals"], auth=BearerAuth())


def _get_or_404(request, festival_id: int):
    festival = Festival.objects.filter(pk=festival_id).first()
    if festival is None:
        return None, "not_found"
    if festival.organizer_id != request.auth.pk:
        return None, "forbidden"
    return festival, None


def _validation_error_detail(e: ValidationError) -> str:
    return " ".join(msg for msgs in e.message_dict.values() for msg in msgs)


@router.get("", response={200: list[FestivalOut]})
def list_all(request):
    return 200, list(list_festivals(request.auth))


@router.post("", response={201: FestivalOut, 422: dict})
def create(request, payload: FestivalIn):
    try:
        festival = create_festival(
            user=request.auth,
            name=payload.name,
            description=payload.description,
            start_date=payload.start_date,
            end_date=payload.end_date,
            location=payload.location,
        )
        return 201, festival
    except ValidationError as e:
        return 422, {"detail": _validation_error_detail(e)}


@router.get("/{festival_id}", response={200: FestivalOut, 403: dict, 404: dict})
def retrieve(request, festival_id: int):
    festival, error = _get_or_404(request, festival_id)
    if error == "not_found":
        return 404, {"detail": "Not Found"}
    if error == "forbidden":
        return 403, {"detail": "You do not have permission to access this festival."}
    return 200, festival


@router.patch(
    "/{festival_id}/status",
    response={200: FestivalOut, 403: dict, 404: dict, 422: dict},
)
def update_status(request, festival_id: int, payload: FestivalStatusIn):
    festival, error = _get_or_404(request, festival_id)
    if error == "not_found":
        return 404, {"detail": "Not Found"}
    if error == "forbidden":
        return 403, {"detail": "You do not have permission to access this festival."}
    try:
        return 200, transition_festival(festival, payload.status)
    except ValidationError as e:
        return 422, {"detail": _validation_error_detail(e)}


@router.put(
    "/{festival_id}", response={200: FestivalOut, 403: dict, 404: dict, 422: dict}
)
def replace(request, festival_id: int, payload: FestivalIn):
    festival, error = _get_or_404(request, festival_id)
    if error == "not_found":
        return 404, {"detail": "Not Found"}
    if error == "forbidden":
        return 403, {"detail": "You do not have permission to access this festival."}
    try:
        updated = update_festival(
            festival=festival,
            name=payload.name,
            description=payload.description,
            start_date=payload.start_date,
            end_date=payload.end_date,
            location=payload.location,
        )
        return 200, updated
    except ValidationError as e:
        return 422, {"detail": _validation_error_detail(e)}


@router.patch(
    "/{festival_id}", response={200: FestivalOut, 403: dict, 404: dict, 422: dict}
)
def partial_update(request, festival_id: int, payload: FestivalPatchIn):
    festival, error = _get_or_404(request, festival_id)
    if error == "not_found":
        return 404, {"detail": "Not Found"}
    if error == "forbidden":
        return 403, {"detail": "You do not have permission to access this festival."}
    data = payload.model_dump(exclude_unset=True)
    try:
        updated = update_festival(
            festival=festival,
            name=data.get("name", festival.name),
            description=data.get("description", festival.description),
            start_date=data.get("start_date", festival.start_date),
            end_date=data.get("end_date", festival.end_date),
            location=data.get("location", festival.location),
        )
        return 200, updated
    except ValidationError as e:
        return 422, {"detail": _validation_error_detail(e)}


@router.delete("/{festival_id}", response={204: None, 403: dict, 404: dict})
def destroy(request, festival_id: int):
    festival, error = _get_or_404(request, festival_id)
    if error == "not_found":
        return 404, {"detail": "Not Found"}
    if error == "forbidden":
        return 403, {"detail": "You do not have permission to access this festival."}
    delete_festival(festival)
    return 204, None


@router.get(
    "/{festival_id}/applications",
    response={200: list[ApplicationAdminOut], 403: dict, 404: dict},
)
def festival_applications(request, festival_id: int):
    festival, error = _get_or_404(request, festival_id)
    if error == "not_found":
        return 404, {"detail": "Not Found"}
    if error == "forbidden":
        return 403, {"detail": "You do not have permission to access this festival."}
    try:
        apps = list_festival_applications(request.auth, festival)
        return 200, list(apps)
    except ValidationError as e:
        return 403, {"detail": _validation_error_detail(e)}


@router.patch(
    "/{festival_id}/applications/{app_id}",
    response={200: ApplicationAdminOut, 403: dict, 404: dict, 422: dict},
)
def review_app(request, festival_id: int, app_id: int, payload: ApplicationReviewIn):
    festival, error = _get_or_404(request, festival_id)
    if error == "not_found":
        return 404, {"detail": "Not Found"}
    if error == "forbidden":
        return 403, {"detail": "You do not have permission to access this festival."}
    application = (
        Application.objects.filter(pk=app_id, festival=festival)
        .select_related("applicant__account")
        .first()
    )
    if application is None:
        return 404, {"detail": "Application not found."}
    try:
        return 200, review_application(request.auth, application, payload.status)
    except ValidationError as e:
        return 422, {"detail": _validation_error_detail(e)}
