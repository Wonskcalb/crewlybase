from datetime import date

import pytest
from django.core.exceptions import ValidationError

from crewlybase.apps.applications.services import apply_to_festival, list_open_festivals
from crewlybase.apps.festivals.services import create_festival, transition_festival


def _make_festival(user, status="DRAFT"):
    festival = create_festival(
        user, f"Fest-{user.email}", "desc", date(2026, 8, 1), date(2026, 8, 3), "Lyon"
    )
    if status == "OPEN":
        transition_festival(festival, "OPEN")
    elif status == "REVIEWING":
        transition_festival(festival, "OPEN")
        transition_festival(festival, "REVIEWING")
    elif status == "CLOSED":
        transition_festival(festival, "OPEN")
        transition_festival(festival, "REVIEWING")
        transition_festival(festival, "CLOSED")
    return festival


@pytest.mark.django_db
def test_apply_success(make_user):
    """
    Given an open festival and a non-organizer user
    When they apply
    Then an Application is created
    """
    organizer = make_user(email="org@test.com")
    volunteer = make_user(email="vol@test.com")
    festival = _make_festival(organizer, status="OPEN")

    application = apply_to_festival(volunteer, festival)

    assert application.pk is not None
    assert application.applicant == volunteer
    assert application.festival == festival


@pytest.mark.django_db
def test_apply_duplicate_raises(make_user):
    """
    Given a user who already applied to a festival
    When they apply again
    Then a ValidationError is raised
    """
    organizer = make_user(email="org@test.com")
    volunteer = make_user(email="vol@test.com")
    festival = _make_festival(organizer, status="OPEN")
    apply_to_festival(volunteer, festival)

    with pytest.raises(ValidationError, match="already applied"):
        apply_to_festival(volunteer, festival)


@pytest.mark.django_db
def test_apply_as_organizer_raises(make_user):
    """
    Given an organizer
    When they apply to their own festival
    Then a ValidationError is raised
    """
    organizer = make_user()
    festival = _make_festival(organizer, status="OPEN")

    with pytest.raises(ValidationError, match="[Oo]rganizer"):
        apply_to_festival(organizer, festival)


@pytest.mark.django_db
def test_apply_to_draft_festival_raises(make_user):
    """
    Given a festival in DRAFT status
    When a user tries to apply
    Then a ValidationError is raised
    """
    organizer = make_user(email="org@test.com")
    volunteer = make_user(email="vol@test.com")
    festival = _make_festival(organizer, status="DRAFT")

    with pytest.raises(ValidationError, match="not open"):
        apply_to_festival(volunteer, festival)


@pytest.mark.django_db
def test_apply_to_closed_festival_raises(make_user):
    """
    Given a festival in CLOSED status
    When a user tries to apply
    Then a ValidationError is raised
    """
    organizer = make_user(email="org@test.com")
    volunteer = make_user(email="vol@test.com")
    festival = _make_festival(organizer, status="CLOSED")

    with pytest.raises(ValidationError, match="not open"):
        apply_to_festival(volunteer, festival)


@pytest.mark.django_db
def test_list_open_festivals_excludes_own(make_user):
    """
    Given two open festivals, one belonging to the requesting user
    When list_open_festivals is called
    Then only the other festival is returned
    """
    organizer = make_user(email="org@test.com")
    other = make_user(email="other@test.com")
    own_festival = _make_festival(organizer, status="OPEN")
    other_festival = _make_festival(other, status="OPEN")

    result = list(list_open_festivals(organizer))

    ids = [f.pk for f in result]
    assert own_festival.pk not in ids
    assert other_festival.pk in ids


@pytest.mark.django_db
def test_list_open_festivals_excludes_closed(make_user):
    """
    Given one open and one closed festival
    When list_open_festivals is called
    Then only the open festival is returned
    """
    org1 = make_user(email="org1@test.com")
    org2 = make_user(email="org2@test.com")
    volunteer = make_user(email="vol@test.com")
    open_fest = _make_festival(org1, status="OPEN")
    closed_fest = _make_festival(org2, status="CLOSED")

    result = list(list_open_festivals(volunteer))

    ids = [f.pk for f in result]
    assert open_fest.pk in ids
    assert closed_fest.pk not in ids


@pytest.mark.django_db
def test_list_open_festivals_excludes_applied(make_user):
    """
    Given a user who already applied to an open festival
    When list_open_festivals is called
    Then that festival is not returned
    """
    org = make_user(email="org@test.com")
    volunteer = make_user(email="vol@test.com")
    festival = _make_festival(org, status="OPEN")
    apply_to_festival(volunteer, festival)

    result = list(list_open_festivals(volunteer))

    assert all(f.pk != festival.pk for f in result)


@pytest.mark.django_db
def test_list_my_applications(make_user):
    """
    Given a user who applied to two festivals
    When list_my_applications is called
    Then both applications are returned with festival data
    """
    from crewlybase.apps.applications.services import list_my_applications

    org = make_user(email="org@test.com")
    volunteer = make_user(email="vol@test.com")
    f1 = _make_festival(org, status="OPEN")
    org2 = make_user(email="org2@test.com")
    f2 = _make_festival(org2, status="OPEN")

    apply_to_festival(volunteer, f1)
    apply_to_festival(volunteer, f2)

    result = list(list_my_applications(volunteer))
    festival_ids = {a.festival.pk for a in result}

    assert len(result) == 2
    assert f1.pk in festival_ids
    assert f2.pk in festival_ids


@pytest.mark.django_db
def test_list_festival_applications_as_organizer(make_user):
    """
    Given an organizer with two applicants
    When list_festival_applications is called by the organizer
    Then both applications are returned
    """
    from crewlybase.apps.applications.services import list_festival_applications

    org = make_user(email="org@test.com")
    vol1 = make_user(email="vol1@test.com")
    vol2 = make_user(email="vol2@test.com")
    festival = _make_festival(org, status="OPEN")
    apply_to_festival(vol1, festival)
    apply_to_festival(vol2, festival)

    result = list(list_festival_applications(org, festival))
    assert len(result) == 2


@pytest.mark.django_db
def test_list_festival_applications_non_organizer_raises(make_user):
    """
    Given a festival owned by another user
    When list_festival_applications is called by a non-organizer
    Then a ValidationError is raised
    """
    from django.core.exceptions import ValidationError

    from crewlybase.apps.applications.services import list_festival_applications

    org = make_user(email="org@test.com")
    other = make_user(email="other@test.com")
    festival = _make_festival(org, status="OPEN")

    with pytest.raises(ValidationError):
        list_festival_applications(other, festival)


@pytest.mark.django_db
def test_review_application_accept(make_user):
    """
    Given a REVIEWING festival and a PENDING application
    When the organizer accepts it
    Then the application status becomes ACCEPTED
    """
    from crewlybase.apps.applications.services import review_application

    org = make_user(email="org@test.com")
    vol = make_user(email="vol@test.com")
    festival = _make_festival(org, status="OPEN")
    application = apply_to_festival(vol, festival)
    transition_festival(festival, "REVIEWING")

    result = review_application(org, application, "ACCEPTED")
    assert result.status == "ACCEPTED"


@pytest.mark.django_db
def test_review_application_wrong_status_raises(make_user):
    """
    Given a festival still in OPEN status
    When the organizer tries to review an application
    Then a ValidationError is raised
    """
    from django.core.exceptions import ValidationError

    from crewlybase.apps.applications.services import review_application

    org = make_user(email="org@test.com")
    vol = make_user(email="vol@test.com")
    festival = _make_festival(org, status="OPEN")
    application = apply_to_festival(vol, festival)

    with pytest.raises(ValidationError, match="REVIEWING"):
        review_application(org, application, "ACCEPTED")


@pytest.mark.django_db
def test_review_application_already_reviewed_raises(make_user):
    """
    Given an already-accepted application
    When the organizer tries to review it again
    Then a ValidationError is raised
    """
    from django.core.exceptions import ValidationError

    from crewlybase.apps.applications.services import review_application

    org = make_user(email="org@test.com")
    vol = make_user(email="vol@test.com")
    festival = _make_festival(org, status="OPEN")
    application = apply_to_festival(vol, festival)
    transition_festival(festival, "REVIEWING")
    review_application(org, application, "ACCEPTED")

    with pytest.raises(ValidationError, match="already been reviewed"):
        review_application(org, application, "REJECTED")
