"""SQLite storage for recipes. See docs/recipe-cart-app.md#design (Database)."""

import json
import secrets
import sqlite3
from collections.abc import Callable
from contextlib import contextmanager
from datetime import UTC, date, datetime
from pathlib import Path

from pydantic import TypeAdapter

from app.models import (
    Ingredient, KifliProduct, PlanEntry, PlanSlot, Recipe, RecipeIn, RecipeSummary, SettingItem, SettingItemIn,
)

SCHEMA = """
CREATE TABLE IF NOT EXISTS recipes (
    id INTEGER PRIMARY KEY,
    title TEXT NOT NULL,
    servings INTEGER NOT NULL,
    steps_json TEXT NOT NULL,
    notes TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    side TEXT NOT NULL DEFAULT 'none'
);
CREATE TABLE IF NOT EXISTS recipe_meals (
    recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    meal_id TEXT NOT NULL,
    PRIMARY KEY (recipe_id, meal_id)
);
CREATE TABLE IF NOT EXISTS ingredients (
    id INTEGER PRIMARY KEY,
    recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    name TEXT NOT NULL,
    amount REAL,
    unit TEXT,
    source TEXT NOT NULL,
    kifli_product_json TEXT
);
CREATE INDEX IF NOT EXISTS ingredients_recipe ON ingredients(recipe_id, position);
CREATE TABLE IF NOT EXISTS meals (
    id TEXT PRIMARY KEY,
    position INTEGER NOT NULL,
    name TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS team (
    id TEXT PRIMARY KEY,
    position INTEGER NOT NULL,
    name TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS plan_slots (
    date TEXT NOT NULL,
    meal_id TEXT NOT NULL,
    not_cooking INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (date, meal_id)
);
CREATE TABLE IF NOT EXISTS plan_entries (
    id INTEGER PRIMARY KEY,
    date TEXT NOT NULL,
    meal_id TEXT NOT NULL,
    position INTEGER NOT NULL,
    leftover INTEGER NOT NULL,
    recipe_id INTEGER REFERENCES recipes(id) ON DELETE CASCADE,
    servings INTEGER,
    cook TEXT,
    ingredients_json TEXT,
    ordered INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (date, meal_id) REFERENCES plan_slots(date, meal_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS plan_entries_slot ON plan_entries(date, meal_id, position);
CREATE TABLE IF NOT EXISTS plan_history (
    id INTEGER PRIMARY KEY,
    date TEXT NOT NULL,
    meal_name TEXT NOT NULL,
    not_cooking INTEGER NOT NULL,
    entries_json TEXT NOT NULL
);
"""

_INGREDIENTS = TypeAdapter(list[Ingredient])

DEFAULT_MEALS = [
    SettingItem(id="reggeli", name="Reggeli"),
    SettingItem(id="tizorai", name="Tízórai"),
    SettingItem(id="ebed", name="Ebéd"),
    SettingItem(id="uzsonna", name="Uzsonna"),
    SettingItem(id="vacsora", name="Vacsora"),
]
DEFAULT_TEAM = [SettingItem(id="me", name="Én")]


class SettingsError(ValueError):
    pass


class InUseError(Exception):
    """A meal, team member or dish can't be removed because the plan still uses it on an active day."""

    def __init__(self, code: str, items: list[dict]):
        super().__init__(code)
        self.code = code
        self.items = items


def _now() -> str:
    return datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


@contextmanager
def connect(path: str):
    conn = sqlite3.connect(path)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    try:
        with conn:
            yield conn
    finally:
        conn.close()


def migrate(conn: sqlite3.Connection) -> None:
    """Bring databases created before the dish fields up to date."""
    columns = {row["name"] for row in conn.execute("PRAGMA table_info(recipes)")}
    if "side" not in columns:
        conn.execute("ALTER TABLE recipes ADD COLUMN side TEXT NOT NULL DEFAULT 'none'")
    columns = {row["name"] for row in conn.execute("PRAGMA table_info(plan_entries)")}
    if "ingredients_json" not in columns:
        conn.execute("ALTER TABLE plan_entries ADD COLUMN ingredients_json TEXT")
    if "ordered" not in columns:
        conn.execute("ALTER TABLE plan_entries ADD COLUMN ordered INTEGER NOT NULL DEFAULT 0")


class RecipeRepo:
    def __init__(self, path: str):
        self.path = path
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        with self._conn() as conn:
            conn.executescript(SCHEMA)
            migrate(conn)

    def _conn(self):
        return connect(self.path)

    def get(self, recipe_id: int) -> Recipe | None:
        with self._conn() as conn:
            return self._load(conn, recipe_id)

    def get_many(self, ids: list[int]) -> dict[int, Recipe]:
        with self._conn() as conn:
            loaded = {i: self._load(conn, i) for i in set(ids)}
        return {i: r for i, r in loaded.items() if r is not None}

    def create(self, data: RecipeIn) -> Recipe:
        with self._conn() as conn:
            cur = conn.execute(
                "INSERT INTO recipes (title, servings, steps_json, notes, updated_at, side) VALUES (?, ?, ?, ?, ?, ?)",
                (data.title, data.servings, json.dumps(data.steps), data.notes, _now(), data.side),
            )
            self._write_meals(conn, cur.lastrowid, data.meals)
            self._write_ingredients(conn, cur.lastrowid, data.ingredients)
            return self._load(conn, cur.lastrowid)

    def update(self, recipe_id: int, data: RecipeIn) -> Recipe | None:
        with self._conn() as conn:
            cur = conn.execute(
                "UPDATE recipes SET title = ?, servings = ?, steps_json = ?, notes = ?, updated_at = ?, side = ?"
                " WHERE id = ?",
                (data.title, data.servings, json.dumps(data.steps), data.notes, _now(), data.side, recipe_id),
            )
            if cur.rowcount == 0:
                return None
            conn.execute("DELETE FROM recipe_meals WHERE recipe_id = ?", (recipe_id,))
            self._write_meals(conn, recipe_id, data.meals)
            conn.execute("DELETE FROM ingredients WHERE recipe_id = ?", (recipe_id,))
            self._write_ingredients(conn, recipe_id, data.ingredients)
            return self._load(conn, recipe_id)

    def delete(self, recipe_id: int, today: date) -> bool:
        with self._conn() as conn:
            row = conn.execute("SELECT title FROM recipes WHERE id = ?", (recipe_id,)).fetchone()
            if row is None:
                return False
            dates = [
                r["date"] for r in conn.execute(
                    "SELECT DISTINCT date FROM plan_entries WHERE recipe_id = ? AND date >= ? ORDER BY date",
                    (recipe_id, today.isoformat()),
                )
            ]
            if dates:
                raise InUseError("dish_in_use", [{"id": recipe_id, "name": row["title"], "dates": dates}])
            _remove_dish_from_plan(conn, recipe_id, row["title"])
            conn.execute("DELETE FROM recipes WHERE id = ?", (recipe_id,))
            return True

    @staticmethod
    def _write_meals(conn: sqlite3.Connection, recipe_id: int, meals: list[str]) -> None:
        conn.executemany(
            "INSERT INTO recipe_meals (recipe_id, position, meal_id) VALUES (?, ?, ?)",
            [(recipe_id, pos, meal_id) for pos, meal_id in enumerate(meals)],
        )

    @staticmethod
    def _write_ingredients(conn: sqlite3.Connection, recipe_id: int, ingredients: list[Ingredient]) -> None:
        conn.executemany(
            "INSERT INTO ingredients (recipe_id, position, name, amount, unit, source, kifli_product_json)"
            " VALUES (?, ?, ?, ?, ?, ?, ?)",
            [
                (recipe_id, pos, ing.name, ing.amount, ing.unit, ing.source,
                 ing.kifli_product.model_dump_json() if ing.kifli_product else None)
                for pos, ing in enumerate(ingredients)
            ],
        )

    @staticmethod
    def _load(conn: sqlite3.Connection, recipe_id: int) -> Recipe | None:
        row = conn.execute("SELECT * FROM recipes WHERE id = ?", (recipe_id,)).fetchone()
        if row is None:
            return None
        ingredients = [
            Ingredient(
                name=i["name"], amount=i["amount"], unit=i["unit"], source=i["source"],
                kifli_product=KifliProduct.model_validate_json(i["kifli_product_json"])
                if i["kifli_product_json"] else None,
            )
            for i in conn.execute(
                "SELECT * FROM ingredients WHERE recipe_id = ? ORDER BY position", (recipe_id,))
        ]
        meals = [
            m["meal_id"]
            for m in conn.execute(
                "SELECT meal_id FROM recipe_meals WHERE recipe_id = ? ORDER BY position", (recipe_id,))
        ]
        return Recipe(
            id=row["id"], title=row["title"], servings=row["servings"], steps=json.loads(row["steps_json"]),
            notes=row["notes"], ingredients=ingredients, updated_at=row["updated_at"],
            meals=meals, side=row["side"],
        )

    def list(self) -> list[RecipeSummary]:
        with self._conn() as conn:
            rows = conn.execute(
                "SELECT r.id, r.title, r.servings, r.updated_at, r.side, COUNT(i.id) AS ingredient_count"
                " FROM recipes r LEFT JOIN ingredients i ON i.recipe_id = r.id"
                " GROUP BY r.id"
            ).fetchall()
            meals: dict[int, list[str]] = {}
            for m in conn.execute("SELECT recipe_id, meal_id FROM recipe_meals ORDER BY recipe_id, position"):
                meals.setdefault(m["recipe_id"], []).append(m["meal_id"])
        summaries = [RecipeSummary(**dict(row), meals=meals.get(row["id"], [])) for row in rows]
        return sorted(summaries, key=lambda s: s.title.lower())


class PlanRepo:
    def __init__(self, path: str):
        self.path = path
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        with connect(path) as conn:
            conn.executescript(SCHEMA)
            migrate(conn)

    def list_range(self, start: date, end: date) -> list[PlanSlot]:
        with connect(self.path) as conn:
            slot_rows = conn.execute(
                "SELECT date, meal_id, not_cooking FROM plan_slots WHERE date BETWEEN ? AND ?"
                " ORDER BY date, meal_id",
                (start.isoformat(), end.isoformat()),
            ).fetchall()
            entries: dict[tuple[str, str], list[PlanEntry]] = {}
            for e in conn.execute(
                "SELECT date, meal_id, leftover, recipe_id, servings, cook, ingredients_json, ordered FROM plan_entries"
                " WHERE date BETWEEN ? AND ? ORDER BY date, meal_id, position",
                (start.isoformat(), end.isoformat()),
            ):
                entries.setdefault((e["date"], e["meal_id"]), []).append(PlanEntry(
                    leftover=bool(e["leftover"]), dish=e["recipe_id"], servings=e["servings"], cook=e["cook"],
                    ingredients=_INGREDIENTS.validate_json(e["ingredients_json"])
                    if e["ingredients_json"] is not None else None,
                    ordered=bool(e["ordered"]),
                ))
        slots = []
        for row in slot_rows:
            slot_entries = entries.get((row["date"], row["meal_id"]), [])
            if not row["not_cooking"] and not slot_entries:
                continue
            slots.append(PlanSlot(
                date=date.fromisoformat(row["date"]), meal=row["meal_id"],
                not_cooking=bool(row["not_cooking"]), entries=slot_entries,
            ))
        return slots

    def save_slot(self, day: date, meal_id: str, not_cooking: bool, entries: list[PlanEntry]) -> PlanSlot:
        key = day.isoformat()
        with connect(self.path) as conn:
            conn.execute("DELETE FROM plan_slots WHERE date = ? AND meal_id = ?", (key, meal_id))
            if not_cooking or entries:
                conn.execute(
                    "INSERT INTO plan_slots (date, meal_id, not_cooking) VALUES (?, ?, ?)",
                    (key, meal_id, int(not_cooking)),
                )
                conn.executemany(
                    "INSERT INTO plan_entries"
                    " (date, meal_id, position, leftover, recipe_id, servings, cook, ingredients_json, ordered)"
                    " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    [(key, meal_id, pos, int(e.leftover), e.dish, e.servings, e.cook,
                      None if e.ingredients is None else _INGREDIENTS.dump_json(e.ingredients).decode(),
                      int(e.ordered))
                     for pos, e in enumerate(entries)],
                )
        return PlanSlot(date=day, meal=meal_id, not_cooking=not_cooking, entries=entries)

    def mark_ordered(self, keys: list[tuple[date, str, int]]) -> None:
        """Set ordered = 1 on the placements (date, meal_id, recipe_id); one transaction. Leftovers untouched."""
        if not keys:
            return
        with connect(self.path) as conn:
            conn.executemany(
                "UPDATE plan_entries SET ordered = 1 WHERE date = ? AND meal_id = ? AND recipe_id = ? AND leftover = 0",
                [(day.isoformat(), meal_id, recipe_id) for day, meal_id, recipe_id in keys],
            )


# A slot counts when it is marked not cooking or holds at least one entry.
_COUNTING_SLOT = (
    "(s.not_cooking = 1 OR EXISTS"
    " (SELECT 1 FROM plan_entries e WHERE e.date = s.date AND e.meal_id = s.meal_id))"
)


def _remove_meals(conn: sqlite3.Connection, removed: list[SettingItem], today: date) -> None:
    """Reject removing meals used today or later; otherwise archive past slots and clean up."""
    now = today.isoformat()
    blocked = []
    for meal in removed:
        dates = [
            row["date"] for row in conn.execute(
                f"SELECT s.date FROM plan_slots s WHERE s.meal_id = ? AND s.date >= ? AND {_COUNTING_SLOT}"
                " ORDER BY s.date",
                (meal.id, now),
            )
        ]
        if dates:
            blocked.append({"id": meal.id, "name": meal.name, "dates": dates})
    if blocked:
        raise InUseError("meal_in_use", blocked)
    for meal in removed:
        past = conn.execute(
            f"SELECT s.date, s.not_cooking FROM plan_slots s WHERE s.meal_id = ? AND {_COUNTING_SLOT}"
            " ORDER BY s.date",
            (meal.id,),
        ).fetchall()
        for slot in past:
            entries = [
                {"dish": row["title"], "leftover": bool(row["leftover"])}
                for row in conn.execute(
                    "SELECT e.leftover, r.title FROM plan_entries e LEFT JOIN recipes r ON r.id = e.recipe_id"
                    " WHERE e.date = ? AND e.meal_id = ? ORDER BY e.position",
                    (slot["date"], meal.id),
                )
            ]
            conn.execute(
                "INSERT INTO plan_history (date, meal_name, not_cooking, entries_json) VALUES (?, ?, ?, ?)",
                (slot["date"], meal.name, slot["not_cooking"], json.dumps(entries)),
            )
        conn.execute("DELETE FROM plan_slots WHERE meal_id = ?", (meal.id,))
        conn.execute("DELETE FROM recipe_meals WHERE meal_id = ?", (meal.id,))


def _remove_cooks(conn: sqlite3.Connection, removed: list[SettingItem], today: date) -> None:
    """Reject removing team members who cook on today or later; otherwise clear them from past placements."""
    now = today.isoformat()
    blocked = []
    for person in removed:
        dates = [
            row["date"] for row in conn.execute(
                "SELECT DISTINCT date FROM plan_entries WHERE cook = ? AND date >= ? ORDER BY date",
                (person.id, now),
            )
        ]
        if dates:
            blocked.append({"id": person.id, "name": person.name, "dates": dates})
    if blocked:
        raise InUseError("cook_in_use", blocked)
    conn.executemany("UPDATE plan_entries SET cook = NULL WHERE cook = ?", [(p.id,) for p in removed])


def _remove_dish_from_plan(conn: sqlite3.Connection, recipe_id: int, title: str) -> None:
    """Archive the dish's entries in past slots by name, then drop or blank them and remove emptied slots."""
    slots = conn.execute(
        "SELECT s.date, s.meal_id, COALESCE(m.name, s.meal_id) AS meal_name FROM plan_slots s"
        " LEFT JOIN meals m ON m.id = s.meal_id"
        " WHERE EXISTS (SELECT 1 FROM plan_entries e WHERE e.date = s.date AND e.meal_id = s.meal_id"
        " AND e.recipe_id = ?)"
        " ORDER BY s.date, m.position IS NULL, m.position, s.meal_id",
        (recipe_id,),
    ).fetchall()
    for slot in slots:
        key = (slot["date"], slot["meal_id"])
        lost = [
            {"dish": title, "leftover": bool(row["leftover"])}
            for row in conn.execute(
                "SELECT leftover FROM plan_entries WHERE date = ? AND meal_id = ? AND recipe_id = ?"
                " ORDER BY position",
                (*key, recipe_id),
            )
        ]
        conn.execute(
            "INSERT INTO plan_history (date, meal_name, not_cooking, entries_json) VALUES (?, ?, 0, ?)",
            (slot["date"], slot["meal_name"], json.dumps(lost)),
        )
        conn.execute(
            "DELETE FROM plan_entries WHERE date = ? AND meal_id = ? AND recipe_id = ? AND leftover = 0",
            (*key, recipe_id),
        )
        has_dishless = conn.execute(
            "SELECT 1 FROM plan_entries WHERE date = ? AND meal_id = ? AND leftover = 1 AND recipe_id IS NULL",
            key,
        ).fetchone()
        if has_dishless:
            conn.execute("DELETE FROM plan_entries WHERE date = ? AND meal_id = ? AND recipe_id = ?", (*key, recipe_id))
        else:
            conn.execute(
                "UPDATE plan_entries SET recipe_id = NULL WHERE date = ? AND meal_id = ? AND recipe_id = ?",
                (*key, recipe_id),
            )
        if not conn.execute("SELECT 1 FROM plan_entries WHERE date = ? AND meal_id = ?", key).fetchone():
            conn.execute("DELETE FROM plan_slots WHERE date = ? AND meal_id = ?", key)


class _OrderedList:
    """One ordered list of {id, name} items stored in its own table."""

    # Table names are interpolated into SQL (they can't be bound as parameters),
    # so only these fixed names are accepted.
    TABLES = frozenset({"meals", "team"})

    def __init__(self, path: str, table: str, id_prefix: str, defaults: list[SettingItem]):
        if table not in self.TABLES:
            raise ValueError(f"unknown table: {table}")
        self.path = path
        self.table = table
        self.id_prefix = id_prefix
        with connect(path) as conn:
            if conn.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0] == 0:  # nosemgrep
                self._write(conn, defaults)

    def list(self) -> list[SettingItem]:
        with connect(self.path) as conn:
            return self._load(conn)

    def save(
        self,
        items: list[SettingItemIn],
        on_remove: Callable[[sqlite3.Connection, list[SettingItem]], None] | None = None,
    ) -> list[SettingItem]:
        with connect(self.path) as conn:
            existing = self._load(conn)
            current = {item.id for item in existing}
            given = [item.id for item in items if item.id is not None]
            if len(set(given)) != len(given):
                raise SettingsError("duplicate_id")
            if any(i not in current for i in given):
                raise SettingsError("unknown_id")
            removed = [item for item in existing if item.id not in set(given)]
            if removed and on_remove is not None:
                on_remove(conn, removed)
            taken = current | set(given)
            resolved = []
            for item in items:
                item_id = item.id
                while item_id is None:
                    candidate = f"{self.id_prefix}{secrets.token_hex(4)}"
                    if candidate not in taken:
                        item_id = candidate
                        taken.add(item_id)
                resolved.append(SettingItem(id=item_id, name=item.name))
            conn.execute(f"DELETE FROM {self.table}")  # nosemgrep
            self._write(conn, resolved)
            return self._load(conn)

    def _write(self, conn: sqlite3.Connection, items: list[SettingItem]) -> None:
        conn.executemany(
            f"INSERT INTO {self.table} (id, position, name) VALUES (?, ?, ?)",
            [(item.id, pos, item.name) for pos, item in enumerate(items)],
        )

    def _load(self, conn: sqlite3.Connection) -> list[SettingItem]:
        rows = conn.execute(f"SELECT id, name FROM {self.table} ORDER BY position").fetchall()  # nosemgrep
        return [SettingItem(id=row["id"], name=row["name"]) for row in rows]


class SettingsRepo:
    def __init__(self, path: str):
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        with connect(path) as conn:
            conn.executescript(SCHEMA)
            migrate(conn)
        self._meals = _OrderedList(path, "meals", "m_", DEFAULT_MEALS)
        self._team = _OrderedList(path, "team", "p_", DEFAULT_TEAM)

    def list_meals(self) -> list[SettingItem]:
        return self._meals.list()

    def save_meals(self, items: list[SettingItemIn], today: date) -> list[SettingItem]:
        return self._meals.save(items, on_remove=lambda conn, removed: _remove_meals(conn, removed, today))

    def list_team(self) -> list[SettingItem]:
        return self._team.list()

    def save_team(self, items: list[SettingItemIn], today: date) -> list[SettingItem]:
        return self._team.save(items, on_remove=lambda conn, removed: _remove_cooks(conn, removed, today))
