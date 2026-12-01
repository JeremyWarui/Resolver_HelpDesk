"""
The issue catalogue's import: a CSV of kind of work, item, problem and where
it is shown, as the maintenance team keeps it.

A row matches on its kind of work, item and problem, read without case or
spacing. A new row adds the item and the problem; an item already there keeps
where it is shown, as the admin may have set it; nothing is ever deleted. Codes and notes are not imported, though
a note that says a problem is a safety risk marks it Urgent when it is added.
Issues from before the catalogue (no item) are turned off, and the jobs raised
against them keep them.
"""

import csv
import io

from django.db import transaction

from apps.facilities.models import FacilityType
from apps.org.models import Item, ServiceItem, Trade

# "Shown in", as the CSV writes it, to the facility type's code.
SHOWN_IN = {
    "hostel": "hostel",
    "office block": "office_block",
    "building": "building",
    "staff quarters": "residential",
    "equipment": "equipment",
    "grounds": "grounds",
}
COLUMNS = ("trade", "item", "problem", "shown_in")
# A note with this marks a new problem Urgent, as the team flags it for the HOS to raise.
URGENT_NOTE = "safety risk"


class CatalogueError(ValueError):
    """The file cannot be imported as it is; the message says which row and why."""


def _key(text: str) -> str:
    return " ".join(text.lower().split())


def _rows(text: str) -> list:
    reader = csv.DictReader(io.StringIO(text))
    missing = [c for c in COLUMNS if c not in (reader.fieldnames or [])]
    if missing:
        raise CatalogueError(f"The file has no {', '.join(missing)} column.")
    rows = []
    for n, row in enumerate(reader, start=2):
        values = {c: " ".join((row.get(c) or "").split()) for c in COLUMNS}
        if not all(values[c] for c in ("trade", "item", "problem")):
            raise CatalogueError(f"Row {n} needs a kind of work, an item and a problem.")
        shown = [_key(s) for s in values["shown_in"].split(",") if s.strip()]
        unknown = [s for s in shown if s not in SHOWN_IN]
        if unknown:
            raise CatalogueError(f"Row {n} is shown in {', '.join(unknown)}, which is not a facility type.")
        rows.append(values | {"shown": [SHOWN_IN[s] for s in shown], "urgent": URGENT_NOTE in _key(row.get("notes") or ""), "row": n})
    return rows


def import_csv(text: str) -> dict:
    """Import the catalogue from CSV text, all or nothing.

    Returns how many items and problems were added, how many rows matched a problem already there, and how many
    issues from before the catalogue were turned off.
    """
    rows = _rows(text)
    trades = {_key(t.name): t for t in Trade.objects.all()}
    types = {t.code: t for t in FacilityType.objects.all()}
    shown_by_item = {}
    for row in rows:
        first = shown_by_item.setdefault((_key(row["trade"]), _key(row["item"])), row)
        if set(first["shown"]) != set(row["shown"]):
            raise CatalogueError(
                f"Row {row['row']} shows {row['item']} somewhere other than row {first['row']} does; an item is shown in one set of places."
            )
        if _key(row["trade"]) not in trades:
            raise CatalogueError(f"Row {row['row']}'s kind of work, {row['trade']}, is not one Resolver has.")
        missing = [code for code in row["shown"] if code not in types]
        if missing:
            raise CatalogueError(f"Row {row['row']} is shown at a facility type Resolver has not set up: {', '.join(missing)}.")

    report = {"items_added": 0, "problems_added": 0, "problems_matched": 0, "retired": 0}
    with transaction.atomic():
        items = {(i.trade_id, _key(i.name)): i for i in Item.objects.all()}
        problems = {(p.item_id, _key(p.name)): p for p in ServiceItem.objects.filter(item__isnull=False)}
        for row in rows:
            trade = trades[_key(row["trade"])]
            item = items.get((trade.pk, _key(row["item"])))
            if item is None:
                item = items[(trade.pk, _key(row["item"]))] = Item.objects.create(trade=trade, name=row["item"])
                item.facility_types.set([types[code] for code in row["shown"]])
                report["items_added"] += 1
            problem = problems.get((item.pk, _key(row["problem"])))
            if problem is None:
                problems[(item.pk, _key(row["problem"]))] = ServiceItem.objects.create(
                    trade=trade, item=item, name=row["problem"], urgent=row["urgent"],
                    asks_description=_key(row["item"]).startswith("other"),
                )
                report["problems_added"] += 1
            else:
                report["problems_matched"] += 1
        report["retired"] = ServiceItem.objects.filter(item__isnull=True, is_active=True).update(is_active=False)
    return report
