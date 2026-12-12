"""
Structure and reference data: campuses, trades and their catalogue, the
facility register and the priority levels. No row here points at a user.

Campus is the whole tree: there is one department and one Maintenance section
per campus, so neither has a table.
"""

from datetime import timedelta

from django.core.validators import MinValueValidator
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


# ── Priorities ──────────────────────────────────────────────────────────────

# The four levels the system ships with, in rank order, as
# (name, rank, response, resolution, escalate_to_hos, escalate_to_hod) minutes.
# Both `seed` and the test factories create their rows from this one table.
PRIORITY_LEVELS = [
    ("Low", 1, 480, 4320, 2880, 5760),  # 8h response, 3d resolution
    ("Medium", 2, 240, 1440, 720, 1440),  # 4h response, 1d resolution
    ("High", 3, 60, 480, 240, 480),  # 1h response, 8h resolution
    ("Critical", 4, 30, 120, 60, 120),  # 30m response, 2h resolution
]

def ensure_priorities():
    """Create any PRIORITY_LEVELS row missing; returns every level, keyed by name."""
    priorities = {}
    for name, rank, response, resolution, hos_after, hod_after in PRIORITY_LEVELS:
        defaults = {
            "name": name,
            "response_minutes": response,
            "resolution_minutes": resolution,
            "escalate_to_hos_minutes": hos_after,
            "escalate_to_hod_minutes": hod_after,
        }
        priorities[name], _ = Priority.objects.get_or_create(rank=rank, defaults=defaults)
    return priorities


class Priority(models.Model):
    """A named priority level with its SLA targets and escalation thresholds.

    A ticket opens at its issue's default priority, or the lowest rank when the issue sets none; the HOS sets
    the real one on assigning it.
    """

    # Unique because the trail records a priority change by name
    # (`TicketLog.from_value`), and two rows called "High" make it unreadable.
    name = models.CharField(max_length=80, unique=True)
    rank = models.PositiveIntegerField(unique=True)  # 1 = lowest, and the default
    # A zero-minute target is a ticket born overdue, so every window is >= 1.
    response_minutes = models.PositiveIntegerField(validators=[MinValueValidator(1)])
    resolution_minutes = models.PositiveIntegerField(validators=[MinValueValidator(1)])
    escalate_to_hos_minutes = models.PositiveIntegerField(
        validators=[MinValueValidator(1)]
    )
    escalate_to_hod_minutes = models.PositiveIntegerField(
        validators=[MinValueValidator(1)]
    )

    class Meta:
        app_label = "org"
        ordering = ["rank"]
        verbose_name_plural = "Priorities"

    def __str__(self):
        return f"{self.name} (rank {self.rank})"

    def due_dates(self, start):
        """Return (response_due_at, resolution_due_at) measured from `start`.

        Called at ticket creation, again on reopen, which restarts the clock,
        and on a priority change, which measures from `clock_started_at` so time
        already spent waiting is not handed back.
        """
        return (
            start + timedelta(minutes=self.response_minutes),
            start + timedelta(minutes=self.resolution_minutes),
        )

    @classmethod
    def default(cls):
        """The lowest rank: what a job opens at when its issue names no default. Raises if no priorities are seeded."""
        priority = cls.objects.order_by("rank").first()
        if priority is None:
            raise RuntimeError(
                "No Priority rows exist — seed the SLA reference data first."
            )
        return priority


# ── Facilities ──────────────────────────────────────────────────────────────

# The facility types the system ships with, as code -> display name. Both
# `seed` and the test factories create their rows from this one table.
FACILITY_TYPES = {
    "office_block": "Office Block",
    "hostel": "Hostel",
    "building": "Building",
    "residential": "Staff Quarters",
    "equipment": "Equipment",
    "grounds": "Grounds / Field",
}


def ensure_facility_types():
    """Create any FACILITY_TYPES row missing; returns every type, keyed by code."""
    return {
        code: FacilityType.objects.get_or_create(code=code, defaults={"name": name})[0]
        for code, name in FACILITY_TYPES.items()
    }


class FacilityType(models.Model):
    """A kind of facility, used to group the register (e.g. office_block, hostel)."""

    name = models.CharField(max_length=80, unique=True)
    code = models.CharField(max_length=20, unique=True)

    class Meta:
        app_label = "org"
        ordering = ["name"]

    def __str__(self):
        return self.name


class Facility(models.Model):
    """A physical building or place on a campus; drives the location dropdown."""

    campus = models.ForeignKey(
        Campus,
        on_delete=models.CASCADE,
        related_name="facilities",
    )
    facility_type = models.ForeignKey(
        FacilityType,
        on_delete=models.PROTECT,
        related_name="facilities",
    )
    name = models.CharField(max_length=160)
    # A word on where or what it is, shown under the name when picking it: "Block C", "120 rooms".
    detail = models.CharField(max_length=80, blank=True)

    class Meta:
        app_label = "org"
        ordering = ["campus", "name"]
        verbose_name_plural = "Facilities"
        constraints = [
            # (campus, name) is the natural key: every campus has an
            # "Administration Block".
            models.UniqueConstraint(
                fields=["campus", "name"], name="unique_facility_per_campus"
            ),
        ]

    def __str__(self):
        return f"{self.campus} – {self.name}"


# ── Trades and the catalogue ────────────────────────────────────────────────

class Trade(models.Model):
    """Carpentry, Masonry, Painting, Plumbing, Electrical.

    Global: all five run at every campus.
    """

    name = models.CharField(max_length=100, unique=True)
    code = models.CharField(max_length=20, unique=True)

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
    facility_types = models.ManyToManyField("FacilityType", related_name="catalogue_items", blank=True)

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
        Priority,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="+",
    )
    item = models.ForeignKey(Item, null=True, blank=True, on_delete=models.PROTECT, related_name="problems")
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
    def asks_description(self):
        """A problem under an "Other ..." item: the requester must say what is wrong."""
        return self.item is not None and self.item.asks_description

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
