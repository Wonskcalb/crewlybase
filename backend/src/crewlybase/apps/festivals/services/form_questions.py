from django.contrib.auth.models import User
from django.core.exceptions import ValidationError
from django.db import transaction

from crewlybase.apps.festivals.models import Festival, FormQuestion
from crewlybase.apps.festivals.services.core import is_festival_admin


def _check_admin(user: User, festival: Festival) -> None:
    if not is_festival_admin(user, festival):
        raise ValidationError({"festival": "You are not an admin of this festival."})


def list_questions(festival: Festival):
    return FormQuestion.objects.filter(festival=festival)


def create_question(
    user: User,
    festival: Festival,
    text: str,
    question_type: str,
    choices: list[str],
    required: bool,
) -> FormQuestion:
    _check_admin(user, festival)
    next_order = FormQuestion.objects.filter(festival=festival).count()
    return FormQuestion.objects.create(
        festival=festival,
        text=text,
        type=question_type,
        choices=choices,
        required=required,
        order=next_order,
    )


def update_question(
    user: User,
    festival: Festival,
    question: FormQuestion,
    text: str,
    question_type: str,
    choices: list[str],
    required: bool,
) -> FormQuestion:
    _check_admin(user, festival)
    question.text = text
    question.type = question_type
    question.choices = choices
    question.required = required
    question.save(update_fields=["text", "type", "choices", "required"])
    return question


def delete_question(user: User, festival: Festival, question: FormQuestion) -> None:
    _check_admin(user, festival)
    question.delete()


def reorder_questions(
    user: User, festival: Festival, ordered_ids: list[int]
) -> list[FormQuestion]:
    _check_admin(user, festival)
    existing_ids = set(
        FormQuestion.objects.filter(festival=festival).values_list("pk", flat=True)
    )
    if set(ordered_ids) != existing_ids:
        raise ValidationError(
            {"ids": "Provided IDs do not match this festival's questions."}
        )
    with transaction.atomic():
        for i, qid in enumerate(ordered_ids):
            FormQuestion.objects.filter(pk=qid).update(order=i)
    return list(FormQuestion.objects.filter(festival=festival))


def copy_questions_from_previous_edition(
    user: User, festival: Festival, overwrite: bool = False
) -> list[FormQuestion]:
    _check_admin(user, festival)
    existing = FormQuestion.objects.filter(festival=festival)
    if existing.exists() and not overwrite:
        raise ValidationError(
            {
                "festival": "This festival already has questions. Pass overwrite=true to replace them."
            }
        )
    previous = (
        Festival.objects.filter(
            series=festival.series,
            start_date__lt=festival.start_date,
        )
        .exclude(pk=festival.pk)
        .order_by("-start_date")
        .first()
    )
    if previous is None:
        raise ValidationError({"festival": "No previous edition found in this series."})
    source_questions = list(
        FormQuestion.objects.filter(festival=previous).order_by("order")
    )
    if not source_questions:
        raise ValidationError(
            {"festival": "The previous edition has no questions to copy."}
        )
    with transaction.atomic():
        existing.delete()
        FormQuestion.objects.bulk_create(
            [
                FormQuestion(
                    festival=festival,
                    text=q.text,
                    type=q.type,
                    choices=q.choices,
                    required=q.required,
                    order=q.order,
                )
                for q in source_questions
            ]
        )
    return list(FormQuestion.objects.filter(festival=festival))
