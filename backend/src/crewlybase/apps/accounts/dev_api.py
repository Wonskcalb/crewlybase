from django.contrib.auth.models import User
from ninja import Router, Schema

from crewlybase.apps.accounts.models import Token

router = Router(tags=["dev"])


class DevUserOut(Schema):
    id: int
    email: str
    first_name: str
    last_name: str


@router.get("/users", response=list[DevUserOut])
def list_users(request):
    return list(
        User.objects.order_by("email").values("id", "email", "first_name", "last_name")
    )


@router.post("/impersonate/{user_id}", response={200: dict, 404: dict})
def impersonate(request, user_id: int):
    try:
        user = User.objects.get(pk=user_id)
    except User.DoesNotExist:
        return 404, {"detail": "User not found."}
    Token.objects.filter(user=user).delete()
    token = Token.objects.create(user=user)
    return 200, {"token": str(token.token)}
