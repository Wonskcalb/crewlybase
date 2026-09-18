from django.core.exceptions import ValidationError
from django.utils.translation import gettext_lazy as _
from ninja import Router

from crewlybase.apps.accounts.auth import BearerAuth
from crewlybase.apps.applications.models import Application
from crewlybase.apps.applications.schemas import (
    ApplicationAdminOut,
    ApplicationDetailOut,
    ApplicationReviewIn,
    SeriesVolunteerDetailOut,
    SeriesVolunteerOut,
)
from crewlybase.apps.applications.services import (
    get_application_detail,
    get_series_volunteer_detail,
    list_festival_applications,
    list_series_volunteers,
    review_application,
)
from crewlybase.apps.festivals.models import (
    Festival,
    FestivalSeries,
    FestivalStatus,
    FestivalTeam,
)
from crewlybase.apps.festivals.schemas import (
    AccessCodeOut,
    BanIn,
    BanOut,
    FestivalEditionIn,
    FestivalFormOut,
    FestivalIn,
    FestivalOut,
    FestivalPatchIn,
    FestivalStatusIn,
    FestivalTeamIn,
    FestivalTeamOut,
    FormQuestionIn,
    FormQuestionOut,
    JoinAdminIn,
    ReorderQuestionsIn,
    ReorderTeamsIn,
    SeriesOut,
    SeriesRuleIn,
    SeriesRuleOut,
    TeamMemberOut,
    TeamRequirementIn,
    TeamRequirementOut,
    TransferOwnershipIn,
)
from crewlybase.apps.festivals.services import (
    ban_user,
    copy_questions_from_previous_edition,
    create_festival,
    create_festival_edition,
    create_question,
    create_requirement,
    create_team,
    delete_festival,
    delete_question,
    delete_requirement,
    delete_team,
    get_festival_team,
    is_festival_admin,
    join_festival_as_admin,
    list_co_admin_festivals,
    list_festival_bans,
    list_festival_series,
    list_festivals,
    list_requirements,
    list_rules,
    list_teams,
    remove_co_admin,
    reorder_questions,
    reorder_teams,
    rotate_access_code,
    set_rule,
    transfer_ownership,
    transition_festival,
    unban_user,
    update_festival,
    update_question,
    update_team,
)

router = Router(tags=["festivals"], auth=BearerAuth())


def _get_or_404(request, festival_id: int):
    """Organizer-only gate."""
    festival = Festival.objects.filter(pk=festival_id).select_related("series").first()
    if festival is None:
        return None, "not_found"
    if festival.series.organizer_id != request.auth.pk:
        return None, "forbidden"
    return festival, None


def _get_or_404_admin(request, festival_id: int):
    """Organizer OR co-admin gate."""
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


def _validation_error_detail(e: ValidationError) -> str:
    return " ".join(msg for msgs in e.message_dict.values() for msg in msgs)


# ── Listing ───────────────────────────────────────────────────────────────────


@router.get("", response={200: list[FestivalOut]})
def list_all(request):
    return 200, list(list_festivals(request.auth))


@router.get("/co-admin", response={200: list[FestivalOut]})
def list_co_admin(request):
    return 200, list(list_co_admin_festivals(request.auth))


@router.get("/series", response={200: list[SeriesOut]})
def list_series(request):
    return 200, list(list_festival_series(request.auth))


@router.post(
    "/series/{series_id}/editions",
    response={201: FestivalOut, 404: dict, 422: dict},
)
def create_edition(request, series_id: int, payload: FestivalEditionIn):
    try:
        festival = create_festival_edition(
            organizer=request.auth,
            series_id=series_id,
            name=payload.name,
            description=payload.description,
            start_date=payload.start_date,
            end_date=payload.end_date,
            location=payload.location,
        )
        return 201, festival
    except ValidationError as e:
        return 422, {"detail": _validation_error_detail(e)}


def _series_or_404(request, series_id: int):
    series = FestivalSeries.objects.filter(pk=series_id).first()
    if series is None:
        return None, "not_found"
    if series.organizer_id != request.auth.pk:
        return None, "forbidden"
    return series, None


@router.get(
    "/series/{series_id}/rules",
    response={200: list[SeriesRuleOut], 403: dict, 404: dict},
)
def series_rules(request, series_id: int):
    series, error = _series_or_404(request, series_id)
    if error == "not_found":
        return 404, {"detail": _("Not Found")}
    if error == "forbidden":
        return 403, {"detail": _("You do not own this festival series.")}
    return 200, list_rules(request.auth, series)


@router.put(
    "/series/{series_id}/rules/{key}",
    response={200: SeriesRuleOut, 403: dict, 404: dict, 422: dict},
)
def update_series_rule(request, series_id: int, key: str, payload: SeriesRuleIn):
    series, error = _series_or_404(request, series_id)
    if error == "not_found":
        return 404, {"detail": _("Not Found")}
    if error == "forbidden":
        return 403, {"detail": _("You do not own this festival series.")}
    try:
        return 200, set_rule(request.auth, series, key, payload.enabled, payload.value)
    except ValidationError as e:
        return 422, {"detail": _validation_error_detail(e)}


@router.get(
    "/{festival_id}/volunteers",
    response={200: list[SeriesVolunteerOut], 403: dict, 404: dict},
)
def series_volunteers(request, festival_id: int):
    festival, error = _get_or_404_admin(request, festival_id)
    if error == "not_found":
        return 404, {"detail": _("Not Found")}
    if error == "forbidden":
        return 403, {"detail": _("You do not have permission to access this festival.")}
    return 200, list_series_volunteers(request.auth, festival)


@router.get(
    "/{festival_id}/volunteers/{user_id}",
    response={200: SeriesVolunteerDetailOut, 403: dict, 404: dict},
)
def series_volunteer_detail(request, festival_id: int, user_id: int):
    festival, error = _get_or_404_admin(request, festival_id)
    if error == "not_found":
        return 404, {"detail": _("Not Found")}
    if error == "forbidden":
        return 403, {"detail": _("You do not have permission to access this festival.")}
    try:
        return 200, get_series_volunteer_detail(request.auth, festival, user_id)
    except ValidationError as e:
        return 404, {"detail": _validation_error_detail(e)}


# ── Creation ──────────────────────────────────────────────────────────────────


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


# ── Join as co-admin ──────────────────────────────────────────────────────────


@router.post("/join-admin", response={200: FestivalOut, 422: dict})
def join_admin(request, payload: JoinAdminIn):
    try:
        festival = join_festival_as_admin(request.auth, payload.code.strip().upper())
        return 200, festival
    except ValidationError as e:
        return 422, {"detail": _validation_error_detail(e)}


# ── Single festival ───────────────────────────────────────────────────────────


@router.get("/{festival_id}", response={200: FestivalOut, 403: dict, 404: dict})
def retrieve(request, festival_id: int):
    festival, error = _get_or_404_admin(request, festival_id)
    if error == "not_found":
        return 404, {"detail": _("Not Found")}
    if error == "forbidden":
        return 403, {"detail": _("You do not have permission to access this festival.")}
    return 200, festival


@router.patch(
    "/{festival_id}/status",
    response={200: FestivalOut, 403: dict, 404: dict, 422: dict},
)
def update_status(request, festival_id: int, payload: FestivalStatusIn):
    festival, error = _get_or_404(request, festival_id)
    if error == "not_found":
        return 404, {"detail": _("Not Found")}
    if error == "forbidden":
        return 403, {"detail": _("You do not have permission to access this festival.")}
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
        return 404, {"detail": _("Not Found")}
    if error == "forbidden":
        return 403, {"detail": _("You do not have permission to access this festival.")}
    try:
        updated = update_festival(
            user=request.auth,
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
        return 404, {"detail": _("Not Found")}
    if error == "forbidden":
        return 403, {"detail": _("You do not have permission to access this festival.")}
    data = payload.model_dump(exclude_unset=True)
    try:
        updated = update_festival(
            user=request.auth,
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
        return 404, {"detail": _("Not Found")}
    if error == "forbidden":
        return 403, {"detail": _("You do not have permission to access this festival.")}
    delete_festival(festival)
    return 204, None


# ── Access code ───────────────────────────────────────────────────────────────


@router.get(
    "/{festival_id}/access-code", response={200: AccessCodeOut, 403: dict, 404: dict}
)
def access_code(request, festival_id: int):
    festival, error = _get_or_404(request, festival_id)
    if error == "not_found":
        return 404, {"detail": _("Not Found")}
    if error == "forbidden":
        return 403, {"detail": _("Only the organizer can view the access code.")}
    return 200, {"access_code": festival.access_code or ""}


@router.post(
    "/{festival_id}/rotate-code", response={200: AccessCodeOut, 403: dict, 404: dict}
)
def rotate_code(request, festival_id: int):
    festival, error = _get_or_404(request, festival_id)
    if error == "not_found":
        return 404, {"detail": _("Not Found")}
    if error == "forbidden":
        return 403, {"detail": _("Only the organizer can rotate the access code.")}
    festival = rotate_access_code(festival)
    return 200, {"access_code": festival.access_code or ""}


# ── Team ──────────────────────────────────────────────────────────────────────


@router.get(
    "/{festival_id}/team", response={200: list[TeamMemberOut], 403: dict, 404: dict}
)
def festival_team(request, festival_id: int):
    festival, error = _get_or_404_admin(request, festival_id)
    if error == "not_found":
        return 404, {"detail": _("Not Found")}
    if error == "forbidden":
        return 403, {"detail": _("You do not have permission to access this festival.")}
    return 200, get_festival_team(festival)


@router.delete(
    "/{festival_id}/team/{user_id}",
    response={204: None, 403: dict, 404: dict, 422: dict},
)
def kick_co_admin(request, festival_id: int, user_id: int):
    festival, error = _get_or_404(request, festival_id)
    if error == "not_found":
        return 404, {"detail": _("Not Found")}
    if error == "forbidden":
        return 403, {"detail": _("Only the organizer can remove co-admins.")}
    try:
        remove_co_admin(request.auth, festival, user_id)
        return 204, None
    except ValidationError as e:
        return 422, {"detail": _validation_error_detail(e)}


@router.post(
    "/{festival_id}/transfer-ownership",
    response={200: FestivalOut, 403: dict, 404: dict, 422: dict},
)
def transfer_ownership_view(request, festival_id: int, payload: TransferOwnershipIn):
    festival, error = _get_or_404(request, festival_id)
    if error == "not_found":
        return 404, {"detail": _("Not Found")}
    if error == "forbidden":
        return 403, {"detail": _("Only the organizer can transfer ownership.")}
    try:
        return 200, transfer_ownership(request.auth, festival, payload.user_id)
    except ValidationError as e:
        return 422, {"detail": _validation_error_detail(e)}


# ── Bans ──────────────────────────────────────────────────────────────────────


@router.get("/{festival_id}/bans", response={200: list[BanOut], 403: dict, 404: dict})
def festival_bans(request, festival_id: int):
    festival, error = _get_or_404_admin(request, festival_id)
    if error == "not_found":
        return 404, {"detail": _("Not Found")}
    if error == "forbidden":
        return 403, {"detail": _("You do not have permission to access this festival.")}
    return 200, list(list_festival_bans(festival))


@router.post(
    "/{festival_id}/bans", response={201: BanOut, 403: dict, 404: dict, 422: dict}
)
def create_ban(request, festival_id: int, payload: BanIn):
    festival, error = _get_or_404_admin(request, festival_id)
    if error == "not_found":
        return 404, {"detail": _("Not Found")}
    if error == "forbidden":
        return 403, {"detail": _("You do not have permission to access this festival.")}
    try:
        return 201, ban_user(request.auth, festival, payload.user_id, payload.reason)
    except ValidationError as e:
        return 422, {"detail": _validation_error_detail(e)}


@router.delete(
    "/{festival_id}/bans/{user_id}",
    response={204: None, 403: dict, 404: dict, 422: dict},
)
def remove_ban(request, festival_id: int, user_id: int):
    festival, error = _get_or_404_admin(request, festival_id)
    if error == "not_found":
        return 404, {"detail": _("Not Found")}
    if error == "forbidden":
        return 403, {"detail": _("You do not have permission to access this festival.")}
    try:
        unban_user(request.auth, festival, user_id)
        return 204, None
    except ValidationError as e:
        return 422, {"detail": _validation_error_detail(e)}


# ── Festival Teams ────────────────────────────────────────────────────────────


@router.get(
    "/{festival_id}/teams", response={200: list[FestivalTeamOut], 403: dict, 404: dict}
)
def list_festival_teams(request, festival_id: int):
    festival, error = _get_or_404_admin(request, festival_id)
    if error == "not_found":
        return 404, {"detail": _("Not Found")}
    if error == "forbidden":
        return 403, {"detail": _("You do not have permission to access this festival.")}
    return 200, list(list_teams(festival))


@router.post(
    "/{festival_id}/teams",
    response={201: FestivalTeamOut, 403: dict, 404: dict, 422: dict},
)
def create_festival_team(request, festival_id: int, payload: FestivalTeamIn):
    festival, error = _get_or_404_admin(request, festival_id)
    if error == "not_found":
        return 404, {"detail": _("Not Found")}
    if error == "forbidden":
        return 403, {"detail": _("You do not have permission to access this festival.")}
    try:
        return 201, create_team(request.auth, festival, payload.name, payload.capacity)
    except ValidationError as e:
        return 422, {"detail": _validation_error_detail(e)}


@router.put(
    "/{festival_id}/teams/{team_id}",
    response={200: FestivalTeamOut, 403: dict, 404: dict, 422: dict},
)
def update_festival_team(
    request, festival_id: int, team_id: int, payload: FestivalTeamIn
):
    festival, error = _get_or_404_admin(request, festival_id)
    if error == "not_found":
        return 404, {"detail": _("Not Found")}
    if error == "forbidden":
        return 403, {"detail": _("You do not have permission to access this festival.")}
    team = FestivalTeam.objects.filter(pk=team_id, festival=festival).first()
    if team is None:
        return 404, {"detail": _("Team not found.")}
    try:
        return 200, update_team(
            request.auth,
            festival,
            team,
            payload.name,
            payload.capacity,
            payload.swap_locked,
        )
    except ValidationError as e:
        return 422, {"detail": _validation_error_detail(e)}


@router.delete(
    "/{festival_id}/teams/{team_id}", response={204: None, 403: dict, 404: dict}
)
def delete_festival_team(request, festival_id: int, team_id: int):
    festival, error = _get_or_404_admin(request, festival_id)
    if error == "not_found":
        return 404, {"detail": _("Not Found")}
    if error == "forbidden":
        return 403, {"detail": _("You do not have permission to access this festival.")}
    team = FestivalTeam.objects.filter(pk=team_id, festival=festival).first()
    if team is None:
        return 404, {"detail": _("Team not found.")}
    delete_team(request.auth, festival, team)
    return 204, None


@router.patch(
    "/{festival_id}/teams/order",
    response={200: list[FestivalTeamOut], 403: dict, 404: dict, 422: dict},
)
def reorder_festival_teams(request, festival_id: int, payload: ReorderTeamsIn):
    festival, error = _get_or_404_admin(request, festival_id)
    if error == "not_found":
        return 404, {"detail": _("Not Found")}
    if error == "forbidden":
        return 403, {"detail": _("You do not have permission to access this festival.")}
    try:
        return 200, reorder_teams(request.auth, festival, payload.ids)
    except ValidationError as e:
        return 422, {"detail": _validation_error_detail(e)}


# ── Team requirements ─────────────────────────────────────────────────────────


@router.get(
    "/{festival_id}/teams/{team_id}/requirements",
    response={200: list[TeamRequirementOut], 403: dict, 404: dict},
)
def team_requirements(request, festival_id: int, team_id: int):
    festival, error = _get_or_404_admin(request, festival_id)
    if error == "not_found":
        return 404, {"detail": _("Not Found")}
    if error == "forbidden":
        return 403, {"detail": _("You do not have permission to access this festival.")}
    team = FestivalTeam.objects.filter(pk=team_id, festival=festival).first()
    if team is None:
        return 404, {"detail": _("Team not found.")}
    return 200, list_requirements(team)


@router.post(
    "/{festival_id}/teams/{team_id}/requirements",
    response={201: TeamRequirementOut, 403: dict, 404: dict, 422: dict},
)
def create_team_requirement(
    request, festival_id: int, team_id: int, payload: TeamRequirementIn
):
    festival, error = _get_or_404_admin(request, festival_id)
    if error == "not_found":
        return 404, {"detail": _("Not Found")}
    if error == "forbidden":
        return 403, {"detail": _("You do not have permission to access this festival.")}
    team = FestivalTeam.objects.filter(pk=team_id, festival=festival).first()
    if team is None:
        return 404, {"detail": _("Team not found.")}
    question = festival.questions.filter(pk=payload.question_id).first()
    if question is None:
        return 404, {"detail": _("Question not found in this festival.")}
    try:
        return 201, create_requirement(team, question, payload.accepted)
    except ValidationError as e:
        return 422, {"detail": _validation_error_detail(e)}


@router.delete(
    "/{festival_id}/teams/{team_id}/requirements/{requirement_id}",
    response={204: None, 403: dict, 404: dict},
)
def delete_team_requirement(
    request, festival_id: int, team_id: int, requirement_id: int
):
    festival, error = _get_or_404_admin(request, festival_id)
    if error == "not_found":
        return 404, {"detail": _("Not Found")}
    if error == "forbidden":
        return 403, {"detail": _("You do not have permission to access this festival.")}
    team = FestivalTeam.objects.filter(pk=team_id, festival=festival).first()
    if team is None:
        return 404, {"detail": _("Team not found.")}
    from crewlybase.apps.festivals.models import TeamRequirement

    req = TeamRequirement.objects.filter(pk=requirement_id, team=team).first()
    if req is None:
        return 404, {"detail": _("Requirement not found.")}
    delete_requirement(req)
    return 204, None


# ── Application form ──────────────────────────────────────────────────────────


def _previous_edition_with_questions(festival: Festival):
    return (
        Festival.objects.filter(
            series=festival.series,
            start_date__lt=festival.start_date,
        )
        .exclude(pk=festival.pk)
        .filter(questions__isnull=False)
        .order_by("-start_date")
        .distinct()
        .first()
    )


def _form_response(festival: Festival) -> dict:
    teams = list(FestivalTeam.objects.filter(festival=festival).order_by("order"))
    questions = list(festival.questions.all())
    prev = _previous_edition_with_questions(festival)
    return {
        "id": festival.id,
        "name": festival.name,
        "teams": teams,
        "questions": questions,
        "previous_edition_name": prev.name if prev else None,
    }


@router.get(
    "/{festival_id}/form", response={200: FestivalFormOut, 404: dict, 422: dict}
)
def festival_form(request, festival_id: int):
    festival = (
        Festival.objects.filter(pk=festival_id)
        .select_related("series")
        .prefetch_related("questions")
        .first()
    )
    if festival is None:
        return 404, {"detail": _("Not Found")}
    if festival.status != FestivalStatus.OPEN:
        return 422, {"detail": _("This festival is not open for applications.")}
    return 200, _form_response(festival)


@router.get(
    "/{festival_id}/form/manage",
    response={200: FestivalFormOut, 403: dict, 404: dict},
)
def festival_form_manage(request, festival_id: int):
    """Organizer/co-admin view: returns form data for any festival status."""
    festival, error = _get_or_404_admin(request, festival_id)
    if error == "not_found":
        return 404, {"detail": _("Not Found")}
    if error == "forbidden":
        return 403, {"detail": _("Forbidden")}
    festival = (
        Festival.objects.filter(pk=festival_id)
        .select_related("series")
        .prefetch_related("questions")
        .first()
    )
    return 200, _form_response(festival)


@router.post(
    "/{festival_id}/form/questions",
    response={201: FormQuestionOut, 403: dict, 404: dict, 422: dict},
)
def create_form_question(request, festival_id: int, payload: FormQuestionIn):
    festival, error = _get_or_404_admin(request, festival_id)
    if error == "not_found":
        return 404, {"detail": _("Not Found")}
    if error == "forbidden":
        return 403, {"detail": _("Forbidden")}
    try:
        question = create_question(
            request.auth,
            festival,
            payload.text,
            payload.type,
            payload.choices,
            payload.required,
        )
        return 201, question
    except ValidationError as e:
        return 422, {"detail": _validation_error_detail(e)}


@router.patch(
    "/{festival_id}/form/questions/{question_id}",
    response={200: FormQuestionOut, 403: dict, 404: dict, 422: dict},
)
def update_form_question(
    request, festival_id: int, question_id: int, payload: FormQuestionIn
):
    festival, error = _get_or_404_admin(request, festival_id)
    if error == "not_found":
        return 404, {"detail": _("Not Found")}
    if error == "forbidden":
        return 403, {"detail": _("Forbidden")}
    from crewlybase.apps.festivals.models import FormQuestion

    question = FormQuestion.objects.filter(pk=question_id, festival=festival).first()
    if question is None:
        return 404, {"detail": _("Question not found")}
    try:
        question = update_question(
            request.auth,
            festival,
            question,
            payload.text,
            payload.type,
            payload.choices,
            payload.required,
        )
        return 200, question
    except ValidationError as e:
        return 422, {"detail": _validation_error_detail(e)}


@router.delete(
    "/{festival_id}/form/questions/{question_id}",
    response={204: None, 403: dict, 404: dict},
)
def delete_form_question(request, festival_id: int, question_id: int):
    festival, error = _get_or_404_admin(request, festival_id)
    if error == "not_found":
        return 404, {"detail": _("Not Found")}
    if error == "forbidden":
        return 403, {"detail": _("Forbidden")}
    from crewlybase.apps.festivals.models import FormQuestion

    question = FormQuestion.objects.filter(pk=question_id, festival=festival).first()
    if question is None:
        return 404, {"detail": _("Question not found")}
    delete_question(request.auth, festival, question)
    return 204, None


@router.post(
    "/{festival_id}/form/questions/reorder",
    response={200: list[FormQuestionOut], 403: dict, 404: dict, 422: dict},
)
def reorder_form_questions(request, festival_id: int, payload: ReorderQuestionsIn):
    festival, error = _get_or_404_admin(request, festival_id)
    if error == "not_found":
        return 404, {"detail": _("Not Found")}
    if error == "forbidden":
        return 403, {"detail": _("Forbidden")}
    try:
        return 200, reorder_questions(request.auth, festival, payload.ids)
    except ValidationError as e:
        return 422, {"detail": _validation_error_detail(e)}


@router.post(
    "/{festival_id}/form/copy-from-previous",
    response={200: list[FormQuestionOut], 403: dict, 404: dict, 409: dict, 422: dict},
)
def copy_form_from_previous(request, festival_id: int, overwrite: bool = False):
    festival, error = _get_or_404_admin(request, festival_id)
    if error == "not_found":
        return 404, {"detail": _("Not Found")}
    if error == "forbidden":
        return 403, {"detail": _("Forbidden")}
    try:
        return 200, copy_questions_from_previous_edition(
            request.auth, festival, overwrite
        )
    except ValidationError as e:
        # "conflict" = questions already exist; the frontend re-asks with overwrite.
        if "conflict" in e.message_dict:
            return 409, {"detail": _validation_error_detail(e)}
        return 422, {"detail": _validation_error_detail(e)}


# ── Applications ──────────────────────────────────────────────────────────────


@router.get(
    "/{festival_id}/applications",
    response={200: list[ApplicationAdminOut], 403: dict, 404: dict},
)
def festival_applications(request, festival_id: int):
    festival, error = _get_or_404_admin(request, festival_id)
    if error == "not_found":
        return 404, {"detail": _("Not Found")}
    if error == "forbidden":
        return 403, {"detail": _("You do not have permission to access this festival.")}
    try:
        apps = list_festival_applications(request.auth, festival)
        return 200, list(apps)
    except ValidationError as e:
        return 403, {"detail": _validation_error_detail(e)}


@router.get(
    "/{festival_id}/applications/{app_id}/detail",
    response={200: ApplicationDetailOut, 403: dict, 404: dict},
)
def application_detail(request, festival_id: int, app_id: int):
    festival, error = _get_or_404_admin(request, festival_id)
    if error == "not_found":
        return 404, {"detail": _("Not Found")}
    if error == "forbidden":
        return 403, {"detail": _("You do not have permission to access this festival.")}
    application = (
        Application.objects.filter(pk=app_id, festival=festival)
        .select_related("applicant__account", "festival__series")
        .prefetch_related("team_choices__team")
        .first()
    )
    if application is None:
        return 404, {"detail": _("Application not found.")}
    try:
        return 200, get_application_detail(request.auth, festival, application)
    except ValidationError as e:
        return 403, {"detail": _validation_error_detail(e)}


@router.patch(
    "/{festival_id}/applications/{app_id}",
    response={200: ApplicationAdminOut, 403: dict, 404: dict, 422: dict},
)
def review_app(request, festival_id: int, app_id: int, payload: ApplicationReviewIn):
    festival, error = _get_or_404(request, festival_id)
    if error == "not_found":
        return 404, {"detail": _("Not Found")}
    if error == "forbidden":
        return 403, {"detail": _("Only the organizer can review applications.")}
    application = (
        Application.objects.filter(pk=app_id, festival=festival)
        .select_related("applicant__account", "festival__series")
        .prefetch_related("team_choices__team")
        .first()
    )
    if application is None:
        return 404, {"detail": _("Application not found.")}
    try:
        return 200, review_application(request.auth, application, payload.status)
    except ValidationError as e:
        return 422, {"detail": _validation_error_detail(e)}
