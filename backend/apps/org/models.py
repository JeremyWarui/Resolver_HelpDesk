"""
Structure only: no row here points at a user.

Campus is the whole tree: there is one department and one Maintenance section
per campus, so neither has a table.
"""

from django.db import models
from django.db.models import Case, CharField, F, Value, When
from django.db.models.functions import Concat

# Between a problem and its item wherever a job's issue is named: "Loose · Door handle".
LABEL_SEP = " · "


def problem_label(path="service_item"):
    """A problem's label as a database expression, from the model at the end of `path`.

    `ServiceItem.label` in SQL, for grouping and searching; an issue from before the catalogue has no item.
    """
    name, item = F(f"{path}__name"), F(f"{path}__item__name")
    return Case(
        When(**{f"{path}__item__isnull": True}, then=name),
        default=Concat(name, Value(LABEL_SEP), item, output_field=CharField()),
        output_field=CharField(),
    )


class Campus(models.Model):
    """The unit every scope rule is drawn on."""

    name = models.CharField(max_length=200, unique=True)
    code = models.CharField(max_length=10, unique=True)  # e.g. "NRB", "MSA"
    location = models.CharField(max_length=200, blank=True)

    class Meta:
        app_label = "org"
        ordering = ["name"]
        verbose_name_plural = "Campuses"

    def __str__(self):
        return f"{self.code}: {self.name}"


class Trade(models.Model):
    """Carpentry, Masonry, Painting, Plumbing, Electrical.

    Global: all five run at every campus.
    """

    name = models.CharField(max_length=100, unique=True)
    code = models.CharField(max_length=20, unique=True)
    is_active = models.BooleanField(default=True)

    class Meta:
        app_label = "org"
        ordering = ["name"]

    def __str__(self):
        return f"{self.code}: {self.name}"


class Item(models.Model):
    """A thing that breaks ("Hand wash basin"), with the problems it has under it.

    Its kind of work routes every problem under it, and `facility_types` is
    where it is offered: a requester at a hostel never sees a pump's problems.
    """

    trade = models.ForeignKey(Trade, on_delete=models.PROTECT, related_name="catalogue_items")
    name = models.CharField(max_length=200)
    facility_types = models.ManyToManyField("facilities.FacilityType", related_name="catalogue_items", blank=True)

    class Meta:
        app_label = "org"
        ordering = ["trade", "name"]
        constraints = [models.UniqueConstraint(fields=["trade", "name"], name="unique_catalogue_item_per_trade")]

    def __str__(self):
        return f"{self.trade.name} → {self.name}"

    @property
    def asks_description(self):
        """An "Other ..." item: a problem under it asks the requester to say what is wrong."""
        return self.name.lower().startswith("other")


class ServiceItem(models.Model):
    """A problem ("Tap dripping"), the only routing decision a requester makes.

    Trade is derived from it server-side, campus from the requester. One under
    an `item` comes from the catalogue; one without is an issue from before it,
    kept for the jobs raised against it.
    """

    trade = models.ForeignKey(
        Trade,
        on_delete=models.CASCADE,
        related_name="service_items",
    )
    name = models.CharField(max_length=200)
    is_active = models.BooleanField(default=True)
    # The priority a new job on it opens at; the HOS can change a job's own. Empty is the lowest.
    default_priority = models.ForeignKey(
        "sla.Priority",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="+",
    )
    item = models.ForeignKey(Item, null=True, blank=True, on_delete=models.PROTECT, related_name="problems")
    # A job on it is marked Urgent and its section head told at once; the requester never sets this.
    urgent = models.BooleanField(default=False)
    # An "Other ..." problem: the requester must say what is wrong.
    asks_description = models.BooleanField(default=False)
    # The catalogue CSV's code ("PLUMB-01-02"), which a re-import matches on; empty for one the admin added.
    code = models.CharField(max_length=40, null=True, blank=True)
    # The last catalogue file left it out; only the import that first does so turns it off.
    unlisted = models.BooleanField(default=False)
    # Turned off by that import, not the admin; the file listing it again turns it back on.
    dropped = models.BooleanField(default=False)

    def stays_in_its_trade(self, trade_id):
        """True when a move to `trade_id` is refused: jobs keep the kind of work they were raised under."""
        return trade_id != self.trade_id and self.tickets.exists()

    @property
    def label(self):
        """What a job's issue is called everywhere: "Loose · Door handle", since problem names repeat across items."""
        return f"{self.name}{LABEL_SEP}{self.item.name}" if self.item_id else self.name

    class Meta:
        app_label = "org"
        ordering = ["trade", "name"]
        constraints = [
            # Problems repeat across items ("Leaking"), so a catalogue problem is unique within its item.
            models.UniqueConstraint(
                fields=["item", "name"], condition=models.Q(item__isnull=False), name="unique_problem_per_item",
            ),
            models.UniqueConstraint(
                fields=["trade", "name"], condition=models.Q(item__isnull=True), name="unique_service_item_per_trade",
            ),
            models.UniqueConstraint(fields=["code"], condition=models.Q(code__isnull=False), name="unique_problem_code"),
        ]

    def __str__(self):
        return f"{self.trade.name} → {self.name}"
