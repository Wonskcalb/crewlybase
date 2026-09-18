from django.contrib.auth.models import User
from django.core.exceptions import ValidationError
from django.utils.translation import gettext_lazy as _

from crewlybase.apps.festivals.models import Festival, FormQuestion
from crewlybase.apps.festivals.services.core import is_festival_admin
from crewlybase.apps.journal.services import journal


def _check_admin(user: User, festival: Festival) -> None:
    if not is_festival_admin(user, festival):
        raise ValidationError({"festival": _("You are not an admin of this festival.")})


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
    with journal(user, f"Added question {text[:40]}", festival=festival):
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
    with journal(user, f"Edited question {question.text[:40]}", festival=festival):
        question.text = text
        question.type = question_type
        question.choices = choices
        question.required = required
        question.save(update_fields=["text", "type", "choices", "required"])
    return question


def delete_question(user: User, festival: Festival, question: FormQuestion) -> None:
    _check_admin(user, festival)
    with journal(user, f"Deleted question {question.text[:40]}", festival=festival):
        # Answers are listed per application, not per question, so they follow
        # the question down instead of lingering under a heading that is gone.
        for answer in question.answers.all():
            answer.delete()
        question.delete()


def reorder_questions(
    user: User, festival: Festival, ordered_ids: list[int]
) -> list[FormQuestion]:
    _check_admin(user, festival)
    questions = {q.pk: q for q in FormQuestion.objects.filter(festival=festival)}
    if set(ordered_ids) != set(questions):
        raise ValidationError(
            {"ids": _("Provided IDs do not match this festival's questions.")}
        )
    with journal(user, "Reordered questions", festival=festival):
        # save() per row rather than a queryset update(): update() emits no
        # signals, so the journal would record nothing.
        for i, qid in enumerate(ordered_ids):
            question = questions[qid]
            question.order = i
            question.save(update_fields=["order"])
    return list(FormQuestion.objects.filter(festival=festival))


def copy_questions_from_previous_edition(
    user: User, festival: Festival, overwrite: bool = False
) -> list[FormQuestion]:
    _check_admin(user, festival)
    existing = FormQuestion.objects.filter(festival=festival)
    if existing.exists() and not overwrite:
        # Distinct key so the API can answer 409 — the frontend treats that as
        # "prompt to replace", not a plain validation failure.
        raise ValidationError(
            {
                "conflict": _(
                    "This festival already has questions. Pass overwrite=true to replace them."
                )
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
        raise ValidationError(
            {"festival": _("No previous edition found in this series.")}
        )
    source_questions = list(
        FormQuestion.objects.filter(festival=previous).order_by("order")
    )
    if not source_questions:
        raise ValidationError(
            {"festival": _("The previous edition has no questions to copy.")}
        )
    label = f"Copied {len(source_questions)} questions from {previous.name}"
    with journal(user, label, festival=festival):
        for question in existing:
            for answer in question.answers.all():
                answer.delete()
            question.delete()
        # Saved one by one rather than bulk_create, which emits no signals.
        for q in source_questions:
            FormQuestion.objects.create(
                festival=festival,
                text=q.text,
                type=q.type,
                choices=q.choices,
                required=q.required,
                order=q.order,
            )
    return list(FormQuestion.objects.filter(festival=festival))
