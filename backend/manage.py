#!/usr/bin/env python
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent / "src"))


def main():
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "crewlybase.settings")
    os.environ.setdefault("DJANGO_CONFIGURATION", "Prod")
    from configurations.management import execute_from_command_line

    execute_from_command_line(sys.argv)


if __name__ == "__main__":
    main()
