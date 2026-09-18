"""TeamRequirement CRUD and the single qualification-matching function."""

from django.core.exceptions import ValidationError
from django.utils.translation import gettext_lazy as _

from crewlybase.apps.festivals.models import (
    FestivalTeam,
    FormQuestion,
    QuestionType,
    TeamRequirement,
)
from crewlybase.apps.journal.services import journal

_GATED_TYPES = {QuestionType.YES_NO, QuestionType.SELECT, QuestionType.MULTI_SELECT}


def qualifies(answer: str, accepted: list[str]) -> bool:
    """Does this form answer satisfy a TeamRequirement?

    Works for all three gated question types:
    - yes_no / select: answer is a single value string
    - multi_select: answer is a ", "-joined string of chosen values

    Matching: at least one token in the answer must appear in accepted.
    """
    if not answer or not accepted:
        return False
    return bool(set(answer.split(", ")) & set(accepted))


def _check_question_type(question: FormQuestion) -> None:
    if question.type not in _GATED_TYPES:
        raise ValidationError(
            {
                "question": (
                    f"Questions of type '{question.type}' cannot back a requirement. "
                    f"Only yes_no, select and multi_select are supported."
                )
            }
        )


def list_requirements(team: FestivalTeam) -> list[TeamRequirement]:
    return list(TeamRequirement.objects.filter(team=team).select_related("question"))


def create_requirement(
    team: FestivalTeam, question: FormQuestion, accepted: list[str]
) -> TeamRequirement:
    if question.festival_id != team.festival_id:
        raise ValidationError(
            {"question": _("Question does not belong to this festival.")}
        )
    _check_question_type(question)
    if not accepted:
        raise ValidationError(
            {"accepted": _("At least one accepted answer is required.")}
        )

    existing = TeamRequirement.all_objects.filter(team=team, question=question).first()
    with journal(
        team.festival.series.organizer,
        f"Added requirement on {team.name}: {question.text[:40]}",
        festival=team.festival,
    ):
        if existing is not None:
            existing.deleted_at = None
            existing.accepted = accepted
            existing.save(update_fields=["deleted_at", "accepted"])
            return existing
        return TeamRequirement.objects.create(
            team=team, question=question, accepted=accepted
        )


def delete_requirement(requirement: TeamRequirement) -> None:
    with journal(
        requirement.team.festival.series.organizer,
        f"Removed requirement on {requirement.team.name}: {requirement.question.text[:40]}",
        festival=requirement.team.festival,
    ):
        requirement.delete()
