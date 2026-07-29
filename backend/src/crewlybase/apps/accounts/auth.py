from datetime import timedelta

from django.utils import timezone as dj_tz
from ninja.security import HttpBearer

from crewlybase.apps.accounts.models import Token

TOKEN_EXPIRY_DAYS = 7


class BearerAuth(HttpBearer):
    def authenticate(self, request, token: str):
        try:
            t = Token.objects.select_related("user__account").get(token=token)
        except (Token.DoesNotExist, ValueError):
            return None
        if t.created_at < dj_tz.now() - timedelta(days=TOKEN_EXPIRY_DAYS):
            t.delete()
            return None
        return t.user
