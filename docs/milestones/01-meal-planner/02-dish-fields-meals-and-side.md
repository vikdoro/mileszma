# Dish fields: meals it suits and side

Status: done

Milestone 1, feature 2. Plan: `docs/plan.md` (Dish, Sides in suggestions). Feature list: `docs/milestones/01-meal-planner/README.md`. Builds on feature 1 (`01-meals-and-team-settings-api.md`).

## Goal

Turn the existing recipe record into a dish by adding two fields:

- `meals`: the ids of the meals (from the meals setting) the dish suits. Empty means it suits every meal.
- `side`: `"none"`, `"is_side"` (couscous, rice) or `"needs_side"` (a main saved without its side).

Existing recipes are migrated to `meals: []` and `side: "none"`. Feature 5 (suggestions) uses both fields, feature 7 edits them, and feature 4 will remove a deleted meal from every dish.

## Non-goals

- Renaming anything in the API or code: the endpoints stay `/api/recipes`, the models stay `Recipe`/`RecipeIn`/`RecipeSummary`, the tables stay `recipes`/`ingredients`. Only the UI says "étel" (feature 6).
- Any UI to view or edit `meals` or `side` (feature 7).
- What happens to dishes when a meal is removed from the settings (feature 4). In this feature a removed meal id can stay in a dish's `meals`; it is only rejected on the next create or update that sends it.
- A default for `servings`. It stays required on create and update. Feature 10 sends the default from the client (see Open questions).
- Normalising the order of `meals` to the settings order.

## Behavior

### Shapes

`RecipeIn` (POST and PUT body) gains two optional fields:

```json
{
  "title": "Lecsó",
  "servings": 4,
  "meals": ["ebed", "vacsora"],
  "side": "needs_side"
}
```

- `meals`: array of meal id strings, default `[]`. Stored and returned in the order given.
- `side`: one of `"none"`, `"is_side"`, `"needs_side"`, default `"none"`.
- `steps`, `notes`, `ingredients` already default to empty, so `{"title": "Rántotta", "servings": 2}` is a valid body. Keep it that way.

`Recipe` (GET one, POST and PUT responses) and `RecipeSummary` (GET list items) both include `meals` and `side`. The summary keys are now exactly `id, title, servings, ingredient_count, updated_at, meals, side`.

PUT replaces the whole dish as before: if the body leaves out `meals` or `side`, they are reset to `[]` / `"none"`. (That is why the frontend editor must send the loaded values back; see Design.)

### Validation (`422`, nothing saved)

| Case | Response |
|---|---|
| `side` not one of the three values (including `null`, `""`, a number, wrong case) | FastAPI validation error (any 422 body) |
| `meals` not an array of strings (a string, `[1]`, `[null]`, an object) | FastAPI validation error |
| The same meal id twice in `meals` | `{"detail": "duplicate_meal"}` |
| A meal id not in the current meals setting (`GET /api/settings/meals`) | `{"detail": "unknown_meal"}` |

- The meals check runs against the meals setting at the time of the request, so an id added through `PUT /api/settings/meals` is accepted straight away and a removed one is rejected.
- Check order: Pydantic validation, then `duplicate_meal`, then `unknown_meal`, then (PUT only) `404 recipe_not_found` for a missing dish. A PUT to a missing dish with valid meals is still `404`.
- On PUT, a 422 leaves the stored dish unchanged, including `updated_at`.

### Migration

- A fresh database gets the new columns/tables from `SCHEMA`.
- An existing database (from before feature 1 or after it) opens with all recipes intact: title, servings, steps, notes, ingredients and `updated_at` unchanged, and every recipe reads back with `meals: []` and `side: "none"`.
- The migration is idempotent: opening the same database again changes nothing and keeps values saved since.

## Design

### `backend/app/models.py`

```python
Side = Literal["none", "is_side", "needs_side"]

class RecipeIn(BaseModel):
    ...                                   # existing fields unchanged
    meals: list[str] = Field(default_factory=list)
    side: Side = "none"

class RecipeSummary(BaseModel):
    ...                                   # existing fields
    meals: list[str]
    side: Side
```

`Recipe(RecipeIn)` picks the fields up by inheritance. `meals: list[str]` with Pydantic's default (lax) mode would reject `1` and `None` items already; keep it as `list[str]` (do not add `StrictStr` unless a test needs it).

### `backend/app/db.py`

- `side` lives on the `recipes` row; `meals` lives in a join table, so feature 4 can drop a removed meal with one `DELETE ... WHERE meal_id = ?`.
- In `SCHEMA`:
  - Add `side TEXT NOT NULL DEFAULT 'none'` to `CREATE TABLE IF NOT EXISTS recipes` (fresh databases).
  - Add:

    ```sql
    CREATE TABLE IF NOT EXISTS recipe_meals (
        recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
        position INTEGER NOT NULL,
        meal_id TEXT NOT NULL,
        PRIMARY KEY (recipe_id, meal_id)
    );
    ```

    No foreign key to `meals`: `SettingsRepo.save_meals` deletes and reinserts every meal row, which would cascade.
- Migration for existing `recipes` tables, in a module-level `migrate(conn)` called right after `conn.executescript(SCHEMA)` in `RecipeRepo.__init__` (and in `SettingsRepo.__init__`, so both entry points agree): if `PRAGMA table_info(recipes)` has no `side` column, run `ALTER TABLE recipes ADD COLUMN side TEXT NOT NULL DEFAULT 'none'`. `recipe_meals` needs no migration: `CREATE TABLE IF NOT EXISTS` creates it empty, which reads as `meals: []`.
- `create` / `update`: write `side` in the `INSERT` / `UPDATE`, and replace the dish's `recipe_meals` rows (`DELETE` then insert with `position` = index), in the same transaction as the ingredients.
- `_load`: read `side` from the row and `meals` with `SELECT meal_id FROM recipe_meals WHERE recipe_id = ? ORDER BY position`.
- `list`: add `r.side` to the query and fill `meals` per summary (one extra query over `recipe_meals` ordered by `recipe_id, position`, grouped in Python, is fine).
- `delete`: the cascade removes the `recipe_meals` rows (`PRAGMA foreign_keys = ON` is already set in `connect`).

### `backend/app/main.py`

- New helper inside `create_app`:

  ```python
  def _check_meals(meals: list[str]) -> None:
      if len(set(meals)) != len(meals):
          raise HTTPException(422, "duplicate_meal")
      known = {m.id for m in settings.list_meals()}
      if any(m not in known for m in meals):
          raise HTTPException(422, "unknown_meal")
  ```

- Call it first in `create_recipe` and `update_recipe`, before touching the repo. Decision: validation lives in the route, not in `RecipeRepo`, so the repo stays independent of the settings.

### Frontend (keep the editor from wiping the new fields)

The current editor builds a fresh `RecipeIn` on save; without a change, every save from the UI would reset `meals` and `side`.

- `frontend/src/api/types.ts`: `export type Side = "none" | "is_side" | "needs_side";`, add `meals: string[]; side: Side;` to `Recipe` (so `RecipeIn` gets them through `Omit`) and to `RecipeSummary`.
- `frontend/src/pages/RecipeEditPage.tsx`: hold `meals` and `side` in state (defaults `[]` and `"none"`), set them from the loaded recipe, and include them in the save body. No visible UI change.
- Fix any frontend test fixtures that build `Recipe` / `RecipeSummary` objects and no longer typecheck by adding `meals: []` and `side: "none"`. Don't change what those tests assert.

## Test plan

`backend/tests/test_dish_fields_api.py` (pytest, `client` fixture plus `new_client(db_path)` for restart and migration tests):

- Migration: a raw-`sqlite3` database with the old `recipes`/`ingredients` schema (with and without the feature 1 settings tables) and two recipes opens with every old field intact and `meals: []`, `side: "none"` on GET one and GET list; values saved after migrating survive a second open.
- Create with only `title` and `servings`: empty ingredients, steps, notes, meals and `side: "none"`, and GET returns the same object.
- Create and update store and return `meals` (in the given order) and `side`; all three side values are accepted; PUT without the fields resets them; a meal id added through the settings is accepted; values survive a restart; the list includes both fields; delete still works.
- 422: bad side values, malformed `meals`, `duplicate_meal`, `unknown_meal` on create and on update (stored dish unchanged), a meal removed from the settings; PUT with valid meals to a missing dish is 404.

`backend/tests/test_recipes_api.py::test_list_sorted_case_insensitive`: the expected summary key set now includes `meals` and `side` (updated with this spec).

Run before the change: 27 tests in `test_dish_fields_api.py` fail (missing `meals`/`side` keys, no 422), the rest pass.

## Acceptance criteria

- [ ] `cd backend && uv run pytest` passes, with no test changed beyond what this spec already did.
- [ ] `cd frontend && npm run build` and `cd frontend && npx vitest run` pass.
- [ ] An existing database opens with all recipes intact, each with `meals: []` and `side: "none"`.
- [ ] Create and update accept and return `meals` and `side`; an unknown side value or a meal id not in the meals setting is rejected with 422.
- [ ] A dish can be created with only a title and servings.
- [ ] Manual: `cp backend/data/app.db /tmp/kifli-dish.db` (the real database with existing recipes; if it is missing, create two recipes through the UI first), then `cd backend && KIFLI_APP_DB=/tmp/kifli-dish.db uv run uvicorn app.main:app --port 8000`; `curl localhost:8000/api/recipes` lists every recipe with `"meals":[]` and `"side":"none"`; `curl -X POST -H 'content-type: application/json' -d '{"title":"Kuszkusz","servings":2,"side":"is_side","meals":["ebed","vacsora"]}' localhost:8000/api/recipes` returns 201 with those values; the same with `"meals":["brunch"]` returns 422 `{"detail":"unknown_meal"}`.
- [ ] Manual: with the frontend running against that server, open an existing dish in the editor, set the side via the curl PUT first (`"side":"needs_side","meals":["ebed"]`), then change only its title in the editor and save; `curl localhost:8000/api/recipes/<id>` still shows `"side":"needs_side"` and `"meals":["ebed"]`.

## Open questions

- Should `servings` get a server-side default so a dish can be created with only a title (feature 10)? This spec keeps it required and expects the client to send a default.
