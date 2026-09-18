from datetime import date

from django.core.exceptions import ValidationError
from django.http import HttpResponse
from django.utils.translation import gettext_lazy as _
from ninja import Router

from crewlybase.apps.accounts.auth import BearerAuth
from crewlybase.apps.festivals.models import Festival
from crewlybase.apps.festivals.services import is_festival_admin, set_ops_window
from crewlybase.apps.scheduling.models import Assignment, Shift
from crewlybase.apps.scheduling.schemas import (
    AssignableOut,
    AssignIn,
    AutoAssignApplyIn,
    AutoAssignPreviewIn,
    MoveAssignmentIn,
    MyShiftOut,
    OfferSwapIn,
    OpenSwapOut,
    OpsWindowIn,
    OpsWindowOut,
    PlanOut,
    ShiftIn,
    ShiftOut,
)
from crewlybase.apps.scheduling.services import (
    apply_auto_assign,
    assign_volunteer,
    build_ics,
    clear_assignments,
    create_shift,
    delete_shift,
    list_assignable,
    list_my_assignments,
    list_my_shifts,
    list_open_swaps,
    list_shifts,
    move_assignment,
    offer_swap,
    preview_auto_assign,
    take_swap,
    unassign_volunteer,
    update_shift,
)

router = Router(tags=["scheduling"], auth=BearerAuth())


def _reload(shift: Shift) -> Shift:
    """Re-fetch with assignments prefetched so ShiftOut renders them."""
    return list_shifts(shift.festival).get(pk=shift.pk)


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


_FORBIDDEN = {"detail": _("You do not have permission to access this festival.")}
_NOT_FOUND = {"detail": _("Not Found")}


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
        created = create_shift(request.auth, festival, **payload.dict())
    except ValidationError as e:
        return 422, {"detail": _validation_error_detail(e)}
    return 201, list(list_shifts(festival).filter(pk__in=[s.pk for s in created]))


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
        fields.pop("extra_days", None)
        fields.pop("slot_minutes", None)
        update_shift(request.auth, shift, **fields)
    except ValidationError as e:
        return 422, {"detail": _validation_error_detail(e)}
    return 200, _reload(shift)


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


# ── Assignments ───────────────────────────────────────────────────────────────


@router.get(
    "/{festival_id}/assignable",
    response={200: list[AssignableOut], 403: dict, 404: dict},
)
def festival_assignable(request, festival_id: int):
    festival, error = _get_or_404_admin(request, festival_id)
    if error == "not_found":
        return 404, _NOT_FOUND
    if error == "forbidden":
        return 403, _FORBIDDEN
    return 200, list(list_assignable(festival))


@router.post(
    "/shifts/{shift_id}/assignments",
    response={201: ShiftOut, 403: dict, 404: dict, 422: dict},
)
def assign_to_shift(request, shift_id: int, payload: AssignIn):
    shift, error = _shift_or_404_admin(request, shift_id)
    if error == "not_found":
        return 404, _NOT_FOUND
    if error == "forbidden":
        return 403, _FORBIDDEN
    try:
        assign_volunteer(request.auth, shift, payload.application_id)
    except ValidationError as e:
        return 422, {"detail": _validation_error_detail(e)}
    return 201, _reload(shift)


@router.delete(
    "/shifts/{shift_id}/assignments/{application_id}",
    response={200: ShiftOut, 403: dict, 404: dict},
)
def unassign_from_shift(request, shift_id: int, application_id: int):
    shift, error = _shift_or_404_admin(request, shift_id)
    if error == "not_found":
        return 404, _NOT_FOUND
    if error == "forbidden":
        return 403, _FORBIDDEN
    unassign_volunteer(request.auth, shift, application_id)
    return 200, _reload(shift)


@router.post(
    "/assignments/{assignment_id}/move",
    response={200: list[ShiftOut], 403: dict, 404: dict, 422: dict},
)
def move_volunteer(request, assignment_id: int, payload: MoveAssignmentIn):
    assignment = (
        Assignment.objects.filter(pk=assignment_id)
        .select_related("shift__festival__series__organizer", "application__applicant")
        .first()
    )
    if assignment is None:
        return 404, _NOT_FOUND
    if not is_festival_admin(request.auth, assignment.shift.festival):
        return 403, _FORBIDDEN
    target, error = _shift_or_404_admin(request, payload.target_shift_id)
    if error == "not_found":
        return 404, _NOT_FOUND
    if error == "forbidden":
        return 403, _FORBIDDEN
    origin_id = assignment.shift_id
    try:
        move_assignment(
            request.auth, assignment, target, payload.swap_with_application_id
        )
    except ValidationError as e:
        return 422, {"detail": _validation_error_detail(e)}
    # Both shifts changed; returning the pair saves the client a refetch.
    festival = target.festival
    return 200, list(list_shifts(festival).filter(pk__in=[origin_id, target.pk]))


# ── Auto-assign ───────────────────────────────────────────────────────────────


@router.delete(
    "/{festival_id}/schedule/assignments",
    response={200: dict, 403: dict, 404: dict, 422: dict},
)
def clear_festival_assignments(
    request,
    festival_id: int,
    team_ids: list[int] | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
):
    festival, error = _get_or_404_admin(request, festival_id)
    if error == "not_found":
        return 404, _NOT_FOUND
    if error == "forbidden":
        return 403, _FORBIDDEN
    try:
        count = clear_assignments(request.auth, festival, team_ids, date_from, date_to)
    except ValidationError as e:
        return 422, {"detail": _validation_error_detail(e)}
    return 200, {"deleted": count}


@router.post(
    "/{festival_id}/schedule/auto-assign/preview",
    response={200: PlanOut, 403: dict, 404: dict, 422: dict},
)
def auto_assign_preview(request, festival_id: int, payload: AutoAssignPreviewIn):
    festival, error = _get_or_404_admin(request, festival_id)
    if error == "not_found":
        return 404, _NOT_FOUND
    if error == "forbidden":
        return 403, _FORBIDDEN
    try:
        plan = preview_auto_assign(
            request.auth,
            festival,
            team_ids=payload.team_ids,
            date_from=payload.date_from,
            date_to=payload.date_to,
        )
    except ValidationError as e:
        return 422, {"detail": _validation_error_detail(e)}
    return 200, plan


@router.post(
    "/{festival_id}/schedule/auto-assign/apply",
    response={200: PlanOut, 403: dict, 404: dict, 409: dict, 422: dict},
)
def auto_assign_apply(request, festival_id: int, payload: AutoAssignApplyIn):
    festival, error = _get_or_404_admin(request, festival_id)
    if error == "not_found":
        return 404, _NOT_FOUND
    if error == "forbidden":
        return 403, _FORBIDDEN
    try:
        plan = apply_auto_assign(
            request.auth,
            festival,
            payload.input_fingerprint,
            team_ids=payload.team_ids,
            date_from=payload.date_from,
            date_to=payload.date_to,
        )
    except ValidationError as e:
        detail = _validation_error_detail(e)
        if "input_fingerprint" in (e.message_dict or {}):
            return 409, {"detail": detail}
        return 422, {"detail": detail}
    return 200, plan


# ── Volunteer's own schedule ──────────────────────────────────────────────────

my_router = Router(tags=["my-schedule"], auth=BearerAuth())


@my_router.get("/shifts", response={200: list[MyShiftOut]})
def my_shifts(request):
    return 200, list(list_my_assignments(request.auth))


def _my_assignment_or_404(request, assignment_id: int):
    return (
        Assignment.objects.filter(pk=assignment_id)
        .select_related(
            "shift__team", "shift__festival__series", "application__applicant"
        )
        .first()
    )


@my_router.post(
    "/assignments/{assignment_id}/offer",
    response={200: MyShiftOut, 404: dict, 422: dict},
)
def offer_my_shift(request, assignment_id: int, payload: OfferSwapIn):
    assignment = _my_assignment_or_404(request, assignment_id)
    if assignment is None:
        return 404, _NOT_FOUND
    try:
        return 200, offer_swap(request.auth, assignment, payload.open_for_swap)
    except ValidationError as e:
        return 422, {"detail": _validation_error_detail(e)}


@my_router.get(
    "/festivals/{festival_id}/open-swaps", response={200: list[OpenSwapOut], 404: dict}
)
def open_swaps(request, festival_id: int):
    festival = Festival.objects.filter(pk=festival_id).first()
    if festival is None:
        return 404, _NOT_FOUND
    return 200, list_open_swaps(request.auth, festival)


@my_router.post(
    "/assignments/{assignment_id}/take",
    response={200: MyShiftOut, 404: dict, 422: dict},
)
def take_offered_shift(request, assignment_id: int):
    assignment = _my_assignment_or_404(request, assignment_id)
    if assignment is None:
        return 404, _NOT_FOUND
    try:
        return 200, take_swap(request.auth, assignment)
    except ValidationError as e:
        return 422, {"detail": _validation_error_detail(e)}


@my_router.get("/shifts.ics", response={200: None}, include_in_schema=False)
def my_shifts_ics(request):
    response = HttpResponse(
        build_ics(list_my_shifts(request.auth)), content_type="text/calendar"
    )
    response["Content-Disposition"] = 'attachment; filename="crewlybase.ics"'
    return response
