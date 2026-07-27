from django.contrib.auth import authenticate
from django.contrib.auth.models import User
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.db import transaction

from crewlybase.apps.accounts.models import Account, Token


def register_user(
    email: str,
    password: str,
    first_name: str,
    last_name: str,
    birth_date,
    location: str,
) -> User:
    if User.objects.filter(email=email).exists():
        raise ValidationError({"email": "A user with this email already exists."})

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
