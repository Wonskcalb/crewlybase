from datetime import date

from ninja import Schema


class RegisterIn(Schema):
    email: str
    password: str
    first_name: str
    last_name: str
    birth_date: date
    location: str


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

    @staticmethod
    def from_user(user):
        return UserOut(
            id=user.pk,
            email=user.email,
            first_name=user.first_name,
            last_name=user.last_name,
            is_organizer=user.account.is_organizer,
        )
