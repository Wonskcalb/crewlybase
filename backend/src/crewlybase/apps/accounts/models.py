import uuid

from django.contrib.auth.models import User
from django.db import models


class Account(models.Model):
    LANGUAGE_CHOICES = [("en", "English"), ("fr", "Français")]
    THEME_CHOICES = [("DARK", "Dark"), ("LIGHT", "Light"), ("SYSTEM", "System")]

    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name="account")
    is_organizer = models.BooleanField(default=False)
    birth_date = models.DateField(null=True, blank=True)
    location = models.CharField(max_length=200, blank=True, default="")
    language = models.CharField(max_length=5, choices=LANGUAGE_CHOICES, default="en")
    theme = models.CharField(max_length=6, choices=THEME_CHOICES, default="DARK")
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"Account({self.user.email})"


class Token(models.Model):
    token = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.OneToOneField(
        User, on_delete=models.CASCADE, related_name="auth_token"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"Token({self.user.email})"


class SolvedCaptcha(models.Model):
    """One row per consumed Altcha challenge — the unique constraint is the
    anti-replay claim (a solved challenge can only be spent once)."""

    challenge = models.CharField(max_length=128, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"SolvedCaptcha({self.challenge[:12]}…)"
