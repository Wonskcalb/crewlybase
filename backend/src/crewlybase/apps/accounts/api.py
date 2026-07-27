from django.core.exceptions import ValidationError
from ninja import Router

from crewlybase.apps.accounts.auth import BearerAuth
from crewlybase.apps.accounts.schemas import (
    AccountUpdateIn,
    EmailUpdateIn,
    LoginIn,
    PasswordUpdateIn,
    RegisterIn,
    TokenOut,
    UserOut,
)
from crewlybase.apps.accounts.services import (
    authenticate_user,
    get_token,
    register_user,
    revoke_token,
    update_account,
    update_email,
    update_password,
)

router = Router(tags=["auth"])


def _validation_detail(e: ValidationError) -> str:
    return " ".join(msg for msgs in e.message_dict.values() for msg in msgs)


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
        return 422, {"detail": _validation_detail(e)}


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


@router.patch("/me", auth=BearerAuth(), response={200: UserOut, 422: dict})
def update_me(request, payload: AccountUpdateIn):
    try:
        user = update_account(
            request.auth,
            first_name=payload.first_name,
            last_name=payload.last_name,
            birth_date=payload.birth_date,
            location=payload.location,
        )
        return 200, UserOut.from_user(user)
    except ValidationError as e:
        return 422, {"detail": _validation_detail(e)}


@router.put(
    "/me/email", auth=BearerAuth(), response={200: UserOut, 409: dict, 422: dict}
)
def update_me_email(request, payload: EmailUpdateIn):
    try:
        user = update_email(
            request.auth, email=payload.email, current_password=payload.current_password
        )
        return 200, UserOut.from_user(user)
    except ValidationError as e:
        messages = e.message_dict
        if "email" in messages:
            return 409, {"detail": messages["email"][0]}
        return 422, {"detail": _validation_detail(e)}


@router.put("/me/password", auth=BearerAuth(), response={204: None, 422: dict})
def update_me_password(request, payload: PasswordUpdateIn):
    try:
        update_password(
            request.auth,
            current_password=payload.current_password,
            new_password=payload.new_password,
        )
        return 204, None
    except ValidationError as e:
        return 422, {"detail": _validation_detail(e)}
