from datetime import date

import pytest
from django.core.exceptions import ValidationError

from crewlybase.apps.applications.models import ApplicationTeamChoice
from crewlybase.apps.applications.services import apply_to_festival, list_open_festivals
from crewlybase.apps.festivals.models import FestivalTeam
from crewlybase.apps.festivals.services import (
    create_festival,
    create_team,
    transition_festival,
)
from tests.factories import UserFactory


def _make_festival(user, status="DRAFT"):
    festival = create_festival(
        user, f"Fest-{user.email}", "desc", date(2026, 8, 1), date(2026, 8, 3), "Lyon"
    )
    if status != "DRAFT":
        create_team(user, festival, "General")
        transition_festival(festival, "OPEN")
    if status == "REVIEWING":
        transition_festival(festival, "REVIEWING")
    elif status == "CLOSED":
        transition_festival(festival, "REVIEWING")
        transition_festival(festival, "CLOSED")
    return festival


def _team_ids(festival):
    return list(
        FestivalTeam.objects.filter(festival=festival).values_list("pk", flat=True)
    )


@pytest.mark.django_db
def test_apply_success():
    """
    Given an open festival and a non-organizer user
    When they apply with a valid team selection
    Then an Application with team choices is created
    """
    organizer = UserFactory(email="org@test.com")
    volunteer = UserFactory(email="vol@test.com")
    festival = _make_festival(organizer, status="OPEN")
    tids = _team_ids(festival)

    application = apply_to_festival(volunteer, festival, tids)

    assert application.pk is not None
    assert application.applicant == volunteer
    assert application.festival == festival
    assert ApplicationTeamChoice.objects.filter(application=application).count() == 1


@pytest.mark.django_db
def test_apply_with_teammate_preference():
    """
    Given an open festival
    When a volunteer applies with a teammate preference
    Then the preference is stored on the application
    """
    organizer = UserFactory(email="org@test.com")
    volunteer = UserFactory(email="vol@test.com")
    festival = _make_festival(organizer, status="OPEN")
    tids = _team_ids(festival)

    application = apply_to_festival(
        volunteer, festival, tids, teammate_preference="Alice"
    )

    assert application.teammate_preference == "Alice"


@pytest.mark.django_db
def test_apply_team_choices_ordered():
    """
    Given an open festival with multiple teams
    When a volunteer selects teams in a specific order
    Then ApplicationTeamChoice rows reflect that order
    """
    organizer = UserFactory(email="org@test.com")
    volunteer = UserFactory(email="vol@test.com")
    festival = _make_festival(organizer, status="OPEN")
    t2 = create_team(organizer, festival, "Bar")
    t1_id = _team_ids(festival)[0]

    application = apply_to_festival(volunteer, festival, [t2.id, t1_id])

    choices = list(
        ApplicationTeamChoice.objects.filter(application=application).order_by("order")
    )
    assert choices[0].team_id == t2.id
    assert choices[1].team_id == t1_id


@pytest.mark.django_db
def test_apply_no_teams_raises():
    """
    Given an open festival
    When a volunteer applies with no teams selected
    Then a ValidationError is raised
    """
    organizer = UserFactory(email="org@test.com")
    volunteer = UserFactory(email="vol@test.com")
    festival = _make_festival(organizer, status="OPEN")

    with pytest.raises(ValidationError, match="least one team"):
        apply_to_festival(volunteer, festival, [])


@pytest.mark.django_db
def test_apply_wrong_festival_team_raises():
    """
    Given two festivals each with a team
    When a volunteer applies to one festival with a team from the other
    Then a ValidationError is raised
    """
    org = UserFactory(email="org@test.com")
    volunteer = UserFactory(email="vol@test.com")
    festival = _make_festival(org, status="OPEN")
    org2 = UserFactory(email="org2@test.com")
    other_festival = _make_festival(org2, status="OPEN")
    other_team_id = _team_ids(other_festival)[0]

    with pytest.raises(ValidationError, match="do not belong"):
        apply_to_festival(volunteer, festival, [other_team_id])


@pytest.mark.django_db
def test_apply_duplicate_raises():
    """
    Given a user who already applied to a festival
    When they apply again
    Then a ValidationError is raised
    """
    organizer = UserFactory(email="org@test.com")
    volunteer = UserFactory(email="vol@test.com")
    festival = _make_festival(organizer, status="OPEN")
    tids = _team_ids(festival)
    apply_to_festival(volunteer, festival, tids)

    with pytest.raises(ValidationError, match="already applied"):
        apply_to_festival(volunteer, festival, tids)


@pytest.mark.django_db
def test_apply_as_organizer_raises():
    """
    Given an organizer
    When they apply to their own festival
    Then a ValidationError is raised
    """
    organizer = UserFactory()
    festival = _make_festival(organizer, status="OPEN")
    tids = _team_ids(festival)

    with pytest.raises(ValidationError, match="[Oo]rganizer"):
        apply_to_festival(organizer, festival, tids)


@pytest.mark.django_db
def test_apply_to_draft_festival_raises():
    """
    Given a festival in DRAFT status
    When a user tries to apply
    Then a ValidationError is raised
    """
    organizer = UserFactory(email="org@test.com")
    volunteer = UserFactory(email="vol@test.com")
    festival = _make_festival(organizer, status="DRAFT")

    with pytest.raises(ValidationError, match="not open"):
        apply_to_festival(volunteer, festival, [])


@pytest.mark.django_db
def test_apply_to_closed_festival_raises():
    """
    Given a festival in CLOSED status
    When a user tries to apply
    Then a ValidationError is raised
    """
    organizer = UserFactory(email="org@test.com")
    volunteer = UserFactory(email="vol@test.com")
    festival = _make_festival(organizer, status="CLOSED")
    tids = _team_ids(festival)

    with pytest.raises(ValidationError, match="not open"):
        apply_to_festival(volunteer, festival, tids)


@pytest.mark.django_db
def test_reapply_after_withdraw_replaces_team_choices():
    """
    Given a withdrawn application with team choices
    When the volunteer re-applies with different teams
    Then old team choices are replaced with the new ones
    """
    from crewlybase.apps.applications.services import withdraw_application

    organizer = UserFactory(email="org@test.com")
    volunteer = UserFactory(email="vol@test.com")
    festival = _make_festival(organizer, status="OPEN")
    t1_id = _team_ids(festival)[0]
    t2 = create_team(organizer, festival, "Bar")

    application = apply_to_festival(volunteer, festival, [t1_id])
    withdraw_application(volunteer, application)
    reapplied = apply_to_festival(
        volunteer, festival, [t2.id], teammate_preference="Bob"
    )

    assert reapplied.pk == application.pk
    assert reapplied.teammate_preference == "Bob"
    choices = list(ApplicationTeamChoice.objects.filter(application=reapplied))
    assert len(choices) == 1
    assert choices[0].team_id == t2.id


@pytest.mark.django_db
def test_list_open_festivals_excludes_own():
    """
    Given two open festivals, one belonging to the requesting user
    When list_open_festivals is called
    Then only the other festival is returned
    """
    organizer = UserFactory(email="org@test.com")
    other = UserFactory(email="other@test.com")
    own_festival = _make_festival(organizer, status="OPEN")
    other_festival = _make_festival(other, status="OPEN")

    result = list(list_open_festivals(organizer))

    ids = [f.pk for f in result]
    assert own_festival.pk not in ids
    assert other_festival.pk in ids


@pytest.mark.django_db
def test_list_open_festivals_excludes_closed():
    """
    Given one open and one closed festival
    When list_open_festivals is called
    Then only the open festival is returned
    """
    org1 = UserFactory(email="org1@test.com")
    org2 = UserFactory(email="org2@test.com")
    volunteer = UserFactory(email="vol@test.com")
    open_fest = _make_festival(org1, status="OPEN")
    closed_fest = _make_festival(org2, status="CLOSED")

    result = list(list_open_festivals(volunteer))

    ids = [f.pk for f in result]
    assert open_fest.pk in ids
    assert closed_fest.pk not in ids


@pytest.mark.django_db
def test_list_open_festivals_excludes_applied():
    """
    Given a user who already applied to an open festival
    When list_open_festivals is called
    Then that festival is not returned
    """
    org = UserFactory(email="org@test.com")
    volunteer = UserFactory(email="vol@test.com")
    festival = _make_festival(org, status="OPEN")
    tids = _team_ids(festival)
    apply_to_festival(volunteer, festival, tids)

    result = list(list_open_festivals(volunteer))

    assert all(f.pk != festival.pk for f in result)


@pytest.mark.django_db
def test_list_my_applications():
    """
    Given a user who applied to two festivals
    When list_my_applications is called
    Then both applications are returned with festival data
    """
    from crewlybase.apps.applications.services import list_my_applications

    org = UserFactory(email="org@test.com")
    volunteer = UserFactory(email="vol@test.com")
    f1 = _make_festival(org, status="OPEN")
    org2 = UserFactory(email="org2@test.com")
    f2 = _make_festival(org2, status="OPEN")

    apply_to_festival(volunteer, f1, _team_ids(f1))
    apply_to_festival(volunteer, f2, _team_ids(f2))

    result = list(list_my_applications(volunteer))
    festival_ids = {a.festival.pk for a in result}

    assert len(result) == 2
    assert f1.pk in festival_ids
    assert f2.pk in festival_ids


@pytest.mark.django_db
def test_list_festival_applications_as_organizer():
    """
    Given an organizer with two applicants
    When list_festival_applications is called by the organizer
    Then both applications are returned
    """
    from crewlybase.apps.applications.services import list_festival_applications

    org = UserFactory(email="org@test.com")
    vol1 = UserFactory(email="vol1@test.com")
    vol2 = UserFactory(email="vol2@test.com")
    festival = _make_festival(org, status="OPEN")
    tids = _team_ids(festival)
    apply_to_festival(vol1, festival, tids)
    apply_to_festival(vol2, festival, tids)

    result = list(list_festival_applications(org, festival))
    assert len(result) == 2


@pytest.mark.django_db
def test_list_festival_applications_non_organizer_raises():
    """
    Given a festival owned by another user
    When list_festival_applications is called by a non-organizer
    Then a ValidationError is raised
    """
    from django.core.exceptions import ValidationError

    from crewlybase.apps.applications.services import list_festival_applications

    org = UserFactory(email="org@test.com")
    other = UserFactory(email="other@test.com")
    festival = _make_festival(org, status="OPEN")

    with pytest.raises(ValidationError):
        list_festival_applications(other, festival)


@pytest.mark.django_db
def test_review_application_accept():
    """
    Given a REVIEWING festival and a PENDING application
    When the organizer accepts it
    Then the application status becomes ACCEPTED
    """
    from crewlybase.apps.applications.services import review_application

    org = UserFactory(email="org@test.com")
    vol = UserFactory(email="vol@test.com")
    festival = _make_festival(org, status="OPEN")
    application = apply_to_festival(vol, festival, _team_ids(festival))
    transition_festival(festival, "REVIEWING")

    result = review_application(org, application, "ACCEPTED")
    assert result.status == "ACCEPTED"


@pytest.mark.django_db
def test_review_application_wrong_status_raises():
    """
    Given a festival still in OPEN status
    When the organizer tries to review an application
    Then a ValidationError is raised
    """
    from django.core.exceptions import ValidationError

    from crewlybase.apps.applications.services import review_application

    org = UserFactory(email="org@test.com")
    vol = UserFactory(email="vol@test.com")
    festival = _make_festival(org, status="OPEN")
    application = apply_to_festival(vol, festival, _team_ids(festival))

    with pytest.raises(ValidationError, match="REVIEWING"):
        review_application(org, application, "ACCEPTED")


@pytest.mark.django_db
def test_prior_accepted_count_zero_for_new_volunteer():
    """
    Given a volunteer with no history in the series
    When the organizer lists the applications
    Then that volunteer shows no prior editions
    """
    from crewlybase.apps.applications.services import list_festival_applications

    org = UserFactory(email="org@test.com")
    vol = UserFactory(email="vol@test.com")
    festival = _make_festival(org, status="OPEN")

    apply_to_festival(vol, festival, _team_ids(festival))

    listed = list_festival_applications(org, festival)
    assert [a.prior_accepted_count for a in listed] == [0]


@pytest.mark.django_db
def test_prior_accepted_count_reflects_series_history():
    """
    Given a volunteer accepted in a previous edition of the same series
    When they apply to the next edition
    Then prior_accepted_count equals the number of prior accepted apps in the series
    """
    from crewlybase.apps.applications.services import (
        list_festival_applications,
        review_application,
    )
    from crewlybase.apps.festivals.models import FestivalSeries

    org = UserFactory(email="org@test.com")
    vol = UserFactory(email="vol@test.com")

    # Two festivals in the same series
    series = FestivalSeries.objects.create(name="Test Series", organizer=org)
    from crewlybase.apps.festivals.models import Festival, FestivalStatus

    f1 = Festival.objects.create(
        series=series,
        name="Ed 1",
        description="d",
        start_date=date(2024, 8, 1),
        end_date=date(2024, 8, 3),
        location="Lyon",
        status=FestivalStatus.OPEN,
    )
    create_team(org, f1, "General")
    f2 = Festival.objects.create(
        series=series,
        name="Ed 2",
        description="d",
        start_date=date(2025, 8, 1),
        end_date=date(2025, 8, 3),
        location="Lyon",
        status=FestivalStatus.OPEN,
    )
    create_team(org, f2, "General")

    # Volunteer is accepted in first edition
    app1 = apply_to_festival(vol, f1, _team_ids(f1))
    transition_festival(f1, "REVIEWING")
    review_application(org, app1, "ACCEPTED")

    # Apply to second edition
    apply_to_festival(vol, f2, _team_ids(f2))

    listed = list_festival_applications(org, f2)
    assert [a.prior_accepted_count for a in listed] == [1]


@pytest.mark.django_db
def test_review_application_already_reviewed_raises():
    """
    Given an already-accepted application
    When the organizer tries to review it again
    Then a ValidationError is raised
    """
    from django.core.exceptions import ValidationError

    from crewlybase.apps.applications.services import review_application

    org = UserFactory(email="org@test.com")
    vol = UserFactory(email="vol@test.com")
    festival = _make_festival(org, status="OPEN")
    application = apply_to_festival(vol, festival, _team_ids(festival))
    transition_festival(festival, "REVIEWING")
    review_application(org, application, "ACCEPTED")

    with pytest.raises(ValidationError, match="already been reviewed"):
        review_application(org, application, "REJECTED")


@pytest.mark.django_db
def test_prior_editions_counted_even_when_accepted_after_applying():
    """
    Given a volunteer who applies to next year's edition while this year's
    review is still running, and is only accepted for this year afterwards
    When the organizer lists next year's applications
    Then they still show as returning

    This is the case a stored snapshot got wrong: the count was frozen at apply
    time, before the acceptance that makes it non-zero ever happened.
    """
    from crewlybase.apps.applications.services import (
        list_festival_applications,
        review_application,
    )
    from crewlybase.apps.festivals.models import (
        Festival,
        FestivalSeries,
        FestivalStatus,
    )

    org = UserFactory(email="org@test.com")
    vol = UserFactory(email="vol@test.com")
    series = FestivalSeries.objects.create(name="Test Series", organizer=org)
    this_year = Festival.objects.create(
        series=series,
        name="Ed 1",
        description="d",
        start_date=date(2024, 8, 1),
        end_date=date(2024, 8, 3),
        location="Lyon",
        status=FestivalStatus.OPEN,
    )
    create_team(org, this_year, "General")
    next_year = Festival.objects.create(
        series=series,
        name="Ed 2",
        description="d",
        start_date=date(2025, 8, 1),
        end_date=date(2025, 8, 3),
        location="Lyon",
        status=FestivalStatus.OPEN,
    )
    create_team(org, next_year, "General")

    this_years_application = apply_to_festival(vol, this_year, _team_ids(this_year))
    # Applies to next year before this year's review has run.
    apply_to_festival(vol, next_year, _team_ids(next_year))
    transition_festival(this_year, "REVIEWING")
    review_application(org, this_years_application, "ACCEPTED")

    listed = list_festival_applications(org, next_year)
    assert [a.prior_accepted_count for a in listed] == [1]
