import os

os.environ.setdefault("DJANGO_CONFIGURATION", "Dev")
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "crewlybase.settings")

from configurations import importer  # noqa: E402

importer.install()
