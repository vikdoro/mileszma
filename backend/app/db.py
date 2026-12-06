"""SQLite storage for recipes. See docs/recipe-cart-app.md#design (Database)."""

import json
import sqlite3
from contextlib import contextmanager
from datetime import UTC, datetime
from pathlib import Path

from app.models import Ingredient, KifliProduct, Recipe, RecipeIn, RecipeSummary

SCHEMA = """
CREATE TABLE IF NOT EXISTS recipes (
    id INTEGER PRIMARY KEY,
    title TEXT NOT NULL,
    servings INTEGER NOT NULL,
    steps_json TEXT NOT NULL,
    notes TEXT NOT NULL,
    updated_at TEXT NOT NULL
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
"""


def _now() -> str:
    return datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


class RecipeRepo:
    def __init__(self, path: str):
        self.path = path
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        with self._conn() as conn:
            conn.executescript(SCHEMA)

    @contextmanager
    def _conn(self):
        conn = sqlite3.connect(self.path)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        try:
            with conn:
                yield conn
        finally:
            conn.close()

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
                "INSERT INTO recipes (title, servings, steps_json, notes, updated_at) VALUES (?, ?, ?, ?, ?)",
                (data.title, data.servings, json.dumps(data.steps), data.notes, _now()),
            )
            self._write_ingredients(conn, cur.lastrowid, data.ingredients)
            return self._load(conn, cur.lastrowid)

    def update(self, recipe_id: int, data: RecipeIn) -> Recipe | None:
        with self._conn() as conn:
            cur = conn.execute(
                "UPDATE recipes SET title = ?, servings = ?, steps_json = ?, notes = ?, updated_at = ? WHERE id = ?",
                (data.title, data.servings, json.dumps(data.steps), data.notes, _now(), recipe_id),
            )
            if cur.rowcount == 0:
                return None
            conn.execute("DELETE FROM ingredients WHERE recipe_id = ?", (recipe_id,))
            self._write_ingredients(conn, recipe_id, data.ingredients)
            return self._load(conn, recipe_id)

    def delete(self, recipe_id: int) -> bool:
        with self._conn() as conn:
            return conn.execute("DELETE FROM recipes WHERE id = ?", (recipe_id,)).rowcount > 0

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
        return Recipe(
            id=row["id"], title=row["title"], servings=row["servings"], steps=json.loads(row["steps_json"]),
            notes=row["notes"], ingredients=ingredients, updated_at=row["updated_at"],
        )

    def list(self) -> list[RecipeSummary]:
        with self._conn() as conn:
            rows = conn.execute(
                "SELECT r.id, r.title, r.servings, r.updated_at, COUNT(i.id) AS ingredient_count"
                " FROM recipes r LEFT JOIN ingredients i ON i.recipe_id = r.id"
                " GROUP BY r.id"
            ).fetchall()
        summaries = [RecipeSummary(**dict(row)) for row in rows]
        return sorted(summaries, key=lambda s: s.title.lower())
