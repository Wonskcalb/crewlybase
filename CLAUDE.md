# CLAUDE.md

## Stack

**Backend**: Django 5 · django-ninja · django-configurations · uv
**Frontend**: React 19 · Vite · TypeScript · Tailwind CSS
**Mobile**: Capacitor (wraps the frontend build — no separate native codebase)

## Prerequisites

`eval "$(mise activate zsh)"` must be in `~/.zshrc`. mise loads `.env` (repo root) on `cd` — without activation, `DJANGO_CONFIGURATION` is never set and Django falls back to `Prod`.

## Repo layout

```
backend/    Django project (uv, pyproject.toml, src/ layout)
frontend/   React app (Vite, TypeScript, Tailwind)
```

## Commands

### Backend (always run from `backend/`)

```bash
cd backend

uv run pytest                                        # full suite
uv run pytest tests/accounts/                        # single app
uv run pytest tests/ -k test_create_festival         # single test

DJANGO_CONFIGURATION=Dev uv run python src/manage.py makemigrations <app>
DJANGO_CONFIGURATION=Dev uv run python src/manage.py migrate
DJANGO_CONFIGURATION=Dev uv run python src/manage.py runserver

uv add <package>
uv add --dev <package>
```

### Frontend

```bash
cd frontend

npm install
npm run dev
npm test             # vitest — pure helpers only, no component rendering
npm run build        # also what Capacitor packages for mobile
```

## Backend architecture

### Settings — django-configurations

`src/crewlybase/settings.py` defines `Base`, `Dev`, `Prod` classes (not module-level variables). `Dev` uses SQLite; `Prod` reads everything from env vars via `values.*`. Active class set by `DJANGO_CONFIGURATION` env var.

**pytest quirk**: `pytest_plugin.py` loaded via `addopts = "-p crewlybase.pytest_plugin"` in `pyproject.toml`. Installs the configurations importer before pytest-django touches settings. Do not move this.

### App layout

All Django apps live under `src/crewlybase/apps/`. Strict 5-file pattern:

| File | Responsibility |
|------|---------------|
| `models.py` | Data shape only — no logic |
| `services.py` | All business logic — the only place domain rules live |
| `schemas.py` | Pydantic (ninja) I/O schemas |
| `api.py` | ninja `Router` — input validation + one service call + response |
| `admin.py` | ModelAdmin + inlines for every model in the app |

### API layer — django-ninja

Single `NinjaAPI` instance in `src/crewlybase/urls.py`. Routers imported and mounted there. Auth is `BearerAuth` (UUID token in `accounts.Token`); set `auth=BearerAuth()` at router level to protect all endpoints.

### Auth model

Default `auth.User` (username = email) + `OneToOne` `Account` (adds `is_organizer`). Do **not** use `AbstractUser` or a custom user model. `Token` has a UUID PK — one per user, replaced on each login.

### Linting rule (NON-NEGOTIABLE)

All backend Python code must pass `ruff check` before committing. Run from `backend/`:

```bash
uv run ruff check src/
uv run ruff check --fix src/   # auto-fix where possible
```

Never leave unused imports, unused variables, or other ruff violations in committed code.

### Commit rule (NON-NEGOTIABLE)

Never add `Co-Authored-By` or any self-attribution trailer to commit messages.

### Planning rule (NON-NEGOTIABLE)

Before implementing any feature or significant change: write a plan listing every file touched and every decision made, then wait for explicit approval. Never write code before the user approves the plan.

### Django admin rules

- `actions` must be a tuple, not a list: `actions = ("my_action",)` not `actions = ["my_action"]`.

### Timezone rule (NON-NEGOTIABLE)

Never use `datetime.date.today()` or `datetime.datetime.now()`. Always use `django.utils.timezone` imported as `dj_tz`, and call `dj_tz.now().date()` for dates or `dj_tz.now()` for datetimes.

### Service layer rule (NON-NEGOTIABLE)

API endpoint = request parsing → one service call → response. All domain logic, validation, DB writes go in `services.py`. Services must be callable without HTTP context.

### Tests — BDD style

Tests in `tests/<app>/test_services.py`. Each test has a `Given / When / Then` docstring. No `.feature` files, no step definitions. Test the service layer directly — no HTTP client.

### Sample data rule (NON-NEGOTIABLE)

Every DDL change — new model, new field, changed constraint — must be reflected in
`src/crewlybase/apps/accounts/management/commands/create_sample_data.py` in the same
change. The command must stay idempotent (running it twice produces identical counts)
and the closing summary line must count the new models.

```bash
DJANGO_CONFIGURATION=Dev uv run python src/manage.py create_sample_data
```

### New app checklist

1. `src/crewlybase/apps/<name>/` with `__init__.py apps.py models.py services.py schemas.py api.py admin.py`
2. Add to `INSTALLED_APPS` in `settings.py`
3. Register all models in `admin.py`
4. Run `makemigrations`
5. Mount router in `src/crewlybase/urls.py`
6. `tests/<name>/__init__.py` + `test_services.py`
7. Add sample data to `create_sample_data.py`

## Mobile (Capacitor)

The React build is wrapped by Capacitor — no separate native codebase. The frontend must be mobile-first: touch targets, responsive layout, no hover-only interactions. Run `npm run build` in `frontend/`, then Capacitor syncs to iOS/Android.
