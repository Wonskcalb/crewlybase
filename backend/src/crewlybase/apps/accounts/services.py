import base64
import json
from datetime import date, timedelta

import altcha
from django.conf import settings
from django.contrib.auth import authenticate
from django.contrib.auth.models import User
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.utils import timezone as dj_tz
from django.utils.translation import gettext_lazy as _

from crewlybase.apps.accounts.models import Account, SolvedCaptcha, Token


def create_captcha_challenge() -> dict:
    challenge = altcha.create_challenge_v1(
        hmac_key=settings.ALTCHA_HMAC_KEY,
        max_number=settings.ALTCHA_MAX_NUMBER,
        expires=dj_tz.now() + timedelta(minutes=settings.ALTCHA_EXPIRY_MINUTES),
    )
    return {
        "algorithm": challenge.algorithm,
        "challenge": challenge.challenge,
        "maxnumber": challenge.max_number,
        "salt": challenge.salt,
        "signature": challenge.signature,
    }


def verify_captcha(payload: str) -> None:
    ok, _err = altcha.verify_solution_v1(
        payload, settings.ALTCHA_HMAC_KEY, check_expires=True
    )
    if not ok:
        raise ValidationError({"captcha": _("Captcha verification failed.")})

    try:
        challenge = json.loads(base64.b64decode(payload))["challenge"]
    except (ValueError, KeyError, TypeError) as exc:
        raise ValidationError({"captcha": _("Captcha verification failed.")}) from exc

    # Atomic anti-replay: the unique constraint rejects a re-spent challenge.
    # The savepoint keeps the IntegrityError from poisoning an outer transaction.
    try:
        with transaction.atomic():
            SolvedCaptcha.objects.create(challenge=challenge)
    except IntegrityError as exc:
        raise ValidationError({"captcha": _("Captcha already used.")}) from exc

    # Opportunistic cleanup: rows past double the expiry can't be replayed
    # (verify_solution already rejects them as expired), so drop them.
    cutoff = dj_tz.now() - timedelta(minutes=settings.ALTCHA_EXPIRY_MINUTES * 2)
    SolvedCaptcha.objects.filter(created_at__lt=cutoff).delete()


def _validate_age(birth_date: date) -> None:
    today = dj_tz.now().date()
    age = (
        today.year
        - birth_date.year
        - ((today.month, today.day) < (birth_date.month, birth_date.day))
    )
    if age < 18:
        raise ValidationError({"birth_date": _("You must be at least 18 years old.")})


def register_user(
    email: str,
    password: str,
    first_name: str,
    last_name: str,
    birth_date: date,
    location: str,
    captcha: str,
) -> User:
    verify_captcha(captcha)

    if User.objects.filter(email=email).exists():
        raise ValidationError({"email": _("A user with this email already exists.")})

    _validate_age(birth_date)
    validate_password(password)

    with transaction.atomic():
        user = User.objects.create_user(
            username=email,
            email=email,
            password=password,
            first_name=first_name,
            last_name=last_name,
        )
        Account.objects.create(user=user, birth_date=birth_date, location=location)

    return user


def authenticate_user(email: str, password: str) -> User | None:
    return authenticate(username=email, password=password)


def get_token(user: User) -> Token:
    Token.objects.filter(user=user).delete()
    return Token.objects.create(user=user)


def revoke_token(user: User) -> None:
    Token.objects.filter(user=user).delete()


def update_account(
    user: User,
    first_name: str | None = None,
    last_name: str | None = None,
    birth_date: date | None = None,
    location: str | None = None,
    language: str | None = None,
    theme: str | None = None,
) -> User:
    if birth_date is not None:
        _validate_age(birth_date)
    if language is not None and language not in dict(Account.LANGUAGE_CHOICES):
        raise ValidationError({"language": _("Unsupported language.")})
    if theme is not None and theme not in dict(Account.THEME_CHOICES):
        raise ValidationError({"theme": _("Unsupported theme.")})

    user_fields = []
    if first_name is not None:
        user.first_name = first_name
        user_fields.append("first_name")
    if last_name is not None:
        user.last_name = last_name
        user_fields.append("last_name")
    if user_fields:
        user.save(update_fields=user_fields)

    account_fields = []
    if birth_date is not None:
        user.account.birth_date = birth_date
        account_fields.append("birth_date")
    if location is not None:
        user.account.location = location
        account_fields.append("location")
    if language is not None:
        user.account.language = language
        account_fields.append("language")
    if theme is not None:
        user.account.theme = theme
        account_fields.append("theme")
    if account_fields:
        user.account.save(update_fields=account_fields)

    return user


def update_email(user: User, email: str, current_password: str) -> User:
    if not user.check_password(current_password):
        raise ValidationError({"current_password": _("Incorrect password.")})
    if User.objects.filter(email=email).exclude(pk=user.pk).exists():
        raise ValidationError({"email": _("This email is already in use.")})
    user.email = email
    user.username = email
    user.save(update_fields=["email", "username"])
    return user


def update_password(user: User, current_password: str, new_password: str) -> None:
    if not user.check_password(current_password):
        raise ValidationError({"current_password": _("Incorrect password.")})
    validate_password(new_password, user)
    user.set_password(new_password)
    user.save(update_fields=["password"])
