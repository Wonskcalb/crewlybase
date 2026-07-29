import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


def backfill_series(apps, schema_editor):
    Festival = apps.get_model("festivals", "Festival")
    FestivalSeries = apps.get_model("festivals", "FestivalSeries")
    for festival in Festival.objects.filter(series__isnull=True).select_related(
        "organizer"
    ):
        series = FestivalSeries.objects.create(
            name=festival.name,
            organizer=festival.organizer,
        )
        festival.series = series
        festival.save(update_fields=["series"])


class Migration(migrations.Migration):
    dependencies = [
        ("festivals", "0007_add_series_unique_constraint"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.RunPython(backfill_series, migrations.RunPython.noop),
        migrations.AlterField(
            model_name="festival",
            name="series",
            field=models.ForeignKey(
                on_delete=django.db.models.deletion.CASCADE,
                related_name="editions",
                to="festivals.festivalseries",
            ),
        ),
        migrations.RemoveField(
            model_name="festival",
            name="organizer",
        ),
    ]
