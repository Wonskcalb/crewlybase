## What

<!-- One sentence: what does this PR do? -->

## Why

<!-- Why is this change needed? Link issue if applicable. Fixes #123 -->

## Checklist

- [ ] Tests pass (`uv run pytest`)
- [ ] Linting passes (`uv run ruff check .`)
- [ ] Migration included (if models changed)
- [ ] No `datetime.date.today()` or `datetime.datetime.now()` — use `dj_tz`
