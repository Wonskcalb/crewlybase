# Crewlybase

Volunteer management platform for festivals and events.

Crewlybase lets festival organizers create events, define volunteer roles, and manage applications — and lets volunteers browse festivals and apply in seconds.

## Features

- Festival & series management
- Volunteer application workflow
- Organizer and volunteer roles
- REST API (django-ninja)
- Mobile-ready frontend (Capacitor)

## Stack

| Layer | Tech |
|---|---|
| Backend | Django 5, django-ninja, django-configurations |
| Frontend | React 19, Vite, TypeScript, Tailwind CSS 4 |
| Mobile | Capacitor (wraps the frontend build) |
| Package mgr | uv (backend), npm (frontend) |
| Python | 3.13+ |

## Getting started

### Prerequisites

- [mise](https://mise.jdx.dev/) — manages Python version and loads `.env` automatically
- [uv](https://docs.astral.sh/uv/) — Python package manager
- Node.js 20+

Add mise activation to your shell:

```sh
echo 'eval "$(mise activate zsh)"' >> ~/.zshrc
source ~/.zshrc
```

### Backend

```sh
cd backend

# Install dependencies
uv sync --dev

# Copy env file
cp ../.env.example ../.env   # edit as needed

# Run migrations
DJANGO_CONFIGURATION=Dev uv run python src/manage.py migrate

# Start dev server
DJANGO_CONFIGURATION=Dev uv run python src/manage.py runserver
```

API available at `http://localhost:8000/api/docs`.

### Frontend

```sh
cd frontend

npm install
npm run dev
```

App available at `http://localhost:5173`.

## Running tests

```sh
cd backend
uv run pytest
```

## Linting

```sh
cd backend
uv run ruff check .
uv run ruff format .
```

Frontend:

```sh
cd frontend
npm run lint
```

## Pre-commit hooks

```sh
pip install pre-commit
pre-commit install
```

## Project structure

```
backend/
  src/crewlybase/
    apps/
      accounts/      # Auth, users, tokens
      festivals/     # Festivals and series
      applications/  # Volunteer applications
    settings.py
    urls.py
frontend/
  src/
    pages/
    components/
    lib/
```

Each Django app follows a strict pattern: `models.py` → `services.py` → `schemas.py` → `api.py` → `admin.py`.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## Security

See [SECURITY.md](SECURITY.md).

## License

Copyright (c) 2025 Valentin Famelart. All rights reserved. See [LICENSE](LICENSE).
