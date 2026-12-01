"""
Structure only: no row here points at a user.

Campus is the whole tree: there is one department and one Maintenance section
per campus, so neither has a table.
"""

from django.db import models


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
    # A line the requester sees when picking it.
    hint = models.CharField(max_length=200, blank=True)
    item = models.ForeignKey(Item, null=True, blank=True, on_delete=models.PROTECT, related_name="problems")
    # A job on it is marked Urgent and its section head told at once; the requester never sets this.
    urgent = models.BooleanField(default=False)
    # An "Other ..." problem: the requester must say what is wrong.
    asks_description = models.BooleanField(default=False)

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
        ]

    def __str__(self):
        return f"{self.trade.name} → {self.name}"
