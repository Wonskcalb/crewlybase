import datetime

import pytest
from django.core.exceptions import ValidationError
from django.utils import timezone as dj_tz

from crewlybase.apps.applications.models import ApplicationStatus
from crewlybase.apps.festivals.models import FestivalBan
from crewlybase.apps.festivals.services import (
    ban_user,
    create_festival,
    create_team,
    set_rule,
)
from crewlybase.apps.journal.services import undo
from crewlybase.apps.scheduling.models import Assignment
from crewlybase.apps.scheduling.services import (
    assign_volunteer,
    create_shift,
    list_open_swaps,
    offer_swap,
    take_swap,
)
from tests.factories import UserFactory

# Far enough out that the freeze rule is off unless a test turns it on.
START = dj_tz.now().date() + datetime.timedelta(days=90)


def _festival(user):
    return create_festival(
        user=user,
        name="SunFest",
        description="Annual outdoor music festival.",
        start_date=START,
        end_date=START + datetime.timedelta(days=2),
        location="Lyon",
    )


def _dt(day_offset: int, hour: int) -> datetime.datetime:
    day = START + datetime.timedelta(days=day_offset)
    return datetime.datetime(
        day.year, day.month, day.day, hour, 0, tzinfo=dj_tz.get_current_timezone()
    )


def _accepted(festival, first_name="Ada"):
    return festival.applications.create(
        applicant=UserFactory(first_name=first_name),
        status=ApplicationStatus.ACCEPTED,
    )


@pytest.mark.django_db
def test_offering_a_shift_puts_it_on_the_board_for_someone_else():
    """
    Given a volunteer who can no longer cover their shift
    When they offer it up
    Then another accepted volunteer sees it among the shifts they could take
    """
    admin = UserFactory()
    festival = _festival(admin)
    shift = create_shift(admin, festival, start=_dt(0, 9), end=_dt(0, 13))[0]
    holder = _accepted(festival, "Ada")
    other = _accepted(festival, "Grace")
    assignment = assign_volunteer(admin, shift, holder.pk)

    offer_swap(holder.applicant, assignment, True)

    assert [a.pk for a in list_open_swaps(other.applicant, festival)] == [assignment.pk]


@pytest.mark.django_db
def test_taking_an_offered_shift_hands_it_over_on_the_same_row():
    """
    Given an offered shift
    When another volunteer takes it
    Then it is theirs, no longer offered, and still the same assignment row
    """
    admin = UserFactory()
    festival = _festival(admin)
    shift = create_shift(admin, festival, start=_dt(0, 9), end=_dt(0, 13))[0]
    holder, taker = _accepted(festival, "Ada"), _accepted(festival, "Grace")
    assignment = assign_volunteer(admin, shift, holder.pk)
    offer_swap(holder.applicant, assignment, True)

    take_swap(taker.applicant, assignment)

    assignment.refresh_from_db()
    assert assignment.application_id == taker.pk
    assert assignment.open_for_swap is False
    assert Assignment.objects.filter(shift=shift).count() == 1


@pytest.mark.django_db
def test_a_shift_nobody_offered_cannot_be_taken():
    """
    Given a shift its holder never offered
    When someone else tries to take it
    Then it is refused
    """
    admin = UserFactory()
    festival = _festival(admin)
    shift = create_shift(admin, festival, start=_dt(0, 9), end=_dt(0, 13))[0]
    holder, taker = _accepted(festival, "Ada"), _accepted(festival, "Grace")
    assignment = assign_volunteer(admin, shift, holder.pk)

    with pytest.raises(ValidationError, match="no longer up for grabs"):
        take_swap(taker.applicant, assignment)


@pytest.mark.django_db
def test_only_the_holder_can_offer_their_shift():
    """
    Given someone else's shift
    When a volunteer tries to offer it up
    Then it is refused
    """
    admin = UserFactory()
    festival = _festival(admin)
    shift = create_shift(admin, festival, start=_dt(0, 9), end=_dt(0, 13))[0]
    holder, other = _accepted(festival, "Ada"), _accepted(festival, "Grace")
    assignment = assign_volunteer(admin, shift, holder.pk)

    with pytest.raises(ValidationError, match="not your shift"):
        offer_swap(other.applicant, assignment, True)


@pytest.mark.django_db
def test_a_locked_team_stays_off_the_swap_board():
    """
    Given a team an admin locked because it needs specific training
    When its holder tries to offer a shift on it
    Then it is refused
    """
    admin = UserFactory()
    festival = _festival(admin)
    team = create_team(admin, festival, "Sécurité")
    team.swap_locked = True
    team.save(update_fields=["swap_locked"])
    shift = create_shift(
        admin, festival, start=_dt(0, 9), end=_dt(0, 13), team_id=team.pk
    )[0]
    holder = _accepted(festival, "Ada")
    assignment = assign_volunteer(admin, shift, holder.pk)

    with pytest.raises(ValidationError, match="cannot be swapped"):
        offer_swap(holder.applicant, assignment, True)


@pytest.mark.django_db
def test_swaps_close_once_the_freeze_date_passes():
    """
    Given a series that freezes swaps well before the festival starts
    When a volunteer tries to offer a shift after that date
    Then it is refused and they are pointed at an admin
    """
    admin = UserFactory()
    festival = _festival(admin)
    shift = create_shift(admin, festival, start=_dt(0, 9), end=_dt(0, 13))[0]
    holder = _accepted(festival, "Ada")
    assignment = assign_volunteer(admin, shift, holder.pk)
    # The festival starts in 90 days; freezing 120 days out is already past.
    set_rule(admin, festival.series, "swap_freeze_days_before", True, {"days": 120})

    with pytest.raises(ValidationError, match="ask an admin"):
        offer_swap(holder.applicant, assignment, True)


@pytest.mark.django_db
def test_an_overlapping_offer_is_not_shown_and_cannot_be_taken():
    """
    Given an offered shift that clashes with one the viewer already works
    When they list what they could take
    Then it is absent, and taking it directly is refused too
    """
    admin = UserFactory()
    festival = _festival(admin)
    offered = create_shift(admin, festival, start=_dt(0, 9), end=_dt(0, 13))[0]
    clashing = create_shift(admin, festival, start=_dt(0, 10), end=_dt(0, 14))[0]
    holder, taker = _accepted(festival, "Ada"), _accepted(festival, "Grace")
    assignment = assign_volunteer(admin, offered, holder.pk)
    assign_volunteer(admin, clashing, taker.pk)
    offer_swap(holder.applicant, assignment, True)

    assert list_open_swaps(taker.applicant, festival) == []
    with pytest.raises(ValidationError, match="overlapping"):
        take_swap(taker.applicant, assignment)


@pytest.mark.django_db
def test_a_banned_volunteer_cannot_take_a_shift():
    """
    Given a volunteer banned from the series but still marked accepted
    When they try to take an offered shift
    Then they are told they are banned
    """
    admin = UserFactory()
    festival = _festival(admin)
    shift = create_shift(admin, festival, start=_dt(0, 9), end=_dt(0, 13))[0]
    holder, taker = _accepted(festival, "Ada"), _accepted(festival, "Grace")
    assignment = assign_volunteer(admin, shift, holder.pk)
    offer_swap(holder.applicant, assignment, True)
    # The bare row rather than ban_user: its cascade rejects the taker's
    # application, and then the earlier "not an accepted volunteer" gate fires
    # instead of the ban wording this path exists to give.
    FestivalBan.objects.create(
        series=festival.series,
        banned_user=taker.applicant,
        banned_by=admin,
        reason="No-show last year",
    )

    with pytest.raises(ValidationError, match="banned"):
        take_swap(taker.applicant, assignment)


@pytest.mark.django_db
def test_banning_a_volunteer_takes_their_offer_off_the_board():
    """
    Given a banned volunteer who had put their shift up for grabs
    When the ban lands
    Then the offer goes with the assignment
    """
    admin = UserFactory()
    festival = _festival(admin)
    shift = create_shift(admin, festival, start=_dt(0, 9), end=_dt(0, 13))[0]
    holder = _accepted(festival, "Ada")
    assignment = assign_volunteer(admin, shift, holder.pk)
    offer_swap(holder.applicant, assignment, True)

    ban_user(admin, festival, holder.applicant.pk, reason="No-show last year")

    assert Assignment.objects.filter(pk=assignment.pk).count() == 0


@pytest.mark.django_db
def test_only_the_first_taker_gets_it():
    """
    Given an offered shift two volunteers both want
    When the second tries after the first succeeded
    Then they are told it is gone rather than quietly overwriting the first
    """
    admin = UserFactory()
    festival = _festival(admin)
    shift = create_shift(admin, festival, start=_dt(0, 9), end=_dt(0, 13))[0]
    holder = _accepted(festival, "Ada")
    first, second = _accepted(festival, "Grace"), _accepted(festival, "Hedy")
    assignment = assign_volunteer(admin, shift, holder.pk)
    offer_swap(holder.applicant, assignment, True)

    take_swap(first.applicant, assignment)
    with pytest.raises(ValidationError, match="no longer up for grabs"):
        take_swap(second.applicant, assignment)

    assignment.refresh_from_db()
    assert assignment.application_id == first.pk


@pytest.mark.django_db
def test_an_outsider_cannot_take_a_shift():
    """
    Given someone with no accepted application to this festival
    When they try to take an offered shift
    Then it is refused
    """
    admin = UserFactory()
    festival = _festival(admin)
    shift = create_shift(admin, festival, start=_dt(0, 9), end=_dt(0, 13))[0]
    holder = _accepted(festival, "Ada")
    assignment = assign_volunteer(admin, shift, holder.pk)
    offer_swap(holder.applicant, assignment, True)

    with pytest.raises(ValidationError, match="Only accepted volunteers"):
        take_swap(UserFactory(), assignment)


@pytest.mark.django_db
def test_an_admin_can_undo_a_swap_two_volunteers_made():
    """
    Given a shift one volunteer handed to another
    When an admin undoes it
    Then the original holder has it back
    """
    admin = UserFactory()
    festival = _festival(admin)
    shift = create_shift(admin, festival, start=_dt(0, 9), end=_dt(0, 13))[0]
    holder, taker = _accepted(festival, "Ada"), _accepted(festival, "Grace")
    assignment = assign_volunteer(admin, shift, holder.pk)
    offer_swap(holder.applicant, assignment, True)
    take_swap(taker.applicant, assignment)

    undo(admin, festival)

    assignment.refresh_from_db()
    assert assignment.application_id == holder.pk
    assert assignment.open_for_swap is True


@pytest.mark.django_db
def test_withdrawing_an_offer_takes_it_off_the_board():
    """
    Given a shift its holder offered and then changed their mind about
    When another volunteer looks at the board
    Then it is gone
    """
    admin = UserFactory()
    festival = _festival(admin)
    shift = create_shift(admin, festival, start=_dt(0, 9), end=_dt(0, 13))[0]
    holder, other = _accepted(festival, "Ada"), _accepted(festival, "Grace")
    assignment = assign_volunteer(admin, shift, holder.pk)
    offer_swap(holder.applicant, assignment, True)

    offer_swap(holder.applicant, assignment, False)

    assert list_open_swaps(other.applicant, festival) == []
