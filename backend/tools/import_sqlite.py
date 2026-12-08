"""Import an app.db file from the SQLite days into one household.

From backend/: uv run python -m tools.import_sqlite data/app.db --household 1

The file is opened read-only, everything in it is checked first, and it is written in one transaction.

Spec: docs/milestones/05-database/04-import-of-the-sqlite-data.md
"""

import argparse
import json
import logging
import os
import sqlite3
import sys
from collections.abc import Iterator
from contextlib import closing, contextmanager
from dataclasses import dataclass
from datetime import UTC, date, datetime
from pathlib import Path

import psycopg
from psycopg.types.json import Jsonb
from pydantic import TypeAdapter, ValidationError

from app.db import DEFAULT_DATABASE_URL, RecipeRepo, _lock, close_pool, connect
from app.models import Ingredient, PlanEntry, RecipeIn, SettingItem

_INGREDIENTS = TypeAdapter(list[Ingredient])
_BOOL = TypeAdapter(bool)  # booleans are 0 or 1 in the file

# The tables and columns the file must have.
_COLUMNS = {
    "recipes": ("id", "title", "servings", "steps_json", "notes", "updated_at", "side"),
    "recipe_meals": ("recipe_id", "position", "meal_id"),
    "ingredients": ("recipe_id", "position", "name", "amount", "unit", "source", "kifli_product_json"),
    "meals": ("id", "position", "name"),
    "team": ("id", "position", "name"),
    "plan_slots": ("date", "meal_id", "not_cooking"),
    "plan_entries": (
        "date", "meal_id", "position", "leftover", "recipe_id", "servings", "cook", "ingredients_json", "ordered"),
    "plan_history": ("id", "date", "meal_name", "not_cooking", "entries_json"),
}

# One query per table, in the order the rows are imported.
_SELECTS = {
    "recipes": "SELECT id, title, servings, steps_json, notes, updated_at, side FROM recipes ORDER BY id",
    "recipe_meals": "SELECT recipe_id, meal_id FROM recipe_meals ORDER BY recipe_id, position",
    "ingredients": "SELECT recipe_id, name, amount, unit, source, kifli_product_json FROM ingredients"
                   " ORDER BY recipe_id, position",
    "meals": "SELECT id, name FROM meals ORDER BY position",
    "team": "SELECT id, name FROM team ORDER BY position",
    "plan_slots": "SELECT date, meal_id, not_cooking FROM plan_slots ORDER BY date, meal_id",
    "plan_entries": "SELECT date, meal_id, leftover, recipe_id, servings, cook, ingredients_json, ordered"
                    " FROM plan_entries ORDER BY date, meal_id, position",
    "plan_history": "SELECT date, meal_name, not_cooking, entries_json FROM plan_history ORDER BY id",
}


class SqliteImportError(Exception):
    """The import refused or failed; nothing was written. str() is the reason, for people."""


@dataclass(frozen=True)
class ImportSummary:
    household: int
    dishes: int
    slots: int
    entries: int
    history: int
    meals: int  # rows taken from the file; 0 when its table was empty
    team: int


@dataclass(frozen=True)
class _Dish:
    old_id: int
    updated_at: datetime
    data: RecipeIn


@dataclass(frozen=True)
class _Slot:
    date: date
    meal_id: str
    not_cooking: bool
    entries: list[PlanEntry]  # `dish` is still the file's id


@dataclass(frozen=True)
class _History:
    date: date
    meal_name: str
    not_cooking: bool
    entries: object  # parsed JSON, stored as it is


@dataclass(frozen=True)
class _Data:
    dishes: list[_Dish]
    meals: list[SettingItem]
    team: list[SettingItem]
    slots: list[_Slot]
    history: list[_History]


def _read_rows(path: Path) -> dict[str, list[sqlite3.Row]]:
    """Every row the import needs, per table. Opening read-only never creates or changes the file."""
    try:
        if not path.is_file():
            raise SqliteImportError(f"no such file: {path}")
        with closing(sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)) as conn:
            conn.row_factory = sqlite3.Row
            missing = []
            for table, columns in _COLUMNS.items():
                found = {row["name"] for row in conn.execute("SELECT name FROM pragma_table_info(?)", (table,))}
                if not found:
                    missing.append(f"table {table}")
                else:
                    missing.extend(f"column {table}.{column}" for column in columns if column not in found)
            if missing:
                raise SqliteImportError(f"{path} is missing {', '.join(missing)}")
            return {table: conn.execute(query).fetchall() for table, query in _SELECTS.items()}
    except (OSError, sqlite3.Error) as e:
        raise SqliteImportError(f"cannot read {path}: {e}") from e


@contextmanager
def _checking(what: str) -> Iterator[None]:
    """Report a value that doesn't parse or validate as an import error naming `what`."""
    try:
        yield
    except ValidationError as e:
        problems = "; ".join(
            f"{'.'.join(map(str, error['loc'])) or 'value'}: {error['msg']}" for error in e.errors())
        raise SqliteImportError(f"{what}: {problems}") from e
    except (TypeError, ValueError) as e:
        raise SqliteImportError(f"{what}: {e}") from e


def _dishes(rows: dict[str, list[sqlite3.Row]]) -> list[_Dish]:
    ids = {row["id"] for row in rows["recipes"]}
    meals: dict[int, list[str]] = {}
    for row in rows["recipe_meals"]:
        if row["recipe_id"] not in ids:
            raise SqliteImportError(f"a dish meal belongs to dish {row['recipe_id']}, which is not in recipes")
        meals.setdefault(row["recipe_id"], []).append(row["meal_id"])
    ingredients: dict[int, list[Ingredient]] = {}
    for row in rows["ingredients"]:
        if row["recipe_id"] not in ids:
            raise SqliteImportError(f"an ingredient belongs to dish {row['recipe_id']}, which is not in recipes")
        with _checking(f"ingredient {row['name']!r} of dish {row['recipe_id']}"):
            product = row["kifli_product_json"]
            ingredients.setdefault(row["recipe_id"], []).append(Ingredient(
                name=row["name"], amount=row["amount"], unit=row["unit"], source=row["source"],
                kifli_product=None if product is None else json.loads(product),
            ))
    dishes = []
    for row in rows["recipes"]:
        with _checking(f"dish {row['id']}"):
            dishes.append(_Dish(
                old_id=row["id"],
                updated_at=datetime.strptime(row["updated_at"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=UTC),
                data=RecipeIn(
                    title=row["title"], servings=row["servings"], steps=json.loads(row["steps_json"]),
                    notes=row["notes"], ingredients=ingredients.get(row["id"], []), meals=meals.get(row["id"], []),
                    side=row["side"],
                ),
            ))
    return dishes


def _items(rows: list[sqlite3.Row], table: str) -> list[SettingItem]:
    items = []
    for row in rows:
        with _checking(f"{table} item {row['id']!r}"):
            items.append(SettingItem(id=row["id"], name=row["name"]))
    if len({item.id for item in items}) != len(items):
        raise SqliteImportError(f"{table} has the same id twice")
    return items


def _slots(rows: dict[str, list[sqlite3.Row]]) -> list[_Slot]:
    dish_ids = {row["id"] for row in rows["recipes"]}
    entries: dict[tuple[str, str], list[PlanEntry]] = {(r["date"], r["meal_id"]): [] for r in rows["plan_slots"]}
    for row in rows["plan_entries"]:
        what = f"plan entry on {row['date']}, meal {row['meal_id']}"
        key = (row["date"], row["meal_id"])
        if key not in entries:
            raise SqliteImportError(f"{what}: its slot is not in plan_slots")
        if row["recipe_id"] is not None and row["recipe_id"] not in dish_ids:
            raise SqliteImportError(f"{what}: dish {row['recipe_id']} is not in recipes")
        with _checking(what):
            override = row["ingredients_json"]
            entries[key].append(PlanEntry(
                leftover=row["leftover"], dish=row["recipe_id"], servings=row["servings"], cook=row["cook"],
                ingredients=None if override is None else _INGREDIENTS.validate_python(json.loads(override)),
                ordered=row["ordered"],
            ))
    slots = []
    for row in rows["plan_slots"]:
        with _checking(f"plan slot on {row['date']}, meal {row['meal_id']}"):
            slots.append(_Slot(
                date=date.fromisoformat(row["date"]), meal_id=row["meal_id"],
                not_cooking=_BOOL.validate_python(row["not_cooking"]),
                entries=entries[(row["date"], row["meal_id"])],
            ))
    return slots


def _history(rows: list[sqlite3.Row]) -> list[_History]:
    history = []
    for row in rows:
        with _checking(f"plan history on {row['date']}, meal {row['meal_name']}"):
            history.append(_History(
                date=date.fromisoformat(row["date"]), meal_name=row["meal_name"],
                not_cooking=_BOOL.validate_python(row["not_cooking"]), entries=json.loads(row["entries_json"]),
            ))
    return history


def _read(path: Path) -> _Data:
    """The whole file, read and validated."""
    rows = _read_rows(path)
    return _Data(
        dishes=_dishes(rows),
        meals=_items(rows["meals"], "meals"),
        team=_items(rows["team"], "team"),
        slots=_slots(rows),
        history=_history(rows["plan_history"]),
    )


def _lock_empty_household(conn: psycopg.Connection, household: int) -> None:
    """Hold the household until the transaction ends; refuse one that is missing or already in use."""
    # The settings lists' locks: a running app writing this household's meals or team waits. They come
    # before the row lock, as in the app (advisory lock, then the household row), or the two could deadlock.
    _lock(conn, f"meals {household}")
    _lock(conn, f"team {household}")
    # A second import into the same household waits for the first, then finds its rows.
    if conn.execute("SELECT id FROM households WHERE id = %s FOR UPDATE", (household,)).fetchone() is None:
        raise SqliteImportError(f"household {household} does not exist")
    in_use = conn.execute(
        "SELECT EXISTS (SELECT 1 FROM recipes WHERE household_id = %s)"
        " OR EXISTS (SELECT 1 FROM plan_slots WHERE household_id = %s)"
        " OR EXISTS (SELECT 1 FROM plan_history WHERE household_id = %s) AS in_use",
        (household, household, household),
    ).fetchone()["in_use"]
    if in_use:
        raise SqliteImportError(f"household {household} already has dishes or a plan")


def _write(conn: psycopg.Connection, household: int, data: _Data) -> None:
    # An empty list in the file leaves the household's list as it is.
    if data.meals:
        conn.execute("DELETE FROM meals WHERE household_id = %s", (household,))
        for position, item in enumerate(data.meals):
            conn.execute(
                "INSERT INTO meals (household_id, id, position, name) VALUES (%s, %s, %s, %s)",
                (household, item.id, position, item.name),
            )
    if data.team:
        conn.execute("DELETE FROM team WHERE household_id = %s", (household,))
        for position, item in enumerate(data.team):
            conn.execute(
                "INSERT INTO team (household_id, id, position, name) VALUES (%s, %s, %s, %s)",
                (household, item.id, position, item.name),
            )

    new_ids: dict[int, int] = {}
    for dish in data.dishes:
        # The identity gives the id: ids are shared by all households.
        recipe_id = conn.execute(
            "INSERT INTO recipes (household_id, title, servings, steps_json, notes, updated_at, side)"
            " VALUES (%s, %s, %s, %s, %s, %s, %s) RETURNING id",
            (household, dish.data.title, dish.data.servings, Jsonb(dish.data.steps), dish.data.notes,
             dish.updated_at, dish.data.side),
        ).fetchone()["id"]
        new_ids[dish.old_id] = recipe_id
        RecipeRepo._write_meals(conn, recipe_id, dish.data.meals)
        RecipeRepo._write_ingredients(conn, recipe_id, dish.data.ingredients)

    for slot in data.slots:
        conn.execute(
            "INSERT INTO plan_slots (household_id, date, meal_id, not_cooking) VALUES (%s, %s, %s, %s)",
            (household, slot.date, slot.meal_id, slot.not_cooking),
        )
        for position, e in enumerate(slot.entries):
            conn.execute(
                "INSERT INTO plan_entries"
                " (household_id, date, meal_id, position, leftover, recipe_id, servings, cook, ingredients_json,"
                " ordered)"
                " VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)",
                (household, slot.date, slot.meal_id, position, e.leftover,
                 None if e.dish is None else new_ids[e.dish], e.servings, e.cook,
                 None if e.ingredients is None else Jsonb(_INGREDIENTS.dump_python(e.ingredients, mode="json")),
                 e.ordered),
            )

    for row in data.history:
        conn.execute(
            "INSERT INTO plan_history (household_id, date, meal_name, not_cooking, entries_json)"
            " VALUES (%s, %s, %s, %s, %s)",
            (household, row.date, row.meal_name, row.not_cooking, Jsonb(row.entries)),
        )


def import_sqlite(sqlite_path: str | os.PathLike, database_url: str, household: int) -> ImportSummary:
    """Copy the file into `household`, which must have no dishes or plan yet. All of it or nothing."""
    data = _read(Path(sqlite_path))
    with connect(database_url) as conn:
        _lock_empty_household(conn, household)
        _write(conn, household, data)
    return ImportSummary(
        household=household,
        dishes=len(data.dishes),
        slots=len(data.slots),
        entries=sum(len(slot.entries) for slot in data.slots),
        history=len(data.history),
        meals=len(data.meals),
        team=len(data.team),
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="python -m tools.import_sqlite",
        description="Import an app.db file from the SQLite days into one household of DATABASE_URL.",
    )
    parser.add_argument("sqlite_path", help="the app.db file; it is only read")
    parser.add_argument(
        "--household", type=int, required=True, metavar="N", help="a household with no dishes or plan yet")
    args = parser.parse_args(argv)
    url = os.environ.get("DATABASE_URL", DEFAULT_DATABASE_URL)
    # The pool logs failed connection attempts with libpq's message, which can quote a malformed URL.
    logging.getLogger("psycopg.pool").setLevel(logging.CRITICAL)
    try:
        s = import_sqlite(args.sqlite_path, url, args.household)
    except (SqliteImportError, psycopg.Error) as e:
        reason = (str(e).strip() or type(e).__name__).splitlines()[0]
        print(f"import failed: {reason}", file=sys.stderr)
        return 1
    finally:
        close_pool(url)
    print(
        f"imported into household {s.household}: {s.dishes} dishes, {s.slots} plan slots,"
        f" {s.entries} plan entries, {s.history} history rows, {s.meals} meals, {s.team} team members"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
