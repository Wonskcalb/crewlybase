from datetime import date

from django.core.exceptions import ValidationError
from ninja import Router

from crewlybase.apps.accounts.auth import BearerAuth
from crewlybase.apps.festivals.models import Festival
from crewlybase.apps.festivals.services import is_festival_admin, set_ops_window
from crewlybase.apps.scheduling.models import Shift
from crewlybase.apps.scheduling.schemas import (
    OpsWindowIn,
    OpsWindowOut,
    ShiftIn,
    ShiftOut,
)
from crewlybase.apps.scheduling.services import (
    create_shift,
    delete_shift,
    list_shifts,
    update_shift,
)

router = Router(tags=["scheduling"], auth=BearerAuth())


def _validation_error_detail(e: ValidationError) -> str:
    return next(iter(e.message_dict.values()))[0]


def _get_or_404_admin(request, festival_id: int):
    festival = (
        Festival.objects.filter(pk=festival_id)
        .select_related("series__organizer")
        .first()
    )
    if festival is None:
        return None, "not_found"
    if not is_festival_admin(request.auth, festival):
        return None, "forbidden"
    return festival, None


def _shift_or_404_admin(request, shift_id: int):
    shift = (
        Shift.objects.filter(pk=shift_id)
        .select_related("team", "festival__series__organizer")
        .first()
    )
    if shift is None:
        return None, "not_found"
    if not is_festival_admin(request.auth, shift.festival):
        return None, "forbidden"
    return shift, None


_FORBIDDEN = {"detail": "You do not have permission to access this festival."}
_NOT_FOUND = {"detail": "Not Found"}


@router.get(
    "/{festival_id}/shifts", response={200: list[ShiftOut], 403: dict, 404: dict}
)
def festival_shifts(
    request,
    festival_id: int,
    team_id: int | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
):
    festival, error = _get_or_404_admin(request, festival_id)
    if error == "not_found":
        return 404, _NOT_FOUND
    if error == "forbidden":
        return 403, _FORBIDDEN
    return 200, list(list_shifts(festival, team_id, date_from, date_to))


@router.post(
    "/{festival_id}/shifts",
    response={201: list[ShiftOut], 403: dict, 404: dict, 422: dict},
)
def create_festival_shift(request, festival_id: int, payload: ShiftIn):
    festival, error = _get_or_404_admin(request, festival_id)
    if error == "not_found":
        return 404, _NOT_FOUND
    if error == "forbidden":
        return 403, _FORBIDDEN
    try:
        return 201, create_shift(request.auth, festival, **payload.dict())
    except ValidationError as e:
        return 422, {"detail": _validation_error_detail(e)}


@router.put(
    "/shifts/{shift_id}", response={200: ShiftOut, 403: dict, 404: dict, 422: dict}
)
def update_festival_shift(request, shift_id: int, payload: ShiftIn):
    shift, error = _shift_or_404_admin(request, shift_id)
    if error == "not_found":
        return 404, _NOT_FOUND
    if error == "forbidden":
        return 403, _FORBIDDEN
    try:
        fields = payload.dict()
        fields.pop("repeat_until", None)
        return 200, update_shift(request.auth, shift, **fields)
    except ValidationError as e:
        return 422, {"detail": _validation_error_detail(e)}


@router.delete(
    "/shifts/{shift_id}", response={204: None, 403: dict, 404: dict, 422: dict}
)
def delete_festival_shift(request, shift_id: int):
    shift, error = _shift_or_404_admin(request, shift_id)
    if error == "not_found":
        return 404, _NOT_FOUND
    if error == "forbidden":
        return 403, _FORBIDDEN
    delete_shift(request.auth, shift)
    return 204, None


@router.put(
    "/{festival_id}/ops-window",
    response={200: OpsWindowOut, 403: dict, 404: dict, 422: dict},
)
def update_ops_window(request, festival_id: int, payload: OpsWindowIn):
    festival, error = _get_or_404_admin(request, festival_id)
    if error == "not_found":
        return 404, _NOT_FOUND
    if error == "forbidden":
        return 403, _FORBIDDEN
    try:
        return 200, set_ops_window(
            request.auth, festival, payload.ops_start_date, payload.ops_end_date
        )
    except ValidationError as e:
        return 422, {"detail": _validation_error_detail(e)}
