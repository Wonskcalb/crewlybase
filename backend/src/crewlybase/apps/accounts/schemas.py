from datetime import date

from ninja import Schema


class RegisterIn(Schema):
    email: str
    password: str
    first_name: str
    last_name: str
    birth_date: date
    location: str
    altcha: str


class LoginIn(Schema):
    email: str
    password: str


class TokenOut(Schema):
    token: str


class UserOut(Schema):
    id: int
    email: str
    first_name: str
    last_name: str
    is_organizer: bool
    birth_date: date | None
    location: str
    language: str
    theme: str

    @staticmethod
    def from_user(user):
        return UserOut(
            id=user.pk,
            email=user.email,
            first_name=user.first_name,
            last_name=user.last_name,
            is_organizer=user.account.is_organizer,
            birth_date=user.account.birth_date,
            location=user.account.location,
            language=user.account.language,
            theme=user.account.theme,
        )


class AccountUpdateIn(Schema):
    first_name: str | None = None
    last_name: str | None = None
    birth_date: date | None = None
    location: str | None = None
    language: str | None = None
    theme: str | None = None


class EmailUpdateIn(Schema):
    email: str
    current_password: str


class PasswordUpdateIn(Schema):
    current_password: str
    new_password: str
