from django.db import migrations

from crewlybase.apps.applications.models import Application, ApplicationStatus


def disable_for_inactive(apps, schema_editor):
    # Rejected or withdrawn volunteers should not receive announcements.
    for application in Application.objects.all():
        if application.status in (
            ApplicationStatus.REJECTED,
            ApplicationStatus.WITHDRAWN,
        ):
            application.notify_by_email = False
            application.save()


class Migration(migrations.Migration):
    dependencies = [
        ("applications", "0010_application_notify_by_email"),
    ]

    operations = [
        migrations.RunPython(disable_for_inactive),
    ]
