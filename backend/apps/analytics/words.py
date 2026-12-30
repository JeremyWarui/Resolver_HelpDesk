"""How the reports say a period and a count."""

from django.utils import timezone

from .metrics import REPORT_TZ


def plural(n, word, many=None):
    """'1 ticket', '3 tickets'."""
    return f"{n} {word if n == 1 else many or word + 's'}"


def names(words) -> str:
    """ "A", "A and B", "A, B and C"."""
    return words[0] if len(words) == 1 else ", ".join(words[:-1]) + f" and {words[-1]}"


def is_are(n):
    return "is" if n == 1 else "are"


def period_label(window, years=False) -> str:
    """What the window covers, in Kenyan time, with the years when it spans two, or always with `years`.

    A financial period that has ended is said by its months: "July to September".
    Any other window by its dates: "1 to 30 November".
    """
    period = window.get("period")
    ended = period is not None and window["to"] >= period["to"]
    start = timezone.localtime(period["from"] if ended else window["from"], REPORT_TZ)
    end = timezone.localtime(period["to"] if ended else window["to"], REPORT_TZ)
    start_year = f" {start:%Y}" if start.year != end.year else ""
    end_year = f" {end:%Y}" if years or start_year else ""
    same_month = (start.year, start.month) == (end.year, end.month)

    if ended or window.get("whole_months"):
        first, last = f"{start:%B}{start_year}", f"{end:%B}{end_year}"
        return last if same_month else f"{first} to {last}"
    last = f"{end.day} {end:%B}{end_year}"
    if start.date() == end.date():
        return last
    first = f"{start.day}" if same_month else f"{start.day} {start:%B}{start_year}"
    return f"{first} to {last}"


def compared(window, previous) -> tuple[str, str]:
    """The window's label and the one before's, with their years when they would otherwise read the same."""
    now, before = period_label(window), period_label(previous)
    if now == before:
        return period_label(window, years=True), period_label(previous, years=True)
    return now, before
