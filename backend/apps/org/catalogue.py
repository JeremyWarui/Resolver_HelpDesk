"""
The issue catalogue's import: a CSV of code, kind of work, item, problem and
where it is shown, as the maintenance team keeps it. The file is the master.

A problem is known by its code, or by its item and name when it has no code or
one the file no longer lists; it then takes the row's code. The import that first leaves one out turns it
off, and the file listing it again turns it back on. Otherwise on or off and
the default priority stay as the admin set them, and a problem the admin added
(no code) is left alone. Issues from before the catalogue (no item) are turned
off, and the jobs raised against them keep them.
"""

import csv
import io
import uuid

from django.db import transaction

from apps.org.models import FACILITY_TYPES, FacilityType, Item, ServiceItem, Trade

# "Shown in", as the CSV writes it, to the facility type's code: its name, lower-cased, or "grounds".
SHOWN_IN = {name.lower(): code for code, name in FACILITY_TYPES.items()} | {"grounds": "grounds"}
COLUMNS = ("code", "trade", "item", "problem", "shown_in")
# What each column may hold, as the database stores it.
LONGEST = {
    "code": ServiceItem._meta.get_field("code").max_length,
    "item": Item._meta.get_field("name").max_length,
    "problem": ServiceItem._meta.get_field("name").max_length,
}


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
    return values | {"shown": [SHOWN_IN[s] for s in shown], "row": n}


def import_csv(text: str) -> dict:
    """Bring the catalogue in line with CSV text, all or nothing.

    Returns a count of each thing it did: items_added, problems_added, problems_updated, problems_matched,
    dropped (left out of the file, so turned off) and retired (from before the catalogue, so turned off).
    """
    rows = _rows(text)
    trades = {_key(t.name): t for t in Trade.objects.all()}
    types = {t.code: t for t in FacilityType.objects.all()}
    _check_rows(rows, trades, types)
    with transaction.atomic():
        # One import at a time: a second waits here rather than adding the same codes alongside. No key update,
        # so a job raised meanwhile, which only checks its trade exists, does not wait for the import.
        list(Trade.objects.select_for_update(no_key=True).order_by("pk"))
        catalogue = list(ServiceItem.objects.filter(item__isnull=False).select_related("item"))
        items_added = _place_items(rows, trades, types)
        _match_problems(rows, catalogue)
        _check_names_are_free(rows, catalogue)
        updated = _update_problems([row for row in rows if row["match"] and _differs(row)])
        added = [row for row in rows if not row["match"]]
        for row in added:
            ServiceItem.objects.create(trade=row["in_trade"], item=row["in_item"], name=row["problem"], code=row["code"])
        return {
            "items_added": items_added,
            "problems_added": len(added),
            "problems_updated": updated,
            "problems_matched": len(rows) - len(added) - updated,
            "dropped": _drop_left_out(rows, catalogue),
            "retired": ServiceItem.objects.filter(item__isnull=True, is_active=True).update(is_active=False),
        }


def _check_rows(rows, trades, types) -> None:
    """Refuse a file that repeats a code or a problem, shows one item in two sets of places, or names a kind of
    work or a facility type Resolver does not have."""
    codes, problems, items = {}, {}, {}
    for row in rows:
        n, item = row["row"], (_key(row["trade"]), _key(row["item"]))
        _refuse_repeat(codes, _key(row["code"]), row, f"the code {row['code']}")
        _refuse_repeat(problems, (item, _key(row["problem"])), row, f"{row['item']}: {row['problem']}")
        first = items.setdefault(item, row)
        if set(first["shown"]) != set(row["shown"]):
            raise CatalogueError(
                f"Row {n} shows {row['item']} somewhere other than row {first['row']} does; an item is shown in one set of places."
            )
        if _key(row["trade"]) not in trades:
            raise CatalogueError(f"Row {n}'s kind of work, {row['trade']}, is not one Resolver has.")
        missing = [code for code in row["shown"] if code not in types]
        if missing:
            raise CatalogueError(f"Row {n} is shown at a facility type Resolver has not set up: {', '.join(missing)}.")


def _refuse_repeat(seen, key, row, what) -> None:
    first = seen.setdefault(key, row)
    if first is not row:
        raise CatalogueError(f"Row {row['row']} has {what}, which row {first['row']} has already.")


def _place_items(rows, trades, types) -> int:
    """Give each row its trade and item (`in_trade`, `in_item`), adding the items that are new, and show every item
    where the file says. Returns how many were added."""
    items = {(i.trade_id, _key(i.name)): i for i in Item.objects.all()}
    before, shown = len(items), set()
    for row in rows:
        trade = trades[_key(row["trade"])]
        key = (trade.pk, _key(row["item"]))
        if key not in items:
            items[key] = Item.objects.create(trade=trade, name=row["item"])
        row["in_trade"], row["in_item"] = trade, items[key]
        if key not in shown:
            shown.add(key)
            items[key].facility_types.set([types[code] for code in row["shown"]])
    return len(items) - before


def _match_problems(rows, catalogue) -> None:
    """Give each row the problem it already is, as `match`: the one with its code, or else one of its name under its
    item that has no code or a code the file no longer lists. None when it is new."""
    listed = {_key(row["code"]) for row in rows}
    coded = {_key(p.code): p for p in catalogue if p.code and _key(p.code) in listed}
    free = {(p.item_id, _key(p.name)): p for p in catalogue if not p.code or _key(p.code) not in listed}
    for row in rows:
        row["match"] = coded.get(_key(row["code"])) or free.pop((row["in_item"].pk, _key(row["problem"])), None)
        if row["match"] and row["match"].stays_in_its_trade(row["in_trade"].pk):
            raise CatalogueError(
                f"Row {row['row']} moves {row['match'].name} to {row['in_trade'].name}, but jobs have been raised on it under its own kind of work."
            )


def _check_names_are_free(rows, catalogue) -> None:
    """Refuse a row whose name another problem under the item keeps once the file is applied."""
    matched = {row["match"].pk for row in rows if row["match"]}
    kept = {(p.item_id, _key(p.name)) for p in catalogue if p.pk not in matched}
    for row in rows:
        if (row["in_item"].pk, _key(row["problem"])) in kept:
            raise CatalogueError(f"Row {row['row']} names {row['problem']} under {row['in_item'].name}, which has a problem of that name already.")


def _differs(row) -> bool:
    problem = row["match"]
    now = (problem.code, problem.name, problem.item_id, problem.trade_id)
    return problem.unlisted or now != (row["code"], row["problem"], row["in_item"].pk, row["in_trade"].pk)


def _update_problems(rows) -> int:
    """Bring each matched problem in line with its row, and turn back on one an import had turned off."""
    # A problem changing its name or item gives up the old one first, so two may swap theirs in one file.
    for row in rows:
        problem = row["match"]
        if (_key(row["problem"]), row["in_item"].pk) != (_key(problem.name), problem.item_id):
            problem.name = uuid.uuid4().hex
            problem.save(update_fields=["name"])
    for row in rows:
        problem = row["match"]
        problem.code, problem.name = row["code"], row["problem"]
        problem.item, problem.trade = row["in_item"], row["in_trade"]
        if problem.dropped:
            problem.is_active, problem.dropped = True, False
        problem.unlisted = False
        problem.save(update_fields=["code", "name", "item", "trade", "is_active", "dropped", "unlisted"])
    return len(rows)


def _drop_left_out(rows, catalogue) -> int:
    """Turn off the problems this file is the first to leave out; one the admin turns on after stays on."""
    matched = {row["match"].pk for row in rows if row["match"]}
    left_out = [p for p in catalogue if p.code and p.pk not in matched and not p.unlisted]
    turned_off = ServiceItem.objects.filter(pk__in=[p.pk for p in left_out if p.is_active]).update(is_active=False, dropped=True)
    ServiceItem.objects.filter(pk__in=[p.pk for p in left_out]).update(unlisted=True)
    return turned_off
