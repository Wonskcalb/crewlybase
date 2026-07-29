from datetime import date

from django.contrib.auth import authenticate
from django.contrib.auth.models import User
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils import timezone as dj_tz

from crewlybase.apps.accounts.models import Account, Token


def _validate_age(birth_date: date) -> None:
    today = dj_tz.now().date()
    age = (
        today.year
        - birth_date.year
        - ((today.month, today.day) < (birth_date.month, birth_date.day))
    )
    if age < 18:
        raise ValidationError({"birth_date": "You must be at least 18 years old."})


def register_user(
    email: str,
    password: str,
    first_name: str,
    last_name: str,
    birth_date: date,
    location: str,
) -> User:
    if User.objects.filter(email=email).exists():
        raise ValidationError({"email": "A user with this email already exists."})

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
    first_name: str,
    last_name: str,
    birth_date: date,
    location: str,
) -> User:
    _validate_age(birth_date)
    user.first_name = first_name
    user.last_name = last_name
    user.save(update_fields=["first_name", "last_name"])
    user.account.birth_date = birth_date
    user.account.location = location
    user.account.save(update_fields=["birth_date", "location"])
    return user


def update_email(user: User, email: str, current_password: str) -> User:
    if not user.check_password(current_password):
        raise ValidationError({"current_password": "Incorrect password."})
    if User.objects.filter(email=email).exclude(pk=user.pk).exists():
        raise ValidationError({"email": "This email is already in use."})
    user.email = email
    user.username = email
    user.save(update_fields=["email", "username"])
    return user


def update_password(user: User, current_password: str, new_password: str) -> None:
    if not user.check_password(current_password):
        raise ValidationError({"current_password": "Incorrect password."})
    validate_password(new_password, user)
    user.set_password(new_password)
    user.save(update_fields=["password"])
