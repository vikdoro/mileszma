"""Postgres storage. The schema lives in supabase/migrations/; the app never creates or changes it.

See docs/recipe-cart-app.md#design (Database).
"""

import secrets
import threading
from collections.abc import Callable, Iterable, Iterator
from contextlib import contextmanager
from datetime import UTC, date, datetime

import psycopg
from psycopg import sql
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
from psycopg_pool import ConnectionPool
from pydantic import TypeAdapter

from app.models import (
    Ingredient, KifliProduct, PlanEntry, PlanSlot, Recipe, RecipeIn, RecipeSummary, SettingItem, SettingItemIn,
)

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


def _now() -> datetime:
    return datetime.now(UTC).replace(microsecond=0)


def _timestamp(value: datetime) -> str:
    return value.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


# One pool per database URL per process, opened on the first query.
_pools: dict[str, ConnectionPool] = {}
_pools_lock = threading.Lock()


def _pool(url: str) -> ConnectionPool:
    with _pools_lock:
        pool = _pools.get(url)
        if pool is None:
            pool = ConnectionPool(
                url, min_size=1, max_size=10, open=False, kwargs={"row_factory": dict_row},
                check=ConnectionPool.check_connection,  # replaces a dead connection, e.g. after a database restart
            )
            pool.open()
            _pools[url] = pool
        return pool


def close_pool(url: str) -> None:
    """Close the pool for `url` and forget it, if there is one."""
    with _pools_lock:
        pool = _pools.pop(url, None)
    if pool is not None:
        pool.close()


@contextmanager
def connect(url: str) -> Iterator[psycopg.Connection]:
    """A pooled connection in one transaction: committed on success, rolled back when the block raises."""
    with _pool(url).connection() as conn:
        yield conn


def _executemany(conn: psycopg.Connection, query: str | sql.Composed, rows: Iterable[tuple]) -> None:
    with conn.cursor() as cur:
        cur.executemany(query, rows)


def _lock(conn: psycopg.Connection, key: str) -> None:
    """Make transactions that use the same key run one after another, until this one ends."""
    conn.execute("SELECT pg_advisory_xact_lock(hashtext(%s))", (key,))


class RecipeRepo:
    def __init__(self, url: str):
        self.url = url

    def _conn(self):
        return connect(self.url)

    def get(self, recipe_id: int) -> Recipe | None:
        with self._conn() as conn:
            return self._load(conn, recipe_id)

    def get_many(self, ids: list[int]) -> dict[int, Recipe]:
        with self._conn() as conn:
            loaded = {i: self._load(conn, i) for i in set(ids)}
        return {i: r for i, r in loaded.items() if r is not None}

    def create(self, data: RecipeIn) -> Recipe:
        with self._conn() as conn:
            recipe_id = conn.execute(
                "INSERT INTO recipes (title, servings, steps_json, notes, updated_at, side)"
                " VALUES (%s, %s, %s, %s, %s, %s) RETURNING id",
                (data.title, data.servings, Jsonb(data.steps), data.notes, _now(), data.side),
            ).fetchone()["id"]
            self._write_meals(conn, recipe_id, data.meals)
            self._write_ingredients(conn, recipe_id, data.ingredients)
            return self._load(conn, recipe_id)

    def update(self, recipe_id: int, data: RecipeIn) -> Recipe | None:
        with self._conn() as conn:
            cur = conn.execute(
                "UPDATE recipes SET title = %s, servings = %s, steps_json = %s, notes = %s, updated_at = %s, side = %s"
                " WHERE id = %s",
                (data.title, data.servings, Jsonb(data.steps), data.notes, _now(), data.side, recipe_id),
            )
            if cur.rowcount == 0:
                return None
            conn.execute("DELETE FROM recipe_meals WHERE recipe_id = %s", (recipe_id,))
            self._write_meals(conn, recipe_id, data.meals)
            conn.execute("DELETE FROM ingredients WHERE recipe_id = %s", (recipe_id,))
            self._write_ingredients(conn, recipe_id, data.ingredients)
            return self._load(conn, recipe_id)

    def delete(self, recipe_id: int, today: date) -> bool:
        with self._conn() as conn:
            row = conn.execute("SELECT title FROM recipes WHERE id = %s", (recipe_id,)).fetchone()
            if row is None:
                return False
            dates = [
                r["date"].isoformat() for r in conn.execute(
                    "SELECT DISTINCT date FROM plan_entries WHERE recipe_id = %s AND date >= %s ORDER BY date",
                    (recipe_id, today),
                )
            ]
            if dates:
                raise InUseError("dish_in_use", [{"id": recipe_id, "name": row["title"], "dates": dates}])
            _remove_dish_from_plan(conn, recipe_id, row["title"])
            conn.execute("DELETE FROM recipes WHERE id = %s", (recipe_id,))
            return True

    @staticmethod
    def _write_meals(conn: psycopg.Connection, recipe_id: int, meals: list[str]) -> None:
        _executemany(
            conn,
            "INSERT INTO recipe_meals (recipe_id, position, meal_id) VALUES (%s, %s, %s)",
            [(recipe_id, pos, meal_id) for pos, meal_id in enumerate(meals)],
        )

    @staticmethod
    def _write_ingredients(conn: psycopg.Connection, recipe_id: int, ingredients: list[Ingredient]) -> None:
        _executemany(
            conn,
            "INSERT INTO ingredients (recipe_id, position, name, amount, unit, source, kifli_product_json)"
            " VALUES (%s, %s, %s, %s, %s, %s, %s)",
            [
                (recipe_id, pos, ing.name, ing.amount, ing.unit, ing.source,
                 Jsonb(ing.kifli_product.model_dump(mode="json")) if ing.kifli_product else None)
                for pos, ing in enumerate(ingredients)
            ],
        )

    @staticmethod
    def _load(conn: psycopg.Connection, recipe_id: int) -> Recipe | None:
        row = conn.execute("SELECT * FROM recipes WHERE id = %s", (recipe_id,)).fetchone()
        if row is None:
            return None
        ingredients = [
            Ingredient(
                name=i["name"], amount=i["amount"], unit=i["unit"], source=i["source"],
                kifli_product=KifliProduct.model_validate(i["kifli_product_json"])
                if i["kifli_product_json"] is not None else None,
            )
            for i in conn.execute(
                "SELECT * FROM ingredients WHERE recipe_id = %s ORDER BY position", (recipe_id,))
        ]
        meals = [
            m["meal_id"]
            for m in conn.execute(
                "SELECT meal_id FROM recipe_meals WHERE recipe_id = %s ORDER BY position", (recipe_id,))
        ]
        return Recipe(
            id=row["id"], title=row["title"], servings=row["servings"], steps=row["steps_json"],
            notes=row["notes"], ingredients=ingredients, updated_at=_timestamp(row["updated_at"]),
            meals=meals, side=row["side"],
        )

    def list(self) -> list[RecipeSummary]:
        with self._conn() as conn:
            rows = conn.execute(
                "SELECT r.id, r.title, r.servings, r.updated_at, r.side, COUNT(i.id) AS ingredient_count"
                " FROM recipes r LEFT JOIN ingredients i ON i.recipe_id = r.id"
                " GROUP BY r.id ORDER BY r.id"  # the sort below is stable: equal titles stay in id order
            ).fetchall()
            meals: dict[int, list[str]] = {}
            for m in conn.execute("SELECT recipe_id, meal_id FROM recipe_meals ORDER BY recipe_id, position"):
                meals.setdefault(m["recipe_id"], []).append(m["meal_id"])
        summaries = [
            RecipeSummary(**{**row, "updated_at": _timestamp(row["updated_at"])}, meals=meals.get(row["id"], []))
            for row in rows
        ]
        return sorted(summaries, key=lambda s: s.title.lower())


class PlanRepo:
    def __init__(self, url: str):
        self.url = url

    def list_range(self, start: date, end: date) -> list[PlanSlot]:
        with connect(self.url) as conn:
            slot_rows = conn.execute(
                "SELECT date, meal_id, not_cooking FROM plan_slots WHERE date BETWEEN %s AND %s"
                " ORDER BY date, meal_id",
                (start, end),
            ).fetchall()
            entries: dict[tuple[date, str], list[PlanEntry]] = {}
            for e in conn.execute(
                "SELECT date, meal_id, leftover, recipe_id, servings, cook, ingredients_json, ordered FROM plan_entries"
                " WHERE date BETWEEN %s AND %s ORDER BY date, meal_id, position",
                (start, end),
            ):
                entries.setdefault((e["date"], e["meal_id"]), []).append(PlanEntry(
                    leftover=e["leftover"], dish=e["recipe_id"], servings=e["servings"], cook=e["cook"],
                    ingredients=_INGREDIENTS.validate_python(e["ingredients_json"])
                    if e["ingredients_json"] is not None else None,
                    ordered=e["ordered"],
                ))
        slots = []
        for row in slot_rows:
            slot_entries = entries.get((row["date"], row["meal_id"]), [])
            if not row["not_cooking"] and not slot_entries:
                continue
            slots.append(PlanSlot(
                date=row["date"], meal=row["meal_id"], not_cooking=row["not_cooking"], entries=slot_entries,
            ))
        return slots

    def save_slot(self, day: date, meal_id: str, not_cooking: bool, entries: list[PlanEntry]) -> PlanSlot:
        with connect(self.url) as conn:
            # Two saves of one slot at once would otherwise both insert it, and one would fail on the primary key.
            _lock(conn, f"plan_slot {day} {meal_id}")
            conn.execute("DELETE FROM plan_slots WHERE date = %s AND meal_id = %s", (day, meal_id))
            if not_cooking or entries:
                conn.execute(
                    "INSERT INTO plan_slots (date, meal_id, not_cooking) VALUES (%s, %s, %s)",
                    (day, meal_id, not_cooking),
                )
                _executemany(
                    conn,
                    "INSERT INTO plan_entries"
                    " (date, meal_id, position, leftover, recipe_id, servings, cook, ingredients_json, ordered)"
                    " VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)",
                    [(day, meal_id, pos, e.leftover, e.dish, e.servings, e.cook,
                      None if e.ingredients is None else Jsonb(_INGREDIENTS.dump_python(e.ingredients, mode="json")),
                      e.ordered)
                     for pos, e in enumerate(entries)],
                )
        return PlanSlot(date=day, meal=meal_id, not_cooking=not_cooking, entries=entries)

    def mark_ordered(self, keys: list[tuple[date, str, int]]) -> None:
        """Set ordered on the placements (date, meal_id, recipe_id); one transaction. Leftovers untouched."""
        if not keys:
            return
        with connect(self.url) as conn:
            _executemany(
                conn,
                "UPDATE plan_entries SET ordered = true"
                " WHERE date = %s AND meal_id = %s AND recipe_id = %s AND NOT leftover",
                keys,
            )


# A slot counts when it is marked not cooking or holds at least one entry.
_COUNTING_SLOT = (
    "(s.not_cooking OR EXISTS"
    " (SELECT 1 FROM plan_entries e WHERE e.date = s.date AND e.meal_id = s.meal_id))"
)


def _remove_meals(conn: psycopg.Connection, removed: list[SettingItem], today: date) -> None:
    """Reject removing meals used today or later; otherwise archive past slots and clean up."""
    blocked = []
    for meal in removed:
        dates = [
            row["date"].isoformat() for row in conn.execute(
                f"SELECT s.date FROM plan_slots s WHERE s.meal_id = %s AND s.date >= %s AND {_COUNTING_SLOT}"
                " ORDER BY s.date",
                (meal.id, today),
            )
        ]
        if dates:
            blocked.append({"id": meal.id, "name": meal.name, "dates": dates})
    if blocked:
        raise InUseError("meal_in_use", blocked)
    for meal in removed:
        past = conn.execute(
            f"SELECT s.date, s.not_cooking FROM plan_slots s WHERE s.meal_id = %s AND {_COUNTING_SLOT}"
            " ORDER BY s.date",
            (meal.id,),
        ).fetchall()
        for slot in past:
            entries = [
                {"dish": row["title"], "leftover": row["leftover"]}
                for row in conn.execute(
                    "SELECT e.leftover, r.title FROM plan_entries e LEFT JOIN recipes r ON r.id = e.recipe_id"
                    " WHERE e.date = %s AND e.meal_id = %s ORDER BY e.position",
                    (slot["date"], meal.id),
                )
            ]
            conn.execute(
                "INSERT INTO plan_history (date, meal_name, not_cooking, entries_json) VALUES (%s, %s, %s, %s)",
                (slot["date"], meal.name, slot["not_cooking"], Jsonb(entries)),
            )
        conn.execute("DELETE FROM plan_slots WHERE meal_id = %s", (meal.id,))
        conn.execute("DELETE FROM recipe_meals WHERE meal_id = %s", (meal.id,))


def _remove_cooks(conn: psycopg.Connection, removed: list[SettingItem], today: date) -> None:
    """Reject removing team members who cook on today or later; otherwise clear them from past placements."""
    blocked = []
    for person in removed:
        dates = [
            row["date"].isoformat() for row in conn.execute(
                "SELECT DISTINCT date FROM plan_entries WHERE cook = %s AND date >= %s ORDER BY date",
                (person.id, today),
            )
        ]
        if dates:
            blocked.append({"id": person.id, "name": person.name, "dates": dates})
    if blocked:
        raise InUseError("cook_in_use", blocked)
    _executemany(conn, "UPDATE plan_entries SET cook = NULL WHERE cook = %s", [(p.id,) for p in removed])


def _remove_dish_from_plan(conn: psycopg.Connection, recipe_id: int, title: str) -> None:
    """Archive the dish's entries in past slots by name, then drop or blank them and remove emptied slots."""
    slots = conn.execute(
        "SELECT s.date, s.meal_id, COALESCE(m.name, s.meal_id) AS meal_name FROM plan_slots s"
        " LEFT JOIN meals m ON m.id = s.meal_id"
        " WHERE EXISTS (SELECT 1 FROM plan_entries e WHERE e.date = s.date AND e.meal_id = s.meal_id"
        " AND e.recipe_id = %s)"
        " ORDER BY s.date, m.position IS NULL, m.position, s.meal_id",
        (recipe_id,),
    ).fetchall()
    for slot in slots:
        key = (slot["date"], slot["meal_id"])
        lost = [
            {"dish": title, "leftover": row["leftover"]}
            for row in conn.execute(
                "SELECT leftover FROM plan_entries WHERE date = %s AND meal_id = %s AND recipe_id = %s"
                " ORDER BY position",
                (*key, recipe_id),
            )
        ]
        conn.execute(
            "INSERT INTO plan_history (date, meal_name, not_cooking, entries_json) VALUES (%s, %s, false, %s)",
            (slot["date"], slot["meal_name"], Jsonb(lost)),
        )
        conn.execute(
            "DELETE FROM plan_entries WHERE date = %s AND meal_id = %s AND recipe_id = %s AND NOT leftover",
            (*key, recipe_id),
        )
        has_dishless = conn.execute(
            "SELECT 1 FROM plan_entries WHERE date = %s AND meal_id = %s AND leftover AND recipe_id IS NULL",
            key,
        ).fetchone()
        if has_dishless:
            conn.execute(
                "DELETE FROM plan_entries WHERE date = %s AND meal_id = %s AND recipe_id = %s", (*key, recipe_id))
        else:
            conn.execute(
                "UPDATE plan_entries SET recipe_id = NULL WHERE date = %s AND meal_id = %s AND recipe_id = %s",
                (*key, recipe_id),
            )
        if not conn.execute("SELECT 1 FROM plan_entries WHERE date = %s AND meal_id = %s", key).fetchone():
            conn.execute("DELETE FROM plan_slots WHERE date = %s AND meal_id = %s", key)


class _OrderedList:
    """One ordered list of {id, name} items stored in its own table."""

    # Table names can't be bound as parameters, so only these fixed names are accepted.
    TABLES = frozenset({"meals", "team"})

    def __init__(self, url: str, table: str, id_prefix: str, defaults: list[SettingItem]):
        if table not in self.TABLES:
            raise ValueError(f"unknown table: {table}")
        self.url = url
        self.table = table
        self.id_prefix = id_prefix
        self.defaults = defaults
        self._has_defaults = False
        name = sql.Identifier(table)
        self._select = sql.SQL("SELECT id, name FROM {} ORDER BY position").format(name)
        self._delete = sql.SQL("DELETE FROM {}").format(name)
        self._insert = sql.SQL("INSERT INTO {} (id, position, name) VALUES (%s, %s, %s)").format(name)

    def list(self) -> list[SettingItem]:
        self._ensure_defaults()
        with connect(self.url) as conn:
            return self._load(conn)

    def save(
        self,
        items: list[SettingItemIn],
        on_remove: Callable[[psycopg.Connection, list[SettingItem]], None] | None = None,
    ) -> list[SettingItem]:
        self._ensure_defaults()
        with connect(self.url) as conn:
            _lock(conn, self.table)  # one save at a time: each replaces the whole table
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
            conn.execute(self._delete)
            self._write(conn, resolved)
            return self._load(conn)

    def _ensure_defaults(self) -> None:
        """Write the defaults if the table is empty, once per instance.

        In a transaction of its own, so a rejected request doesn't take the defaults with it.
        """
        if self._has_defaults:
            return
        with connect(self.url) as conn:
            _lock(conn, self.table)  # another process may be starting on the same empty database
            if not self._load(conn):
                self._write(conn, self.defaults)
        self._has_defaults = True

    def _write(self, conn: psycopg.Connection, items: list[SettingItem]) -> None:
        _executemany(conn, self._insert, [(item.id, pos, item.name) for pos, item in enumerate(items)])

    def _load(self, conn: psycopg.Connection) -> list[SettingItem]:
        rows = conn.execute(self._select).fetchall()
        return [SettingItem(id=row["id"], name=row["name"]) for row in rows]


class SettingsRepo:
    def __init__(self, url: str):
        self._meals = _OrderedList(url, "meals", "m_", DEFAULT_MEALS)
        self._team = _OrderedList(url, "team", "p_", DEFAULT_TEAM)

    def list_meals(self) -> list[SettingItem]:
        return self._meals.list()

    def save_meals(self, items: list[SettingItemIn], today: date) -> list[SettingItem]:
        return self._meals.save(items, on_remove=lambda conn, removed: _remove_meals(conn, removed, today))

    def list_team(self) -> list[SettingItem]:
        return self._team.list()

    def save_team(self, items: list[SettingItemIn], today: date) -> list[SettingItem]:
        return self._team.save(items, on_remove=lambda conn, removed: _remove_cooks(conn, removed, today))
