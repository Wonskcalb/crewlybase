import datetime
import random

from django.contrib.auth.models import User
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand
from django.utils import timezone as dj_tz

from crewlybase.apps.accounts.models import Account, SolvedCaptcha, Token
from crewlybase.apps.applications.models import (
    Application,
    ApplicationStatus,
    ApplicationTeamChoice,
    Availability,
    FormAnswer,
)
from crewlybase.apps.festivals.models import (
    Festival,
    FestivalBan,
    FestivalCoAdmin,
    FestivalSeries,
    FestivalStatus,
    FestivalTeam,
    FormQuestion,
    SeriesRule,
    TeamRequirement,
)
from crewlybase.apps.festivals.services import banned_user_ids_for_festival
from crewlybase.apps.journal.models import JournalEntry
from crewlybase.apps.scheduling.models import Assignment, Shift
from crewlybase.apps.scheduling.services import assign_volunteer, create_shift

PASSWORD = "testpass123"

CREW_PROFILES = [
    ("alice.martin", "Alice", "Martin", "Paris, France", "1995-03-12"),
    ("bob.nguyen", "Bob", "Nguyen", "Lyon, France", "1990-07-24"),
    ("camille.dupont", "Camille", "Dupont", "Bordeaux, France", "1998-11-05"),
    ("diego.reyes", "Diego", "Reyes", "Barcelona, Spain", "1993-02-18"),
    ("emma.kowalski", "Emma", "Kowalski", "Warsaw, Poland", "1997-09-30"),
    ("felix.braun", "Felix", "Braun", "Berlin, Germany", "1991-04-07"),
    ("grace.okonkwo", "Grace", "Okonkwo", "Lagos, Nigeria", "1999-06-14"),
    ("hugo.leclerc", "Hugo", "Leclerc", "Marseille, France", "1994-01-22"),
    ("iris.tanaka", "Iris", "Tanaka", "Tokyo, Japan", "1996-08-03"),
    ("julien.moreau", "Julien", "Moreau", "Nantes, France", "1992-12-17"),
    ("kira.schmidt", "Kira", "Schmidt", "Hamburg, Germany", "2000-05-29"),
    ("luca.rossi", "Luca", "Rossi", "Rome, Italy", "1988-10-11"),
    ("maya.patel", "Maya", "Patel", "London, UK", "1995-07-08"),
    ("noah.bernard", "Noah", "Bernard", "Toulouse, France", "1997-03-25"),
    ("olivia.chen", "Olivia", "Chen", "Shanghai, China", "1993-11-16"),
]

# The hand-written profiles above are referenced by index (bans, co-admins), so
# extra crew is appended rather than mixed in. A festival needs enough volunteers
# that nobody has to work every single shift.
_FIRST_NAMES = [
    "Lena",
    "Tom",
    "Sofia",
    "Malik",
    "Chloé",
    "Anders",
    "Priya",
    "Marco",
    "Zoé",
    "Yusuf",
    "Nina",
    "Oscar",
    "Amara",
    "Théo",
    "Elif",
    "Jonas",
    "Léa",
    "Rafael",
    "Hanna",
    "Karim",
    "June",
    "Viktor",
    "Nadia",
    "Pablo",
    "Sasha",
    "Mila",
    "Ibrahim",
    "Clara",
    "Tobias",
    "Ana",
]
_LAST_NAMES = [
    "Lefèvre",
    "Andersen",
    "Silva",
    "Haddad",
    "Girard",
    "Novak",
    "Sharma",
    "Conti",
    "Marchand",
    "Demir",
    "Larsen",
    "Fischer",
    "Diallo",
    "Roux",
    "Yilmaz",
    "Weber",
    "Fontaine",
    "Costa",
    "Virtanen",
    "Benali",
    "Park",
    "Petrov",
    "Haddadi",
    "Ortega",
    "Ivanov",
    "Jansen",
    "Traoré",
    "Dubois",
    "Berg",
    "Ferreira",
]
_CITIES = [
    "Paris, France",
    "Lyon, France",
    "Berlin, Germany",
    "Lisbon, Portugal",
    "Madrid, Spain",
    "Amsterdam, Netherlands",
    "Milan, Italy",
    "Vienna, Austria",
    "Copenhagen, Denmark",
    "Prague, Czechia",
]


def _extra_profiles(count: int, rng: random.Random):
    """Deterministic filler crew — variety matters more than hand-picked detail."""
    for i in range(count):
        first = _FIRST_NAMES[i % len(_FIRST_NAMES)]
        last = _LAST_NAMES[(i * 7 + 3) % len(_LAST_NAMES)]
        yield (
            f"{first.lower()}.{last.lower()}{i}",
            first,
            last,
            _CITIES[i % len(_CITIES)],
            f"{rng.randint(1985, 2004)}-{rng.randint(1, 12):02d}-{rng.randint(1, 28):02d}",
        )


ES_TEAMS = ["Son", "Lumière", "Scène", "Bar", "Accueil", "Sécurité", "Camping"]
SS_TEAMS = ["Son", "Bar", "Accueil", "Logistique", "Sécurité"]
DG_TEAMS = ["Son", "Scène", "Décoration", "Bar", "Accueil"]

SERIES_DATA = [
    {
        "organizer_email": "organizer1@example.com",
        "name": "Électro Sauvage",
        "rules": {
            "auto_accept_returning": (True, {"editions": 2}),
            "max_assignments_per_day": (True, {"max": 2}),
        },
        "festivals": [
            {
                "name": "Électro Sauvage 2023",
                "description": "Electronic music festival deep in the forest. Three stages, zero compromises.",
                "start_date": "2023-07-14",
                "end_date": "2023-07-17",
                "location": "Forêt de Brocéliande, France",
                "status": FestivalStatus.CLOSED,
                "access_code": None,
                "teams": ES_TEAMS,
            },
            {
                "name": "Électro Sauvage 2024",
                "description": "The fourth edition returns with an expanded lineup and a new stage in the clearing.",
                "start_date": "2024-08-02",
                "end_date": "2024-08-05",
                "location": "Forêt de Brocéliande, France",
                "status": FestivalStatus.CLOSED,
                "access_code": None,
                "teams": ES_TEAMS,
            },
            {
                "name": "Électro Sauvage 2025",
                "description": "Fifth anniversary edition. Bigger. Louder. Wilder.",
                "start_date": "2025-07-18",
                "end_date": "2025-07-21",
                "location": "Forêt de Brocéliande, France",
                "status": FestivalStatus.REVIEWING,
                "access_code": "ES25-CREW-001",
                "teams": ES_TEAMS,
            },
            {
                "name": "Électro Sauvage 2026",
                "description": "Applications open for the next chapter. Join the crew.",
                "start_date": "2026-08-07",
                "end_date": "2026-08-10",
                "location": "Forêt de Brocéliande, France",
                "status": FestivalStatus.OPEN,
                "access_code": "ES26-CREW-002",
                "teams": ES_TEAMS,
            },
        ],
    },
    {
        "organizer_email": "organizer2@example.com",
        "name": "Solstice Sounds",
        "rules": {
            "max_assignments_per_day": (True, {"max": 1}),
        },
        "festivals": [
            {
                "name": "Solstice Sounds Winter 2024",
                "description": "Indoor winter edition — warehouse stages, hot food stalls, and nonstop dancing.",
                "start_date": "2024-12-20",
                "end_date": "2024-12-22",
                "location": "Brussels, Belgium",
                "status": FestivalStatus.CLOSED,
                "access_code": None,
                "teams": SS_TEAMS,
            },
            {
                "name": "Solstice Sounds Summer 2025",
                "description": "Back outdoors. Lakeside location, sunset sessions, camping crew welcome.",
                "start_date": "2025-06-20",
                "end_date": "2025-06-22",
                "location": "Lake Genval, Belgium",
                "status": FestivalStatus.CLOSED,
                "access_code": None,
                "teams": SS_TEAMS,
            },
            {
                "name": "Solstice Sounds Winter 2025",
                "description": "Crew applications for the winter warehouse edition are now live.",
                "start_date": "2025-12-19",
                "end_date": "2025-12-21",
                "location": "Antwerp, Belgium",
                "status": FestivalStatus.OPEN,
                "access_code": "SS-WIN25-CREW",
                "teams": SS_TEAMS,
            },
            {
                "name": "Solstice Sounds Summer 2026",
                "description": "Planning underway. Location TBD.",
                "start_date": "2026-06-19",
                "end_date": "2026-06-21",
                "location": "Belgium",
                "status": FestivalStatus.DRAFT,
                "access_code": None,
                "teams": [],
            },
        ],
    },
    {
        "organizer_email": "organizer3@example.com",
        "name": "Désert Groove",
        # Configured but switched off — the value survives for a later re-enable.
        "rules": {
            "auto_accept_returning": (False, {"editions": 3}),
        },
        "festivals": [
            {
                "name": "Désert Groove I",
                "description": "Inaugural edition. Ambient and techno under the stars.",
                "start_date": "2024-04-10",
                "end_date": "2024-04-13",
                "location": "Merzouga, Morocco",
                "status": FestivalStatus.CLOSED,
                "access_code": None,
                "teams": DG_TEAMS,
            },
            {
                "name": "Désert Groove II",
                "description": "Second edition, expanded to four nights. Crew applications in review.",
                "start_date": "2025-04-03",
                "end_date": "2025-04-06",
                "location": "Merzouga, Morocco",
                "status": FestivalStatus.REVIEWING,
                "access_code": "DG2-CREW-2025",
                "teams": DG_TEAMS,
            },
            {
                "name": "Désert Groove III",
                "description": "Draft in progress. More stages, same spirit.",
                "start_date": "2026-04-09",
                "end_date": "2026-04-12",
                "location": "Merzouga, Morocco",
                "status": FestivalStatus.DRAFT,
                "access_code": None,
                "teams": [],
            },
        ],
    },
]


def _seed_autoassign_demo(organizer, crew):
    """Create (idempotently) a festival ready for auto-assign demonstration.

    - Status: REVIEWING (no auto-accept gate)
    - All crew: ACCEPTED, availability covering the whole festival
    - Shifts: 2 teams × 3 days × 2 slots + 1 gated team with a requirement
    - Assignments: none — the whole schedule is left for the solver to fill
    """
    tz = dj_tz.get_current_timezone()

    series, _ = FestivalSeries.objects.get_or_create(
        name="Pixel Festival",
        defaults={"organizer": organizer},
    )

    festival_start = datetime.date(2025, 9, 12)
    festival_end = datetime.date(2025, 9, 14)
    festival, _ = Festival.objects.get_or_create(
        series=series,
        name="Pixel Festival 2025",
        defaults={
            "description": (
                "Three-day demo festival — fully accepted crew, shifts defined, "
                "zero assignments. Use Auto-assign to fill the schedule."
            ),
            "start_date": festival_start,
            "end_date": festival_end,
            "location": "Paris, France",
            "status": FestivalStatus.REVIEWING,
            "ops_start_date": festival_start - datetime.timedelta(days=1),
            "ops_end_date": festival_end + datetime.timedelta(days=1),
        },
    )

    # Teams
    scene_team, _ = FestivalTeam.objects.get_or_create(
        festival=festival, name="Scène", defaults={"order": 0, "capacity": 0}
    )
    bar_team, _ = FestivalTeam.objects.get_or_create(
        festival=festival, name="Bar", defaults={"order": 1, "capacity": 0}
    )
    sec_team, _ = FestivalTeam.objects.get_or_create(
        festival=festival,
        name="Sécurité",
        defaults={"order": 2, "capacity": 0, "swap_locked": True},
    )

    # Gated requirement for Sécurité: yes/no question
    sec_q, _ = FormQuestion.objects.get_or_create(
        festival=festival,
        text="Do you hold a valid security licence?",
        defaults={"type": "yes_no", "required": False, "order": 1},
    )
    TeamRequirement.objects.get_or_create(
        team=sec_team, question=sec_q, defaults={"accepted": ["Yes"]}
    )

    # Applications: all crew accepted, half with security licence
    rng = random.Random(festival.pk)
    for i, user in enumerate(crew):
        app, _ = Application.objects.get_or_create(
            festival=festival,
            applicant=user,
            defaults={"status": ApplicationStatus.ACCEPTED},
        )
        if app.status != ApplicationStatus.ACCEPTED:
            Application.objects.filter(pk=app.pk).update(
                status=ApplicationStatus.ACCEPTED
            )
        # Team choices
        teams = [scene_team, bar_team, sec_team]
        rng.shuffle(teams)
        chosen = teams[: rng.randint(1, 3)]
        ApplicationTeamChoice.objects.filter(application=app).delete()
        ApplicationTeamChoice.objects.bulk_create(
            [
                ApplicationTeamChoice(application=app, team=t, order=idx)
                for idx, t in enumerate(chosen)
            ]
        )
        # Form answer: even-indexed crew hold the licence
        FormAnswer.objects.update_or_create(
            application=app,
            question=sec_q,
            defaults={"answer": "Yes" if i % 2 == 0 else "No"},
        )

    # Availability: all days, whole day — everyone is fully available
    Availability.all_objects.filter(application__festival=festival).delete()
    ops_start, ops_end = festival.ops_window
    d = ops_start
    while d <= ops_end:
        for app in Application.objects.filter(festival=festival):
            Availability.objects.create(
                application=app,
                start=datetime.datetime.combine(d, datetime.time(0, 0), tzinfo=tz),
                end=datetime.datetime.combine(d, datetime.time(23, 59), tzinfo=tz),
            )
        d += datetime.timedelta(days=1)

    # Shifts: 2 slots per day per team, capacity 3 per slot
    # Idempotent: skip if already exists
    teams_with_slots = [scene_team, bar_team, sec_team]
    d = festival_start
    while d <= festival_end:
        for team in teams_with_slots:
            for start_h, end_h in [(10, 16), (16, 22)]:
                start = datetime.datetime.combine(
                    d, datetime.time(start_h, 0), tzinfo=tz
                )
                if not Shift.objects.filter(
                    festival=festival, team=team, start=start
                ).exists():
                    create_shift(
                        organizer,
                        festival,
                        start=start,
                        end=start + datetime.timedelta(hours=end_h - start_h),
                        team_id=team.pk,
                        capacity=3,
                    )
        d += datetime.timedelta(days=1)

    # Wipe all assignments so the solver starts from a blank slate
    Assignment.all_objects.filter(shift__festival=festival).delete()
    JournalEntry.objects.filter(festival=festival).delete()


def _try_assign(organizer, shift, application, per_day: dict, cap: int) -> bool:
    """Assign unless it would push this volunteer past their daily cap."""
    key = (application.pk, dj_tz.localtime(shift.start).date())
    if per_day.get(key, 0) >= cap:
        return False
    try:
        assign_volunteer(organizer, shift, application.pk)
    except ValidationError:
        return False  # full, overlapping, or already on it
    per_day[key] = per_day.get(key, 0) + 1
    return True


def _make_user(
    email,
    first,
    last,
    is_organizer=False,
    is_superuser=False,
    location="Paris, France",
    birth_date=datetime.date(1990, 1, 1),
):
    user, created = User.objects.get_or_create(
        username=email,
        defaults={
            "email": email,
            "first_name": first,
            "last_name": last,
            "is_staff": is_organizer or is_superuser,
            "is_superuser": is_superuser,
        },
    )
    if created:
        user.set_password(PASSWORD)
        user.save()
    account, _ = Account.objects.get_or_create(
        user=user,
        defaults={"is_organizer": is_organizer or is_superuser},
    )
    # Always backfill, not just on creation — older dev DBs seeded before this
    # field existed would otherwise keep a null birth_date/blank location.
    account.location = location
    account.birth_date = birth_date
    account.save(update_fields=["location", "birth_date"])
    Token.objects.get_or_create(user=user)
    return user


class Command(BaseCommand):
    help = "Populate the DB with sample data for development"

    def handle(self, *args, **options):
        self.stdout.write("Creating users...")

        _make_user("admin@example.com", "Admin", "Crewly", is_superuser=True)

        organizers = [
            _make_user(
                f"organizer{i}@example.com",
                f"Organizer{i}",
                "Crewly",
                is_organizer=True,
            )
            for i in range(1, 4)
        ]

        crew = []
        profile_rng = random.Random(1234)
        for idx, (username, first, last, location, birth_date) in enumerate(
            [
                *CREW_PROFILES,
                *_extra_profiles(35, profile_rng),
            ]
        ):
            email = f"{username}@example.com"
            user = _make_user(email, first, last)
            account = user.account
            account.location = location
            account.birth_date = datetime.date.fromisoformat(birth_date)
            # Deterministic mix so both locales appear in sample data.
            account.language = "fr" if idx % 2 else "en"
            # Deterministic mix so all three theme preferences appear in sample data.
            account.theme = ("DARK", "LIGHT", "SYSTEM")[idx % 3]
            account.save()
            crew.append(user)

        self.stdout.write("Creating festival series and festivals...")

        all_festivals = []
        for series_def in SERIES_DATA:
            organizer = next(
                o for o in organizers if o.email == series_def["organizer_email"]
            )
            series, _ = FestivalSeries.objects.get_or_create(
                name=series_def["name"],
                organizer=organizer,
            )
            for key, (enabled, value) in series_def.get("rules", {}).items():
                SeriesRule.objects.update_or_create(
                    series=series,
                    key=key,
                    defaults={"enabled": enabled, "value": value},
                )
            for f_def in series_def["festivals"]:
                festival, _ = Festival.objects.get_or_create(
                    name=f_def["name"],
                    series=series,
                    defaults={
                        "description": f_def["description"],
                        "start_date": datetime.date.fromisoformat(f_def["start_date"]),
                        "end_date": datetime.date.fromisoformat(f_def["end_date"]),
                        "location": f_def["location"],
                        "status": f_def["status"],
                        "access_code": f_def["access_code"],
                    },
                )
                all_festivals.append(festival)
                for i, team_name in enumerate(f_def.get("teams", [])):
                    FestivalTeam.objects.get_or_create(
                        festival=festival, name=team_name, defaults={"order": i}
                    )

        self.stdout.write("Creating applications...")

        open_or_reviewing = [
            f
            for f in all_festivals
            if f.status in (FestivalStatus.OPEN, FestivalStatus.REVIEWING)
        ]
        closed = [f for f in all_festivals if f.status == FestivalStatus.CLOSED]

        # Crew apply to open/reviewing festivals — various statuses
        app_configs = [
            # open festivals: pending applications
            *[
                (crew_member, festival, ApplicationStatus.PENDING)
                for festival in open_or_reviewing
                for crew_member in crew
            ],
            # closed festivals: mix of accepted/rejected/withdrawn
            *[
                (crew_member, festival, status)
                for festival in closed
                for crew_member, status in zip(
                    crew,
                    [
                        ApplicationStatus.ACCEPTED,
                        ApplicationStatus.ACCEPTED,
                        ApplicationStatus.ACCEPTED,
                        ApplicationStatus.REJECTED,
                        ApplicationStatus.REJECTED,
                        ApplicationStatus.WITHDRAWN,
                        ApplicationStatus.ACCEPTED,
                        ApplicationStatus.REJECTED,
                        ApplicationStatus.ACCEPTED,
                        ApplicationStatus.WITHDRAWN,
                        ApplicationStatus.ACCEPTED,
                        ApplicationStatus.REJECTED,
                        ApplicationStatus.ACCEPTED,
                        ApplicationStatus.ACCEPTED,
                        ApplicationStatus.REJECTED,
                    ],
                )
            ],
        ]

        rng = random.Random(42)

        seen = set()
        for applicant, festival, status in app_configs:
            key = (applicant.pk, festival.pk)
            if key in seen:
                continue
            seen.add(key)

            app, created = Application.objects.get_or_create(
                festival=festival,
                applicant=applicant,
                defaults={"status": status},
            )
            if created:
                teams = list(FestivalTeam.objects.filter(festival=festival))
                if teams:
                    chosen = rng.sample(teams, k=min(len(teams), rng.randint(1, 3)))
                    ApplicationTeamChoice.objects.bulk_create(
                        [
                            ApplicationTeamChoice(application=app, team=t, order=i)
                            for i, t in enumerate(chosen)
                        ]
                    )

        self.stdout.write("Creating form questions...")

        # Questions keyed by festival name (subset — current + one prior edition per series)
        QUESTIONS_BY_FESTIVAL = {
            "Électro Sauvage 2024": [
                {
                    "text": "Describe your experience with live event production.",
                    "type": "long_text",
                    "required": True,
                },
                {
                    "text": "Have you worked an outdoor festival before?",
                    "type": "yes_no",
                    "required": True,
                },
                {
                    "text": "Do you have a valid first-aid certificate?",
                    "type": "yes_no",
                    "required": False,
                },
            ],
            "Électro Sauvage 2025": [
                {
                    "text": "Describe your experience with live event production.",
                    "type": "long_text",
                    "required": True,
                },
                {
                    "text": "Have you worked an outdoor festival before?",
                    "type": "yes_no",
                    "required": True,
                },
                {
                    "text": "Which area are you most experienced in?",
                    "type": "select",
                    "choices": [
                        "Son",
                        "Lumière",
                        "Scène",
                        "Bar",
                        "Accueil",
                        "Sécurité",
                        "Camping",
                    ],
                    "required": True,
                },
            ],
            "Électro Sauvage 2026": [
                {
                    "text": "Describe your experience with live event production.",
                    "type": "long_text",
                    "required": True,
                },
                {
                    "text": "Have you worked an outdoor festival before?",
                    "type": "yes_no",
                    "required": True,
                },
                {
                    "text": "Which area are you most experienced in?",
                    "type": "select",
                    "choices": [
                        "Son",
                        "Lumière",
                        "Scène",
                        "Bar",
                        "Accueil",
                        "Sécurité",
                        "Camping",
                    ],
                    "required": True,
                },
                {
                    "text": "Do you have a valid first-aid certificate?",
                    "type": "yes_no",
                    "required": False,
                },
                {
                    "text": "Any dietary requirements?",
                    "type": "multi_select",
                    "choices": [
                        "Végétarien",
                        "Vegan",
                        "Sans gluten",
                        "Sans lactose",
                        "Aucune",
                    ],
                    "required": False,
                },
            ],
            "Solstice Sounds Winter 2024": [
                {
                    "text": "How many festivals have you crewed?",
                    "type": "short_text",
                    "required": True,
                },
                {
                    "text": "Do you have experience in food & beverage service?",
                    "type": "yes_no",
                    "required": False,
                },
            ],
            "Solstice Sounds Winter 2025": [
                {
                    "text": "How many festivals have you crewed?",
                    "type": "short_text",
                    "required": True,
                },
                {
                    "text": "Do you have experience in food & beverage service?",
                    "type": "yes_no",
                    "required": False,
                },
                {
                    "text": "Are you available for the full duration of the event?",
                    "type": "yes_no",
                    "required": True,
                },
            ],
            "Désert Groove I": [
                {
                    "text": "Why do you want to crew at Désert Groove?",
                    "type": "long_text",
                    "required": True,
                },
                {
                    "text": "Do you have desert/outdoor camping experience?",
                    "type": "yes_no",
                    "required": True,
                },
            ],
            "Désert Groove II": [
                {
                    "text": "Why do you want to crew at Désert Groove?",
                    "type": "long_text",
                    "required": True,
                },
                {
                    "text": "Do you have desert/outdoor camping experience?",
                    "type": "yes_no",
                    "required": True,
                },
                {
                    "text": "Which role are you applying for?",
                    "type": "select",
                    "choices": ["Son", "Scène", "Décoration", "Bar", "Accueil"],
                    "required": True,
                },
            ],
            "Solstice Sounds Summer 2026": [
                {
                    "text": "How many festivals have you crewed?",
                    "type": "short_text",
                    "required": True,
                },
                {
                    "text": "Do you have experience in food & beverage service?",
                    "type": "yes_no",
                    "required": False,
                },
                {
                    "text": "Are you available for the full duration of the event?",
                    "type": "yes_no",
                    "required": True,
                },
                {
                    "text": "What motivates you to volunteer at music festivals?",
                    "type": "long_text",
                    "required": False,
                },
            ],
            "Désert Groove III": [
                {
                    "text": "Why do you want to crew at Désert Groove?",
                    "type": "long_text",
                    "required": True,
                },
                {
                    "text": "Do you have desert/outdoor camping experience?",
                    "type": "yes_no",
                    "required": True,
                },
                {
                    "text": "Which role are you applying for?",
                    "type": "select",
                    "choices": ["Son", "Scène", "Décoration", "Bar", "Accueil"],
                    "required": True,
                },
                {
                    "text": "Do you speak Arabic or Berber?",
                    "type": "yes_no",
                    "required": False,
                },
                {
                    "text": "Any dietary requirements?",
                    "type": "multi_select",
                    "choices": [
                        "Végétarien",
                        "Vegan",
                        "Sans gluten",
                        "Sans lactose",
                        "Aucune",
                    ],
                    "required": False,
                },
            ],
        }

        festival_by_name = {f.name: f for f in all_festivals}
        for festival_name, q_defs in QUESTIONS_BY_FESTIVAL.items():
            festival = festival_by_name.get(festival_name)
            if not festival:
                continue
            for i, q_def in enumerate(q_defs):
                FormQuestion.objects.get_or_create(
                    festival=festival,
                    text=q_def["text"],
                    defaults={
                        "type": q_def["type"],
                        "choices": q_def.get("choices", []),
                        "required": q_def["required"],
                        "order": i,
                    },
                )

        self.stdout.write("Creating sample answers...")

        SAMPLE_ANSWERS = {
            "long_text": [
                "I've been part of production crews for the past four years, mostly handling stage logistics and sound equipment transport.",
                "Three years helping with sound setup at local events. Comfortable with long shifts and physical work.",
                "Worked bar and accueil at two medium-sized outdoor festivals. Fast learner, great with people.",
                "Experienced with stage setup, teardown, and general logistics across five events.",
            ],
            "yes_no": ["Yes", "No"],
            "short_text": ["2", "5", "1", "3", "4"],
            "select": None,  # handled per question
        }

        festivals_with_apps = [
            f
            for f in all_festivals
            if f.status in (FestivalStatus.OPEN, FestivalStatus.REVIEWING)
        ]
        rng2 = random.Random(99)
        for festival in festivals_with_apps:
            questions = list(
                FormQuestion.objects.filter(festival=festival).order_by("order")
            )
            if not questions:
                continue
            # Ordered by pk, not by status — status shifts between runs, pk does not.
            applications = list(
                Application.objects.filter(festival=festival)
                .select_related("applicant")
                .order_by("pk")[:6]
            )
            for app in applications:
                for question in questions:
                    if FormAnswer.objects.filter(
                        application=app, question=question
                    ).exists():
                        continue
                    if question.type == "long_text":
                        answer = rng2.choice(SAMPLE_ANSWERS["long_text"])
                    elif question.type == "yes_no":
                        answer = rng2.choice(SAMPLE_ANSWERS["yes_no"])
                    elif question.type == "short_text":
                        answer = rng2.choice(SAMPLE_ANSWERS["short_text"])
                    elif question.type == "select" and question.choices:
                        answer = rng2.choice(question.choices)
                    elif question.type == "multi_select" and question.choices:
                        picked = rng2.sample(question.choices, k=rng2.randint(1, 2))
                        answer = ", ".join(c for c in question.choices if c in picked)
                    else:
                        answer = ""
                    FormAnswer.objects.create(
                        application=app, question=question, answer=answer
                    )

        self.stdout.write("Creating bans...")

        series_list = list(FestivalSeries.objects.order_by("pk"))
        ban_configs = [
            (
                series_list[0],
                crew[0],
                organizers[0],
                "Repeated no-shows after confirmation.",
            ),
            (
                series_list[1],
                crew[3],
                organizers[1],
                "Aggressive behaviour toward other crew members.",
            ),
            (
                series_list[2],
                crew[7],
                organizers[2],
                "Equipment damage — did not disclose incident.",
            ),
        ]
        for series, banned_user, banned_by, reason in ban_configs:
            FestivalBan.objects.get_or_create(
                series=series,
                banned_user=banned_user,
                defaults={"banned_by": banned_by, "reason": reason},
            )

        self.stdout.write("Creating co-admins...")

        co_admin_configs = [
            (all_festivals[2], crew[1]),
            (all_festivals[3], crew[2]),
            (all_festivals[4], crew[5]),
            (all_festivals[7], crew[9]),
            (all_festivals[9], crew[12]),
        ]
        for festival, user in co_admin_configs:
            FestivalCoAdmin.objects.get_or_create(festival=festival, user=user)

        self.stdout.write("Creating team requirements...")

        # For each reviewing festival that has a Sécurité team, add a yes/no
        # question "Do you hold a valid security licence?" and require "Yes".
        # This gives the solver a team with a gated qualification to work with.
        reviewing_festivals = [
            f for f in all_festivals if f.status == FestivalStatus.REVIEWING
        ]
        for festival in reviewing_festivals:
            sec_team = FestivalTeam.objects.filter(
                festival=festival, name="Sécurité"
            ).first()
            if sec_team is None:
                continue
            q, _ = FormQuestion.objects.get_or_create(
                festival=festival,
                text="Do you hold a valid security licence?",
                defaults={"type": "yes_no", "required": False, "order": 99},
            )
            TeamRequirement.objects.get_or_create(
                team=sec_team, question=q, defaults={"accepted": ["Yes"]}
            )

        self.stdout.write("Creating shifts and assignments...")

        # Reviewing festivals get a widened working window (build-up + tear-down),
        # a pool of accepted applicants, shifts, and assignments.
        reviewing = [f for f in all_festivals if f.status == FestivalStatus.REVIEWING]
        rng3 = random.Random(7)

        ACCEPTED_PER_FESTIVAL = 30
        # Volunteers came to enjoy the festival too — one shift a day, no more.
        MAX_SHIFTS_PER_DAY = 1
        # Leads run a long afternoon-to-close desk and sometimes pull a second shift.
        LEAD_ROLES = ["Respo billetterie", "Respo bar", "Respo sécurité"]
        MAX_SHIFTS_PER_DAY_LEAD = 2

        for festival in reviewing:
            organizer = festival.series.organizer
            festival.ops_start_date = festival.start_date - datetime.timedelta(days=2)
            festival.ops_end_date = festival.end_date + datetime.timedelta(days=1)
            festival.save(update_fields=["ops_start_date", "ops_end_date"])

            # Converge on a fixed roster: re-running must not keep accepting more.
            # Banned people are not candidates at all — bans are seeded above, so
            # the generator cannot produce an accepted-yet-banned volunteer. They
            # stay PENDING below, which is what the admin queue flags.
            roster = list(
                Application.objects.filter(festival=festival)
                .exclude(status=ApplicationStatus.WITHDRAWN)
                .exclude(applicant_id__in=banned_user_ids_for_festival(festival))
                .order_by("pk")
                .values_list("pk", flat=True)[:ACCEPTED_PER_FESTIVAL]
            )
            Application.objects.filter(festival=festival, pk__in=roster).update(
                status=ApplicationStatus.ACCEPTED
            )
            Application.objects.filter(festival=festival).exclude(
                pk__in=roster
            ).exclude(status=ApplicationStatus.WITHDRAWN).update(
                status=ApplicationStatus.PENDING
            )

            teams = list(FestivalTeam.objects.filter(festival=festival))
            build_up = festival.ops_start_date
            tear_down = festival.ops_end_date
            festival_days = []
            day = festival.start_date
            while day <= festival.end_date:
                festival_days.append(day)
                day += datetime.timedelta(days=1)

            shift_defs = [
                (build_up, 8, 18, None, "Montage site", 6),
                (build_up + datetime.timedelta(days=1), 8, 18, None, "Montage site", 6),
                (tear_down, 9, 17, None, "Démontage", 6),
            ]
            for day in festival_days:
                shift_defs.append((day, 8, 13, None, "Briefing & mise en place", 3))
                for team in teams:
                    shift_defs.append((day, 10, 16, team, "", 3))
                    shift_defs.append((day, 16, 22, team, "", 3))
                for role in LEAD_ROLES:
                    shift_defs.append((day, 14, 22, None, role, 1))

            for when, start_h, end_h, team, title, capacity in shift_defs:
                start = datetime.datetime.combine(
                    when,
                    datetime.time(start_h, 0),
                    tzinfo=dj_tz.get_current_timezone(),
                )
                # Lead roles share a start time, so the title is part of the identity.
                if Shift.objects.filter(
                    festival=festival, start=start, team=team, title=title
                ).exists():
                    continue
                create_shift(
                    organizer,
                    festival,
                    start=start,
                    end=start + datetime.timedelta(hours=end_h - start_h),
                    team_id=team.pk if team else None,
                    title=title,
                    capacity=capacity,
                )

            accepted = list(
                Application.objects.filter(
                    festival=festival, status=ApplicationStatus.ACCEPTED
                )
            )
            if not accepted:
                continue
            leads = accepted[: len(LEAD_ROLES)]
            lead_ids = {a.pk for a in leads}

            # Converge rather than accumulate: a previous run's assignments would
            # otherwise survive and skew every volunteer's workload. all_objects
            # so soft-deleted rows go too — they still hold the unique slot.
            Assignment.all_objects.filter(shift__festival=festival).delete()

            per_day: dict[tuple[int, datetime.date], int] = {}
            caps = {
                a.pk: MAX_SHIFTS_PER_DAY_LEAD
                if a.pk in lead_ids
                else MAX_SHIFTS_PER_DAY
                for a in accepted
            }

            # Each lead keeps the same desk for the whole festival.
            for role, lead in zip(LEAD_ROLES, leads):
                for shift in Shift.objects.filter(festival=festival, title=role):
                    _try_assign(organizer, shift, lead, per_day, caps[lead.pk])

            # Leads double up on the opening morning — 5h + 8h is the long-day warning.
            if leads and festival_days:
                briefing = Shift.objects.filter(
                    festival=festival,
                    start__date=festival_days[0],
                    title="Briefing & mise en place",
                ).first()
                if briefing:
                    for lead in leads[:2]:
                        _try_assign(organizer, briefing, lead, per_day, caps[lead.pk])

            # Then fill the rest partially, so empty / short / full shifts all show up.
            # Two are deliberately left off the roster so the "no shift at all"
            # case shows up in the summary panel.
            regulars = [a for a in accepted if a.pk not in lead_ids][:-2]
            for shift in Shift.objects.filter(festival=festival).exclude(
                title__in=LEAD_ROLES
            ):
                target = rng3.randint(0, shift.capacity)
                if target == 0:
                    continue
                for application in rng3.sample(regulars, k=len(regulars)):
                    if shift.assignments.count() >= target:
                        break
                    _try_assign(
                        organizer, shift, application, per_day, caps[application.pk]
                    )

            # Sécurité needs training — keep it off the volunteer swap board.
            FestivalTeam.objects.filter(festival=festival, name="Sécurité").update(
                swap_locked=True
            )

            # A couple of volunteers put their shift up for grabs, so the swap
            # board is not empty on a fresh install.
            offered = list(
                Assignment.objects.filter(
                    shift__festival=festival, shift__team__swap_locked=False
                ).order_by("pk")[:2]
            )
            Assignment.objects.filter(pk__in=[a.pk for a in offered]).update(
                open_for_swap=True
            )

            # Seed availability windows: most accepted volunteers declare 2–3 full ops days.
            # Idempotent: wipe and re-create so re-runs converge.
            Availability.all_objects.filter(application__festival=festival).delete()
            ops_start, ops_end = festival.ops_window
            ops_days = []
            d = ops_start
            while d <= ops_end:
                ops_days.append(d)
                d += datetime.timedelta(days=1)
            rng_av = random.Random(festival.pk)
            tz = dj_tz.get_current_timezone()
            for app in Application.objects.filter(
                festival=festival, status=ApplicationStatus.ACCEPTED
            ):
                chosen_days = sorted(
                    rng_av.sample(ops_days, k=min(len(ops_days), rng_av.randint(2, 3)))
                )
                for day in chosen_days:
                    Availability.objects.create(
                        application=app,
                        start=datetime.datetime.combine(
                            day, datetime.time(0, 0), tzinfo=tz
                        ),
                        end=datetime.datetime.combine(
                            day, datetime.time(23, 59), tzinfo=tz
                        ),
                    )

            # Seeding is not a back-office action: leave no undo history behind.
            # Also what keeps the command idempotent — otherwise every re-run
            # would stack a fresh set of entries on top.
            JournalEntry.objects.filter(festival=festival).delete()

        # ── Auto-assign demo festival ─────────────────────────────────────────
        # Separate festival in REVIEWING: accepted volunteers, shifts defined,
        # NO assignments — ready to be filled entirely by the solver.
        self.stdout.write("Creating auto-assign demo festival...")
        _seed_autoassign_demo(organizers[0], crew)

        self.stdout.write(
            self.style.SUCCESS("\nDone! Credentials (password: testpass123)\n")
        )
        self.stdout.write("  Superuser  : admin@example.com")
        for o in organizers:
            self.stdout.write(f"  Organizer  : {o.email}")
        for u in crew:
            self.stdout.write(f"  Crew       : {u.email}")
        self.stdout.write("")
        app_count = Application.objects.count()
        self.stdout.write(
            f"  {User.objects.count()} users · "
            f"{FestivalSeries.objects.count()} series · "
            f"{SeriesRule.objects.count()} series rules · "
            f"{Festival.objects.count()} festivals · "
            f"{FestivalTeam.objects.count()} teams · "
            f"{app_count} applications · "
            f"{ApplicationTeamChoice.objects.count()} team choices · "
            f"{FormQuestion.objects.count()} questions · "
            f"{FormAnswer.objects.count()} answers · "
            f"{Availability.objects.count()} availability windows · "
            f"{TeamRequirement.objects.count()} team requirements · "
            f"{FestivalBan.objects.count()} bans · "
            f"{FestivalCoAdmin.objects.count()} co-admins · "
            f"{Shift.objects.count()} shifts · "
            f"{Assignment.objects.count()} assignments "
            f"({Assignment.objects.filter(open_for_swap=True).count()} offered for swap) · "
            f"{JournalEntry.objects.count()} journal entries · "
            f"{SolvedCaptcha.objects.count()} solved captchas"
        )
