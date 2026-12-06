# Meals and team settings API

Status: done

Milestone 1, feature 1. Plan: `docs/plan.md` (Meals setting, Team setting). Feature list: `docs/milestones/01-meal-planner/README.md`.

## Goal

Store the two configurable lists of the meal planner in SQLite and expose them through the backend API:

- **Meals**: the ordered list of eating occasions in a day. Defaults to Reggeli, Tízórai, Ebéd, Uzsonna, Vacsora.
- **Team**: the ordered list of people who cook. The first one is the main user. Defaults to one person.

Later features key plan slots by meal id and placement cooks by team member id, so ids are stable strings that never change when an item is renamed or moved.

## Non-goals

- Any frontend work (types, client functions, sheets). Features 7, 8, 14 and 15 add those.
- Guarding removal of a meal or team member that the plan uses, and the history table. That is feature 4. In this feature a removal just removes the item.
- Dish fields that refer to meals (feature 2) and the plan itself (feature 3).
- Uniqueness of names. Two meals or two people may share a name.

## Behavior

### Shapes

A **setting item** (both lists use it):

```json
{ "id": "ebed", "name": "Ebéd" }
```

- `id`: string, assigned by the server, never changes.
- `name`: string, leading and trailing whitespace stripped, 1 to 100 characters after stripping.

A **setting item input** (the PUT body elements): `{ "id": "ebed" | null, "name": "Ebéd" }`. `id` may be omitted or `null` for a new item.

### Defaults on a fresh database

- Meals, in this order:

  | id | name |
  |---|---|
  | `reggeli` | Reggeli |
  | `tizorai` | Tízórai |
  | `ebed` | Ebéd |
  | `uzsonna` | Uzsonna |
  | `vacsora` | Vacsora |

- Team: `[{ "id": "me", "name": "Én" }]`.
- Defaults are written once, when the database is created (the table is empty). They are never re-added after that. Because both lists can never be saved empty (see below), "table is empty" reliably means "fresh database".
- An existing database from before this feature (recipes only) opens fine: the new tables are created, seeded with the defaults, and the recipes are untouched.

### Endpoints

- `GET /api/settings/meals` → `200`, the meals as a JSON array of setting items, in order.
- `PUT /api/settings/meals` with a JSON array of setting item inputs → replaces the whole list, `200` with the saved list in the new order.
- `GET /api/settings/team` → `200`, the team as a JSON array of setting items, in order. The first item is the main user.
- `PUT /api/settings/team` with a JSON array of setting item inputs → replaces the whole list, `200` with the saved list.

PUT semantics (identical for both lists):

- The array order is the new order.
- An item with an `id` that is in the current list keeps that id and takes the given name (rename).
- An item without an `id` (missing or `null`) is new: the server assigns a fresh id that doesn't collide with any other id in the saved list. Format: `m_<8 lowercase hex chars>` for meals, `p_<8 lowercase hex chars>` for team members (e.g. from `secrets.token_hex(4)`), retried on the (unlikely) collision.
- A current item whose id is absent from the body is removed.
- Changes are atomic: on any error nothing is saved.
- Everything saved is returned unchanged by a later `GET`, including after the app restarts on the same database file.

Errors (`422`, nothing saved):

| Case | Detail |
|---|---|
| Empty array (no meals / no team members) | FastAPI validation error (any 422 body) |
| A name that is empty or only whitespace, or longer than 100 characters | FastAPI validation error |
| Body is not an array of `{id?, name}` objects | FastAPI validation error |
| An `id` that is not in the current list | `{"detail": "unknown_id"}` |
| The same `id` twice in the body | `{"detail": "duplicate_id"}` |

Decision: an empty meals list is rejected like an empty team. A plan with no meals has no rows, and the "fresh database" seeding relies on the tables never being empty.

Decision: clients can't choose ids for new items. That keeps ids unique and lets the server rely on "given id = existing item".

## Design

### `backend/app/models.py`

```python
SettingName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]

class SettingItemIn(BaseModel):
    id: str | None = None
    name: SettingName

class SettingItem(BaseModel):
    id: str
    name: str

SettingItemsIn = Annotated[list[SettingItemIn], Field(min_length=1)]
```

### `backend/app/db.py`

- Add the tables to `SCHEMA`:

  ```sql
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
  ```

- Constants `DEFAULT_MEALS` and `DEFAULT_TEAM` as lists of `SettingItem`, matching the tables above.
- Pull the connection context manager out of `RecipeRepo` into a module-level `connect(path)` (same pragmas, same commit/close behaviour) so a second repo can share it; `RecipeRepo._conn` calls it.
- New `class SettingsRepo`:

  ```python
  class SettingsRepo:
      def __init__(self, path: str): ...           # runs SCHEMA, seeds empty tables with defaults
      def list_meals(self) -> list[SettingItem]: ...
      def save_meals(self, items: list[SettingItemIn]) -> list[SettingItem]: ...
      def list_team(self) -> list[SettingItem]: ...
      def save_team(self, items: list[SettingItemIn]) -> list[SettingItem]: ...
  ```

  - Implement once, parameterised by table name, id prefix and defaults (a private helper or a small inner class), and expose the four methods above.
  - `save_*` raises `SettingsError("unknown_id")` / `SettingsError("duplicate_id")` (a new `ValueError` subclass in `db.py`) before writing anything. Otherwise, in one transaction: delete rows whose id is not kept, upsert each item with `position` = its index, and return the reloaded list.
  - Seeding: in `__init__`, for each table, insert the defaults only when `SELECT COUNT(*)` is 0.
- `RecipeRepo` and `SettingsRepo` use the same database file. Both run `SCHEMA`, which is idempotent.

### `backend/app/main.py`

- In `create_app`, `settings = SettingsRepo(db_path)` next to `repo`.
- New section `# --- Settings ---` with the four routes. `PUT` handlers take `body: SettingItemsIn` and map `SettingsError` to `HTTPException(422, str(err))`.
- Response models: `list[SettingItem]`.

## Test plan

`backend/tests/test_settings_api.py` (pytest, uses the existing `client` fixture from `tests/conftest.py`, plus an app factory on a shared `tmp_path` db for restart tests):

- Fresh database: default meals in order with their ids; team of one `{"id": "me", "name": "Én"}`.
- Meals: rename keeps the id; reorder; add (new id assigned, `m_` + 8 hex, unique); remove; all returned by the PUT and by a following GET.
- Team: the same for rename, add (`p_` prefix), reorder, remove.
- Persistence: changes to both lists survive a new `create_app` on the same database file, and defaults are not re-added.
- Names are stripped of surrounding whitespace.
- 422 for: empty meals list, empty team, empty name, whitespace-only name, name over 100 characters, unknown id, duplicate id; after each, a GET returns the list unchanged.
- An existing recipes-only database (the old `recipes` and `ingredients` tables created and a recipe inserted with raw `sqlite3` before the app is created) opens with the recipe intact and the default settings.
- Independence: saving meals doesn't change the team and vice versa.

## Acceptance criteria

- [ ] `cd backend && uv run pytest` passes (all tests, including `tests/test_settings_api.py`, with no existing test changed).
- [ ] `GET /api/settings/meals` on a fresh database returns the five defaults in order; `GET /api/settings/team` returns one person.
- [ ] Renaming, adding, removing and reordering meals or team members is saved and returned unchanged after a restart.
- [ ] An empty team, an empty meals list or a meal/person with an empty name is rejected with 422 and nothing changes.
- [ ] Manual: `cd backend && KIFLI_APP_DB=/tmp/kifli-settings.db uv run uvicorn app.main:app --port 8000`, then `curl localhost:8000/api/settings/meals` shows the five defaults; `curl -X PUT -H 'content-type: application/json' -d '[{"id":"ebed","name":"Ebéd"},{"name":"Éjféli nasi"}]' localhost:8000/api/settings/meals` returns two meals; restart the server and the GET still returns those two.
