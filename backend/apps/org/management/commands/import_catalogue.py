"""manage.py import_catalogue [path]: the issue catalogue from its CSV, as the admin's Import does."""

from pathlib import Path

from django.core.management.base import BaseCommand, CommandError

from apps.org.catalogue import CatalogueError, import_csv

# The catalogue the maintenance team supplied, kept with the code.
DEFAULT = Path(__file__).resolve().parents[2] / "data" / "issue_catalogue.csv"


class Command(BaseCommand):
    help = "Import the issue catalogue from a CSV: kind of work, item, problem, shown in."

    def add_arguments(self, parser):
        parser.add_argument("path", nargs="?", default=str(DEFAULT))

    def handle(self, *args, path, **options):
        try:
            report = import_csv(Path(path).read_text(encoding="utf-8-sig"))
        except (OSError, CatalogueError) as error:
            raise CommandError(str(error)) from error
        self.stdout.write(
            f"{report['items_added']} items and {report['problems_added']} problems added, "
            f"{report['problems_matched']} already there, {report['retired']} older issues turned off."
        )
