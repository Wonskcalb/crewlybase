# Contributing to Crewlybase

## Before you start

- Open an issue before writing code for non-trivial changes
- Check existing issues and PRs to avoid duplication

## Setup

Follow the [README](README.md) getting-started instructions.

## Workflow

1. Fork the repo
2. Create a branch: `git checkout -b feat/my-feature` or `fix/my-bug`
3. Make changes (see conventions below)
4. Run tests and lint
5. Open a PR against `main`

## Conventions

### Backend

**Architecture**: every feature lives in a Django app under `src/crewlybase/apps/`. Each app has exactly five files:

| File | Rule |
|---|---|
| `models.py` | Data shape only — no logic |
| `services.py` | All business logic |
| `schemas.py` | Pydantic (ninja) I/O schemas |
| `api.py` | One service call per endpoint |
| `admin.py` | Register every model |

**Tests**: `tests/<app>/test_services.py`. Each test has a `Given / When / Then` docstring. Test the service layer directly — no HTTP client.

**Timezone**: always use `django.utils.timezone` (imported as `dj_tz`). Never use `datetime.date.today()` or `datetime.datetime.now()`.

**Migrations**: include migration files in your PR.

### Frontend

- TypeScript strict mode — no `any`
- Components go in `src/components/`, pages in `src/pages/`
- Mobile-first: touch targets, responsive layout, no hover-only interactions

### Commits

Use [Conventional Commits](https://www.conventionalcommits.org/):

```
feat: add volunteer shift scheduling
fix: correct timezone handling in festival dates
refactor: split festival services into submodules
```

## Pull request checklist

- [ ] Tests pass (`uv run pytest`)
- [ ] Linting passes (`uv run ruff check .`)
- [ ] Migration included (if models changed)
- [ ] PR description explains the why, not just the what

## Code of conduct

See [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
