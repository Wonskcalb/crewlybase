"""Series-level automation rules.

Every known rule is declared here; `SeriesRule` rows only carry whether a series
turned one on and with what value. Adding a rule therefore needs no migration.
"""

from django.contrib.auth.models import User
from django.core.exceptions import ValidationError
from django.utils.translation import gettext_lazy as _

from crewlybase.apps.festivals.models import FestivalSeries, SeriesRule
from crewlybase.apps.journal.services import journal

RULES: dict[str, dict] = {
    "auto_accept_returning": {
        "label": "Auto-accept returning volunteers",
        "help": (
            "Applicants with at least this many accepted prior editions of the "
            "series are accepted on the spot instead of waiting for review. "
            "Banned users are never auto-accepted."
        ),
        "inputs": {
            "editions": {"label": "Accepted prior editions", "min": 1},
        },
        "default": {"editions": 2},
    },
    "swap_freeze_days_before": {
        "label": "Freeze swaps before the festival",
        "help": (
            "Stop volunteers offering or taking each other's shifts this many "
            "days before the festival starts, so the schedule settles."
        ),
        "inputs": {
            "days": {"label": "Days before the start date", "min": 0},
        },
        "default": {"days": 7},
    },
    "max_assignments_per_day": {
        "label": "Daily shift cap",
        "help": (
            "Refuse an assignment that would put a volunteer over this many "
            "shifts on the same day."
        ),
        "inputs": {
            "max": {"label": "Shifts per volunteer per day", "min": 1},
        },
        "default": {"max": 1},
    },
    "min_rest_hours": {
        "label": "Minimum rest between shifts",
        "help": (
            "Require at least this many hours between the end of one shift and "
            "the start of the next, per volunteer. Hard constraint."
        ),
        "inputs": {
            "hours": {"label": "Rest hours required", "min": 0},
        },
        "default": {"hours": 8},
    },
    "max_shifts_per_festival": {
        "label": "Festival shift cap",
        "help": (
            "Ceiling on total shifts per volunteer across the whole festival. "
            "Hard constraint. Overridden downward by the per-application cap."
        ),
        "inputs": {
            "max": {"label": "Shifts per volunteer per festival", "min": 1},
        },
        "default": {"max": 6},
    },
    "fair_share_tolerance": {
        "label": "Fair-share tolerance",
        "help": (
            "How far above the mean load (in percent) a volunteer may be pushed "
            "before the solver treats it as a penalty. Soft constraint."
        ),
        "inputs": {
            "percent": {"label": "Tolerance percentage above mean", "min": 0},
        },
        "default": {"percent": 25},
    },
}


def _require_organizer(user: User, series: FestivalSeries) -> None:
    if series.organizer_id != user.pk:
        raise ValidationError({"series": _("You do not own this festival series.")})


def _clean_value(key: str, value: dict) -> dict:
    inputs = RULES[key]["inputs"]
    if not isinstance(value, dict) or set(value) != set(inputs):
        expected = ", ".join(sorted(inputs))
        raise ValidationError({"value": f"'{key}' expects exactly: {expected}."})
    cleaned = {}
    for name, spec in inputs.items():
        raw = value[name]
        # bool is an int subclass — reject it explicitly.
        if isinstance(raw, bool) or not isinstance(raw, int):
            raise ValidationError({"value": f"'{name}' must be a whole number."})
        if raw < spec["min"]:
            raise ValidationError(
                {"value": f"'{name}' must be at least {spec['min']}."}
            )
        cleaned[name] = raw
    return cleaned


def _as_dict(key: str, rule: SeriesRule | None) -> dict:
    spec = RULES[key]
    return {
        "key": key,
        "label": spec["label"],
        "help": spec["help"],
        "inputs": spec["inputs"],
        "enabled": rule.enabled if rule else False,
        "value": (rule.value if rule else None) or spec["default"],
    }


def list_rules(user: User, series: FestivalSeries) -> list[dict]:
    """Every known rule, whether configured or not, so the UI can render all toggles."""
    _require_organizer(user, series)
    stored = {r.key: r for r in SeriesRule.objects.filter(series=series)}
    return [_as_dict(key, stored.get(key)) for key in RULES]


def set_rule(
    user: User, series: FestivalSeries, key: str, enabled: bool, value: dict
) -> dict:
    _require_organizer(user, series)
    if key not in RULES:
        raise ValidationError({"key": f"Unknown rule '{key}'."})
    cleaned = _clean_value(key, value)
    state = "on" if enabled else "off"
    with journal(user, f"Turned {state} the rule {RULES[key]['label']}", series=series):
        rule, _ = SeriesRule.objects.update_or_create(
            series=series, key=key, defaults={"enabled": enabled, "value": cleaned}
        )
    return _as_dict(key, rule)


def rule_value(series_id: int | None, key: str) -> dict | None:
    """Configured value, or None when the rule is unset or switched off."""
    if series_id is None:
        return None
    rule = SeriesRule.objects.filter(series_id=series_id, key=key, enabled=True).first()
    return rule.value if rule else None
