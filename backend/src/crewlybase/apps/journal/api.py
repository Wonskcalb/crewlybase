from django.core.exceptions import ValidationError
from django.utils.translation import gettext_lazy as _
from ninja import Router

from crewlybase.apps.accounts.auth import BearerAuth
from crewlybase.apps.festivals.models import Festival
from crewlybase.apps.festivals.services import is_festival_admin
from crewlybase.apps.journal.schemas import UndoResultOut, UndoStateOut
from crewlybase.apps.journal.services import redo, stack_state, undo

router = Router(tags=["journal"], auth=BearerAuth())


def _festival_or_404_admin(request, festival_id: int):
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


_FORBIDDEN = {"detail": _("You do not have permission to access this festival.")}
_NOT_FOUND = {"detail": _("Not Found")}


def _validation_error_detail(e: ValidationError) -> str:
    return next(iter(e.message_dict.values()))[0]


@router.get(
    "/{festival_id}/history", response={200: UndoStateOut, 403: dict, 404: dict}
)
def history(request, festival_id: int):
    festival, error = _festival_or_404_admin(request, festival_id)
    if error == "not_found":
        return 404, _NOT_FOUND
    if error == "forbidden":
        return 403, _FORBIDDEN
    return 200, stack_state(request.auth, festival)


@router.post(
    "/{festival_id}/undo",
    response={200: UndoResultOut, 403: dict, 404: dict, 422: dict},
)
def undo_last(request, festival_id: int):
    festival, error = _festival_or_404_admin(request, festival_id)
    if error == "not_found":
        return 404, _NOT_FOUND
    if error == "forbidden":
        return 403, _FORBIDDEN
    try:
        entry = undo(request.auth, festival)
    except ValidationError as e:
        return 422, {"detail": _validation_error_detail(e)}
    return 200, {"label": entry.label, **stack_state(request.auth, festival)}


@router.post(
    "/{festival_id}/redo",
    response={200: UndoResultOut, 403: dict, 404: dict, 422: dict},
)
def redo_last(request, festival_id: int):
    festival, error = _festival_or_404_admin(request, festival_id)
    if error == "not_found":
        return 404, _NOT_FOUND
    if error == "forbidden":
        return 403, _FORBIDDEN
    try:
        entry = redo(request.auth, festival)
    except ValidationError as e:
        return 422, {"detail": _validation_error_detail(e)}
    return 200, {"label": entry.label, **stack_state(request.auth, festival)}
