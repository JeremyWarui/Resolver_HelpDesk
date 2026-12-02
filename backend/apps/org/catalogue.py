"""
The issue catalogue's import: a CSV of code, kind of work, item, problem and
where it is shown, as the maintenance team keeps it. The file is the master.

A row matches the problem with its code, or else one under the same item and
name that has no code or a code the file no longer lists, which then takes the
row's code. A match takes the row's name and item; every item in the file is
shown where the file says. The import that first leaves out a problem turns it
off, and the file listing it again turns it back on. Otherwise on or off,
Urgent and the default priority stay as the admin set them, and a problem the
admin added (no code) is left alone. A note that says a problem is a safety
risk marks it Urgent when it is added. Issues from before the catalogue (no
item) are turned off, and the jobs raised against them keep them.
"""

import csv
import io
import uuid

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
COLUMNS = ("code", "trade", "item", "problem", "shown_in")
# What each column may hold, as the database stores it.
LONGEST = {
    "code": ServiceItem._meta.get_field("code").max_length,
    "item": Item._meta.get_field("name").max_length,
    "problem": ServiceItem._meta.get_field("name").max_length,
}
# A note with this marks a new problem Urgent, as the team flags it for the HOS to raise.
URGENT_NOTE = "safety risk"


class CatalogueError(ValueError):
    """The file cannot be imported as it is; the message says which row and why."""


def _key(text: str) -> str:
    return " ".join(text.lower().split())


def _rows(text: str) -> list:
    if "\x00" in text:
        row = text.count("\n", 0, text.index("\x00")) + 1
        raise CatalogueError(f"Row {row} holds a character a CSV cannot: save the file again as CSV (UTF-8).")
    reader = csv.DictReader(io.StringIO(text))
    try:
        missing = [c for c in COLUMNS if c not in (reader.fieldnames or [])]
        if missing:
            raise CatalogueError(f"The file has no {', '.join(missing)} column.")
        rows = [_row(n, row) for n, row in enumerate(reader, start=2)]
    except csv.Error as error:
        # The reader counts the lines it has finished, so the one it stopped on is the next.
        raise CatalogueError(f"Row {reader.line_num + 1} cannot be read as CSV: {error}.") from error
    if not rows:
        raise CatalogueError("The file lists no problems.")
    return rows


def _row(n: int, row: dict) -> dict:
    values = {c: " ".join((row.get(c) or "").split()) for c in COLUMNS}
    if not all(values[c] for c in ("code", "trade", "item", "problem")):
        raise CatalogueError(f"Row {n} needs a code, a kind of work, an item and a problem.")
    for column, longest in LONGEST.items():
        if len(values[column]) > longest:
            raise CatalogueError(f"Row {n}'s {column} is longer than {longest} characters.")
    shown = [_key(s) for s in values["shown_in"].split(",") if s.strip()]
    if not shown:
        raise CatalogueError(f"Row {n} needs where the item is shown.")
    unknown = [s for s in shown if s not in SHOWN_IN]
    if unknown:
        raise CatalogueError(f"Row {n} is shown in {', '.join(unknown)}, which is not a facility type.")
    return values | {"shown": [SHOWN_IN[s] for s in shown], "urgent": URGENT_NOTE in _key(row.get("notes") or ""), "row": n}


def import_csv(text: str) -> dict:
    """Bring the catalogue in line with CSV text, all or nothing.

    Returns how many items and problems were added, how many problems were changed to match the file and how many
    already did, how many the file left out were turned off, and how many issues from before the catalogue were.
    """
    rows = _rows(text)
    trades = {_key(t.name): t for t in Trade.objects.all()}
    types = {t.code: t for t in FacilityType.objects.all()}
    first_of = {}
    for row in rows:
        for what, key in (("code", _key(row["code"])), ("problem", (_key(row["trade"]), _key(row["item"]), _key(row["problem"])))):
            first = first_of.setdefault((what, key), row)
            if first is not row:
                said = f"the code {row['code']}" if what == "code" else f"{row['item']}: {row['problem']}"
                raise CatalogueError(f"Row {row['row']} has {said}, which row {first['row']} has already.")
        first = first_of.setdefault(("item", _key(row["trade"]), _key(row["item"])), row)
        if set(first["shown"]) != set(row["shown"]):
            raise CatalogueError(
                f"Row {row['row']} shows {row['item']} somewhere other than row {first['row']} does; an item is shown in one set of places."
            )
        if _key(row["trade"]) not in trades:
            raise CatalogueError(f"Row {row['row']}'s kind of work, {row['trade']}, is not one Resolver has.")
        missing = [code for code in row["shown"] if code not in types]
        if missing:
            raise CatalogueError(f"Row {row['row']} is shown at a facility type Resolver has not set up: {', '.join(missing)}.")

    report = {"items_added": 0, "problems_added": 0, "problems_updated": 0, "problems_matched": 0, "dropped": 0, "retired": 0}
    with transaction.atomic():
        # One import at a time: a second waits here rather than adding the same codes alongside. No key update,
        # so a job raised meanwhile, which only checks its trade exists, does not wait for the import.
        list(Trade.objects.select_for_update(no_key=True).order_by("pk"))
        items = {(i.trade_id, _key(i.name)): i for i in Item.objects.all()}
        catalogue = list(ServiceItem.objects.filter(item__isnull=False).select_related("item"))
        listed = {_key(r["code"]) for r in rows}
        coded = {_key(p.code): p for p in catalogue if p.code and _key(p.code) in listed}
        # A problem with no code, or one the file now numbers differently, is found by its item and name.
        free = {(p.item_id, _key(p.name)): p for p in catalogue if not p.code or _key(p.code) not in listed}

        plan, shown_set = [], set()
        for row in rows:
            trade = trades[_key(row["trade"])]
            item = items.get((trade.pk, _key(row["item"])))
            if item is None:
                item = items[(trade.pk, _key(row["item"]))] = Item.objects.create(trade=trade, name=row["item"])
                report["items_added"] += 1
            if item.pk not in shown_set:
                shown_set.add(item.pk)
                item.facility_types.set([types[code] for code in row["shown"]])
            problem = coded.get(_key(row["code"])) or free.pop((item.pk, _key(row["problem"])), None)
            if problem is not None and problem.trade_id != trade.pk and problem.tickets.exists():
                # Jobs keep the kind of work they were raised under, so a used problem stays in its own.
                raise CatalogueError(
                    f"Row {row['row']} moves {problem.name} to {trade.name}, but jobs have been raised on it under its own kind of work."
                )
            plan.append((row, trade, item, problem))

        # Each item's problem names once the file is applied: the file's, beside those it leaves as they are.
        touched = {problem.pk for *_, problem in plan if problem}
        taken = {(p.item_id, _key(p.name)) for p in catalogue if p.pk not in touched}
        for row, _, item, _ in plan:
            if (item.pk, _key(row["problem"])) in taken:
                raise CatalogueError(f"Row {row['row']} names {row['problem']} under {item.name}, which has a problem of that name already.")

        changes = []
        for row, trade, item, problem in plan:
            asks = _key(row["item"]).startswith("other")
            if problem is None:
                continue
            new = (row["code"], row["problem"], item.pk, trade.pk, asks)
            if (problem.code, problem.name, problem.item_id, problem.trade_id, problem.asks_description) == new and not problem.unlisted:
                report["problems_matched"] += 1
                continue
            changes.append((problem, new))
        # A problem changing its name or item gives up the old one first, so two may swap theirs in one file.
        for problem, (_, name, item_id, *_) in changes:
            if (_key(name), item_id) != (_key(problem.name), problem.item_id):
                problem.name = uuid.uuid4().hex
                problem.save(update_fields=["name"])
        for problem, (code, name, item_id, trade_id, asks) in changes:
            problem.code, problem.name, problem.item_id, problem.trade_id, problem.asks_description = code, name, item_id, trade_id, asks
            if problem.dropped:
                problem.is_active, problem.dropped = True, False
            problem.unlisted = False
            problem.save(update_fields=["code", "name", "item", "trade", "asks_description", "is_active", "dropped", "unlisted"])
            report["problems_updated"] += 1
        for row, trade, item, problem in plan:
            if problem is None:
                ServiceItem.objects.create(
                    trade=trade, item=item, name=row["problem"], code=row["code"], urgent=row["urgent"],
                    asks_description=_key(row["item"]).startswith("other"),
                )
                report["problems_added"] += 1

        # Only the import that first leaves a problem out turns it off; one the admin turns on after stays on.
        left_out = [p for p in catalogue if p.code and p.pk not in touched and not p.unlisted]
        report["dropped"] = ServiceItem.objects.filter(pk__in=[p.pk for p in left_out if p.is_active]).update(is_active=False, dropped=True)
        ServiceItem.objects.filter(pk__in=[p.pk for p in left_out]).update(unlisted=True)
        report["retired"] = ServiceItem.objects.filter(item__isnull=True, is_active=True).update(is_active=False)
    return report
