from django.core.exceptions import ValidationError
from ninja import Router

from crewlybase.apps.accounts.auth import BearerAuth
from crewlybase.apps.accounts.schemas import LoginIn, RegisterIn, TokenOut, UserOut
from crewlybase.apps.accounts.services import (
    authenticate_user,
    get_token,
    register_user,
    revoke_token,
)

router = Router(tags=["auth"])


@router.post("/register", response={201: UserOut, 409: dict, 422: dict})
def register(request, payload: RegisterIn):
    try:
        user = register_user(
            email=payload.email,
            password=payload.password,
            first_name=payload.first_name,
            last_name=payload.last_name,
            birth_date=payload.birth_date,
            location=payload.location,
        )
        return 201, UserOut.from_user(user)
    except ValidationError as e:
        messages = e.message_dict
        if "email" in messages:
            return 409, {"detail": messages["email"][0]}
        flat = " ".join(msg for msgs in messages.values() for msg in msgs)
        return 422, {"detail": flat}


@router.post("/login", response={200: TokenOut, 401: dict})
def login(request, payload: LoginIn):
    user = authenticate_user(payload.email, payload.password)
    if user is None:
        return 401, {"detail": "Invalid email or password."}
    token = get_token(user)
    return 200, TokenOut(token=str(token.token))


@router.post("/logout", auth=BearerAuth(), response={204: None, 401: dict})
def logout(request):
    revoke_token(request.auth)
    return 204, None


@router.get("/me", auth=BearerAuth(), response={200: UserOut})
def me(request):
    return 200, UserOut.from_user(request.auth)
