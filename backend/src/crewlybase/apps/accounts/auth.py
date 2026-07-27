from ninja.security import HttpBearer

from crewlybase.apps.accounts.models import Token


class BearerAuth(HttpBearer):
    def authenticate(self, request, token: str):
        try:
            return Token.objects.select_related("user__account").get(token=token).user
        except (Token.DoesNotExist, ValueError):
            return None
