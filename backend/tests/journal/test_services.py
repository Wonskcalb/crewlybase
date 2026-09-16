import datetime

import pytest
from django.core.exceptions import ValidationError
from django.utils import timezone as dj_tz

from crewlybase.apps.applications.models import (
    ApplicationStatus,
    ApplicationTeamChoice,
    FormAnswer,
)
from crewlybase.apps.applications.services import review_application
from crewlybase.apps.festivals.models import FestivalBan, FestivalStatus
from crewlybase.apps.festivals.services import (
    ban_user,
    banned_user_ids_for_festival,
    create_festival,
    create_question,
    create_team,
    delete_question,
    delete_team,
    list_questions,
    list_teams,
    rule_value,
    set_rule,
    update_festival,
)
from crewlybase.apps.journal.models import JournalEntry
from crewlybase.apps.journal.services import (
    classified_models,
    redo,
    stack_state,
    undo,
)
from crewlybase.apps.scheduling.models import Assignment, Shift
from crewlybase.apps.scheduling.services import (
    assign_volunteer,
    create_shift,
    delete_shift,
    list_shifts,
    unassign_volunteer,
    update_shift,
)
from tests.factories import UserFactory


def _festival(user):
    return create_festival(
        user=user,
        name="SunFest 2026",
        description="Annual outdoor music festival.",
        start_date=datetime.date(2026, 8, 1),
        end_date=datetime.date(2026, 8, 3),
        location="Lyon",
    )


def _dt(day: int, hour: int) -> datetime.datetime:
    return datetime.datetime(2026, 8, day, hour, 0, tzinfo=dj_tz.get_current_timezone())


def _accepted(festival):
    return festival.applications.create(
        applicant=UserFactory(), status=ApplicationStatus.ACCEPTED
    )


# ── Undoing each kind of change ───────────────────────────────────────────────


@pytest.mark.django_db
def test_undo_a_creation_hides_the_shift_but_keeps_its_row():
    """
    Given an admin who just created a shift
    When they undo
    Then the shift is gone from the schedule, and its row survives with its pk
    """
    user = UserFactory()
    festival = _festival(user)
    shift = create_shift(user, festival, start=_dt(1, 9), end=_dt(1, 13))[0]

    undo(user, festival)

    assert list_shifts(festival).count() == 0
    assert Shift.all_objects.get(pk=shift.pk).deleted_at is not None


@pytest.mark.django_db
def test_redo_brings_the_creation_back_with_the_same_pk():
    """
    Given a creation that was undone
    When the admin redoes it
    Then the same shift row is live again — not a copy under a new id
    """
    user = UserFactory()
    festival = _festival(user)
    shift = create_shift(user, festival, start=_dt(1, 9), end=_dt(1, 13))[0]
    undo(user, festival)

    redo(user, festival)

    assert [s.pk for s in list_shifts(festival)] == [shift.pk]


@pytest.mark.django_db
def test_undo_an_edit_restores_the_previous_values():
    """
    Given a shift whose capacity and title were edited
    When the admin undoes
    Then both fields go back to what they were
    """
    user = UserFactory()
    festival = _festival(user)
    shift = create_shift(
        user, festival, start=_dt(1, 9), end=_dt(1, 13), capacity=2, title="Bar"
    )[0]
    update_shift(
        user, shift, start=_dt(1, 9), end=_dt(1, 13), capacity=8, title="Main bar"
    )

    undo(user, festival)

    shift.refresh_from_db()
    assert shift.capacity == 2
    assert shift.title == "Bar"


@pytest.mark.django_db
def test_undo_a_delete_brings_the_shift_back_staffed():
    """
    Given a shift with two volunteers on it, deleted by an admin
    When they undo
    Then the shift comes back and both assignments come back with it
    """
    user = UserFactory()
    festival = _festival(user)
    shift = create_shift(user, festival, start=_dt(1, 9), end=_dt(1, 13), capacity=4)[0]
    first, second = _accepted(festival), _accepted(festival)
    assign_volunteer(user, shift, first.pk)
    assign_volunteer(user, shift, second.pk)

    delete_shift(user, shift)
    assert list_shifts(festival).count() == 0

    undo(user, festival)

    restored = list_shifts(festival).get(pk=shift.pk)
    assert {a.application_id for a in restored.assignments.all()} == {
        first.pk,
        second.pk,
    }


@pytest.mark.django_db
def test_undo_an_assignment_frees_the_slot():
    """
    Given a volunteer just assigned to a shift
    When the admin undoes
    Then the shift is empty again
    """
    user = UserFactory()
    festival = _festival(user)
    shift = create_shift(user, festival, start=_dt(1, 9), end=_dt(1, 13))[0]
    application = _accepted(festival)
    assign_volunteer(user, shift, application.pk)

    undo(user, festival)

    assert shift.assignments.count() == 0


@pytest.mark.django_db
def test_undo_an_unassignment_puts_the_volunteer_back():
    """
    Given a volunteer who was removed from a shift
    When the admin undoes
    Then they are on it again
    """
    user = UserFactory()
    festival = _festival(user)
    shift = create_shift(user, festival, start=_dt(1, 9), end=_dt(1, 13))[0]
    application = _accepted(festival)
    assign_volunteer(user, shift, application.pk)
    unassign_volunteer(user, shift, application.pk)

    undo(user, festival)

    assert [a.application_id for a in shift.assignments.all()] == [application.pk]


@pytest.mark.django_db
def test_reassigning_after_removal_revives_the_same_row():
    """
    Given a volunteer removed from a shift and then assigned back
    When we look at the assignment rows
    Then there is still exactly one, reusing its original pk
    """
    user = UserFactory()
    festival = _festival(user)
    shift = create_shift(user, festival, start=_dt(1, 9), end=_dt(1, 13))[0]
    application = _accepted(festival)
    first = assign_volunteer(user, shift, application.pk)
    unassign_volunteer(user, shift, application.pk)

    again = assign_volunteer(user, shift, application.pk)

    assert again.pk == first.pk
    assert Assignment.all_objects.filter(shift=shift).count() == 1


# ── Stack behaviour ───────────────────────────────────────────────────────────


@pytest.mark.django_db
def test_undo_walks_back_through_several_actions_in_order():
    """
    Given three shifts created one after another
    When the admin undoes twice
    Then only the first shift is left
    """
    user = UserFactory()
    festival = _festival(user)
    first = create_shift(user, festival, start=_dt(1, 9), end=_dt(1, 11))[0]
    create_shift(user, festival, start=_dt(1, 12), end=_dt(1, 14))
    create_shift(user, festival, start=_dt(1, 15), end=_dt(1, 17))

    undo(user, festival)
    undo(user, festival)

    assert [s.pk for s in list_shifts(festival)] == [first.pk]


@pytest.mark.django_db
def test_a_new_action_drops_the_redo_branch():
    """
    Given an action that was undone
    When the admin does something else instead of redoing
    Then the redo branch is gone — redo has nothing to replay
    """
    user = UserFactory()
    festival = _festival(user)
    create_shift(user, festival, start=_dt(1, 9), end=_dt(1, 11))
    undo(user, festival)

    create_shift(user, festival, start=_dt(2, 9), end=_dt(2, 11))

    assert stack_state(user, festival)["can_redo"] is False
    with pytest.raises(ValidationError):
        redo(user, festival)


@pytest.mark.django_db
def test_stack_state_names_the_next_action_each_way():
    """
    Given one action performed then undone
    When we read the stack state
    Then undo is unavailable and redo is offered under that action's label
    """
    user = UserFactory()
    festival = _festival(user)
    create_shift(user, festival, start=_dt(1, 9), end=_dt(1, 11))

    before = stack_state(user, festival)
    assert before["can_undo"] is True
    assert before["undo_label"] == "Created 1 shift"
    assert before["can_redo"] is False

    undo(user, festival)

    after = stack_state(user, festival)
    assert after["can_undo"] is False
    assert after["can_redo"] is True
    assert after["redo_label"] == "Created 1 shift"


@pytest.mark.django_db
def test_undo_on_an_empty_stack_is_refused():
    """
    Given a festival where nothing has happened
    When an admin undoes
    Then they are told there is nothing to undo
    """
    user = UserFactory()
    festival = _festival(user)

    with pytest.raises(ValidationError):
        undo(user, festival)


@pytest.mark.django_db
def test_a_non_admin_cannot_undo():
    """
    Given a stranger to the festival
    When they try to undo an admin's action
    Then it is refused and the action stands
    """
    user = UserFactory()
    stranger = UserFactory()
    festival = _festival(user)
    create_shift(user, festival, start=_dt(1, 9), end=_dt(1, 11))

    with pytest.raises(ValidationError):
        undo(stranger, festival)

    assert list_shifts(festival).count() == 1


@pytest.mark.django_db
def test_one_repeat_creation_is_a_single_undo_step():
    """
    Given a shift repeated over three days in one go
    When the admin undoes once
    Then all three disappear together — one user action, one undo
    """
    user = UserFactory()
    festival = _festival(user)
    create_shift(
        user,
        festival,
        start=_dt(1, 9),
        end=_dt(1, 11),
        extra_days=[datetime.date(2026, 8, 2), datetime.date(2026, 8, 3)],
    )
    assert list_shifts(festival).count() == 3

    undo(user, festival)

    assert list_shifts(festival).count() == 0
    assert JournalEntry.objects.filter(festival=festival).count() == 1


@pytest.mark.django_db
def test_a_failed_action_leaves_no_entry():
    """
    Given an assignment that is refused because the shift is full
    When we look at the stack
    Then only the successful actions are recorded
    """
    user = UserFactory()
    festival = _festival(user)
    shift = create_shift(user, festival, start=_dt(1, 9), end=_dt(1, 13), capacity=1)[0]
    assign_volunteer(user, shift, _accepted(festival).pk)

    with pytest.raises(ValidationError):
        assign_volunteer(user, shift, _accepted(festival).pk)

    labels = list(
        JournalEntry.objects.filter(festival=festival).values_list("label", flat=True)
    )
    assert len(labels) == 2  # the creation and the one assignment that worked


# ── Drift guard ───────────────────────────────────────────────────────────────


def test_every_project_model_is_classified():
    """
    Given the journal's TRACKED / NOT_YET_TRACKED / EXEMPT lists
    When a model exists anywhere under crewlybase.apps
    Then it appears in one of them, so nothing drifts out of the stack unnoticed
    """
    project, classified = classified_models()

    assert project - classified == set(), (
        "New model(s) not classified in journal.services — add them to TRACKED "
        "(and SoftDeleteModel) or to EXEMPT with a reason."
    )


# ── The rest of the back-office ───────────────────────────────────────────────


@pytest.mark.django_db
def test_undo_a_team_deletion_restores_its_shifts_and_choices():
    """
    Given a team with a shift and a volunteer's team choice pointing at it
    When an admin deletes the team and then undoes
    Then the team, its shift and the choice are all back
    """
    user = UserFactory()
    festival = _festival(user)
    team = create_team(user, festival, "Bar")
    shift = create_shift(
        user, festival, start=_dt(1, 9), end=_dt(1, 13), team_id=team.pk
    )[0]
    application = _accepted(festival)
    choice = ApplicationTeamChoice.objects.create(
        application=application, team=team, order=0
    )

    delete_team(user, festival, team)
    assert list_teams(festival).count() == 0
    assert list_shifts(festival).count() == 0
    assert ApplicationTeamChoice.objects.filter(pk=choice.pk).exists() is False

    undo(user, festival)

    assert [t.pk for t in list_teams(festival)] == [team.pk]
    assert [s.pk for s in list_shifts(festival)] == [shift.pk]
    assert ApplicationTeamChoice.objects.filter(pk=choice.pk).exists()


@pytest.mark.django_db
def test_undo_a_question_deletion_restores_its_answers():
    """
    Given a form question that a volunteer already answered
    When an admin deletes the question and undoes
    Then both the question and the answer come back
    """
    user = UserFactory()
    festival = _festival(user)
    question = create_question(user, festival, "Any allergies?", "short_text", [], True)
    application = _accepted(festival)
    answer = FormAnswer.objects.create(
        application=application, question=question, answer="Peanuts"
    )

    delete_question(user, festival, question)
    assert FormAnswer.objects.filter(pk=answer.pk).exists() is False

    undo(user, festival)

    assert list_questions(festival).count() == 1
    assert FormAnswer.objects.get(pk=answer.pk).answer == "Peanuts"


@pytest.mark.django_db
def test_undo_a_review_puts_the_application_back_to_pending():
    """
    Given an application an admin rejected by mistake
    When they undo
    Then it is PENDING again and can be reviewed properly
    """
    user = UserFactory()
    festival = _festival(user)
    create_team(user, festival, "Bar")
    festival.status = FestivalStatus.REVIEWING
    festival.save(update_fields=["status"])
    application = festival.applications.create(
        applicant=UserFactory(), status=ApplicationStatus.PENDING
    )
    review_application(user, application, ApplicationStatus.REJECTED)

    undo(user, festival)

    application.refresh_from_db()
    assert application.status == ApplicationStatus.PENDING


@pytest.mark.django_db
def test_undo_a_ban_lifts_it_and_redo_reinstates_it():
    """
    Given a volunteer banned from the series
    When the admin undoes then redoes
    Then the ban disappears and comes back, reusing the same row
    """
    user = UserFactory()
    festival = _festival(user)
    volunteer = UserFactory()
    ban = ban_user(user, festival, volunteer.pk, reason="Wrong person")

    undo(user, festival)
    assert banned_user_ids_for_festival(festival) == set()

    redo(user, festival)
    assert banned_user_ids_for_festival(festival) == {volunteer.pk}
    assert FestivalBan.objects.get(pk=ban.pk).reason == "Wrong person"


@pytest.mark.django_db
def test_undo_restores_the_festival_details():
    """
    Given a draft festival whose dates were edited
    When the admin undoes
    Then the original name and dates are back
    """
    user = UserFactory()
    festival = _festival(user)
    update_festival(
        user=user,
        festival=festival,
        name="Renamed",
        description="new",
        start_date=datetime.date(2026, 9, 1),
        end_date=datetime.date(2026, 9, 3),
        location="Paris",
    )

    undo(user, festival)

    festival.refresh_from_db()
    assert festival.name == "SunFest 2026"
    assert festival.start_date == datetime.date(2026, 8, 1)


@pytest.mark.django_db
def test_a_series_rule_change_shows_up_in_every_edition_stack():
    """
    Given a rule toggled on a series
    When we look at the undo stack of one of its festivals
    Then the rule change is there — it applies to that edition too
    """
    user = UserFactory()
    festival = _festival(user)

    set_rule(user, festival.series, "max_assignments_per_day", True, {"max": 3})

    assert stack_state(user, festival)["can_undo"] is True

    undo(user, festival)

    assert rule_value(festival.series_id, "max_assignments_per_day") is None
