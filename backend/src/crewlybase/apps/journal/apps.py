from django.apps import AppConfig


class JournalConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "crewlybase.apps.journal"

    def ready(self):
        from crewlybase.apps.journal import services  # noqa: F401  — connects signals
