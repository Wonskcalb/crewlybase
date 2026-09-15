import datetime
import random

from django.contrib.auth.models import User
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand
from django.utils import timezone as dj_tz

from crewlybase.apps.accounts.models import Account, Token
from crewlybase.apps.applications.models import (
    Application,
    ApplicationStatus,
    ApplicationTeamChoice,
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
)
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

ES_TEAMS = ["Son", "Lumière", "Scène", "Bar", "Accueil", "Sécurité", "Camping"]
SS_TEAMS = ["Son", "Bar", "Accueil", "Logistique", "Sécurité"]
DG_TEAMS = ["Son", "Scène", "Décoration", "Bar", "Accueil"]

SERIES_DATA = [
    {
        "organizer_email": "organizer1@example.com",
        "name": "Électro Sauvage",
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


def _make_user(email, first, last, is_organizer=False, is_superuser=False):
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
    Account.objects.get_or_create(
        user=user,
        defaults={"is_organizer": is_organizer or is_superuser},
    )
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
        for username, first, last, location, birth_date in CREW_PROFILES:
            email = f"{username}@example.com"
            user = _make_user(email, first, last)
            account = user.account
            account.location = location
            account.birth_date = datetime.date.fromisoformat(birth_date)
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
                for crew_member in crew[:8]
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

            prior_accepted = (
                Application.objects.filter(
                    applicant=applicant,
                    festival__series=festival.series,
                    status=ApplicationStatus.ACCEPTED,
                )
                .exclude(festival=festival)
                .count()
            )

            app, created = Application.objects.get_or_create(
                festival=festival,
                applicant=applicant,
                defaults={"status": status, "prior_accepted_count": prior_accepted},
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
            applications = list(
                Application.objects.filter(
                    festival=festival, status=ApplicationStatus.PENDING
                ).select_related("applicant")[:6]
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

        series_list = list(FestivalSeries.objects.all())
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

        self.stdout.write("Creating shifts and assignments...")

        # Reviewing festivals get a widened working window (build-up + tear-down),
        # a handful of accepted applicants, shifts, and assignments.
        reviewing = [f for f in all_festivals if f.status == FestivalStatus.REVIEWING]
        rng3 = random.Random(7)

        for festival in reviewing:
            organizer = festival.series.organizer
            festival.ops_start_date = festival.start_date - datetime.timedelta(days=2)
            festival.ops_end_date = festival.end_date + datetime.timedelta(days=1)
            festival.save(update_fields=["ops_start_date", "ops_end_date"])

            Application.objects.filter(
                pk__in=list(
                    Application.objects.filter(
                        festival=festival, status=ApplicationStatus.PENDING
                    ).values_list("pk", flat=True)[:6]
                )
            ).update(status=ApplicationStatus.ACCEPTED)

            teams = list(FestivalTeam.objects.filter(festival=festival))
            build_up = festival.ops_start_date
            tear_down = festival.ops_end_date

            shift_defs = [
                (build_up, 8, 18, None, "Montage site", 6),
                (build_up + datetime.timedelta(days=1), 8, 18, None, "Montage site", 6),
                (tear_down, 9, 17, None, "Démontage", 6),
            ]
            day = festival.start_date
            while day <= festival.end_date:
                for team in teams:
                    shift_defs.append((day, 10, 16, team, "", 3))
                    shift_defs.append((day, 16, 22, team, "", 3))
                day += datetime.timedelta(days=1)

            for when, start_h, end_h, team, title, capacity in shift_defs:
                start = datetime.datetime.combine(
                    when,
                    datetime.time(start_h, 0),
                    tzinfo=dj_tz.get_current_timezone(),
                )
                if Shift.objects.filter(
                    festival=festival, start=start, team=team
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

            # Fill shifts partially so the schedule shows empty, short and full ones.
            accepted = list(
                Application.objects.filter(
                    festival=festival, status=ApplicationStatus.ACCEPTED
                )
            )
            for shift in Shift.objects.filter(festival=festival):
                target = rng3.randint(0, shift.capacity)
                for application in rng3.sample(accepted, k=len(accepted)):
                    if shift.assignments.count() >= target:
                        break
                    try:
                        assign_volunteer(organizer, shift, application.pk)
                    except ValidationError:
                        continue  # full, overlapping, or already on it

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
            f"{Festival.objects.count()} festivals · "
            f"{FestivalTeam.objects.count()} teams · "
            f"{app_count} applications · "
            f"{ApplicationTeamChoice.objects.count()} team choices · "
            f"{FormQuestion.objects.count()} questions · "
            f"{FormAnswer.objects.count()} answers · "
            f"{FestivalBan.objects.count()} bans · "
            f"{FestivalCoAdmin.objects.count()} co-admins · "
            f"{Shift.objects.count()} shifts · "
            f"{Assignment.objects.count()} assignments"
        )
