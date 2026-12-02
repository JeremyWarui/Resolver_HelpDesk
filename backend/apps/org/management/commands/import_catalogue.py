"""manage.py import_catalogue [path]: the issue catalogue from its CSV, as the admin's Import does."""

from pathlib import Path

from django.core.management.base import BaseCommand, CommandError

from apps.org.catalogue import CatalogueError, import_csv

# The catalogue the maintenance team supplied, kept with the code.
DEFAULT = Path(__file__).resolve().parents[2] / "data" / "issue_catalogue.csv"


class Command(BaseCommand):
    help = "Bring the issue catalogue in line with its CSV: code, kind of work, item, problem, shown in."

    def add_arguments(self, parser):
        parser.add_argument("path", nargs="?", default=str(DEFAULT))

    def handle(self, *args, path, **options):
        try:
            report = import_csv(Path(path).read_text(encoding="utf-8-sig"))
        except UnicodeDecodeError as error:
            raise CommandError("The file is not a CSV saved as UTF-8.") from error
        except (OSError, CatalogueError) as error:
            raise CommandError(str(error)) from error
        self.stdout.write(
            f"{report['items_added']} items and {report['problems_added']} problems added, "
            f"{report['problems_updated']} changed to match the file, {report['problems_matched']} already matched, "
            f"{report['dropped']} the file left out turned off, {report['retired']} older issues turned off."
        )
