# Meal plan API

Status: done

Milestone 1, feature 3. Plan: `docs/plan.md` (Data model: Slot, Placement, Leftovers entry). Feature list: `docs/milestones/01-meal-planner/README.md`. Builds on feature 1 (`01-meals-and-team-settings-api.md`) and feature 2 (`02-dish-fields-meals-and-side.md`).

## Goal

Store the meal plan in SQLite and expose it through the backend API. The plan is a set of **slots**, each keyed by a date and a meal id. A slot is either "not cooking" or holds an ordered list of **entries**:

- a **placement**: a dish, with optional servings and cook overrides for that one occasion;
- a **leftovers entry**: "eating leftovers", optionally naming a dish.

The client writes one slot at a time and reads the plan back for a date range. Features 5 (suggestions), 8 (plan view) and 9 to 13 (editing) build on these shapes.

## Non-goals

- Any frontend work (types, client functions, views). Feature 8 adds the client side; feature 5 uses the shapes below.
- Guarding removal of meals and team members that the plan uses, and the history table (feature 4). In this feature, removing a meal through the settings just hides its slots from `GET` (see Behavior), and removing a team member leaves their id on existing placements.
- Ingredient overrides on a placement (milestone 2).
- Ordered/shopped markers (milestone 3).
- Deciding what deleting a dish should do to the plan (milestone 2). This feature only makes sure a deleted dish doesn't leave dangling ids behind (see Behavior, "Deleting a dish").
- Renaming anything in the recipe API: paths stay `/api/recipes`, models stay `Recipe*`, the table stays `recipes`. The plan API calls the field `dish`, and its value is a recipe id.
- A limit on the length of a requested range.

## Behavior

### Shapes

A **slot** (response):

```json
{
  "date": "2026-12-07",
  "meal": "ebed",
  "not_cooking": false,
  "entries": [
    { "leftover": false, "dish": 3, "servings": 6, "cook": null },
    { "leftover": false, "dish": 5, "servings": null, "cook": "p_1a2b3c4d" },
    { "leftover": true, "dish": 2, "servings": null, "cook": null }
  ]
}
```

- `date`: ISO date `YYYY-MM-DD`.
- `meal`: meal id from the meals setting.
- `not_cooking`: `true` means the slot is handled without cooking; `entries` is then `[]`.
- `entries`: in the order they were written. Every entry always has all four keys.
  - Placement: `leftover: false`, `dish` a recipe id, `servings` an int ≥ 1 or `null` (= the dish's default), `cook` a team member id or `null` (= the main user, i.e. the first team member).
  - Leftovers entry: `leftover: true`, `dish` a recipe id or `null`, `servings: null`, `cook: null`.

A **slot input** (PUT body):

```json
{ "not_cooking": false, "entries": [ { "dish": 3, "servings": 6 }, { "leftover": true } ] }
```

- `not_cooking`: bool, default `false`.
- `entries`: array of entry inputs, default `[]`.
- Entry input: `leftover` bool (default `false`), `dish` int or `null` (default `null`), `servings` int ≥ 1 or `null` (default `null`), `cook` string or `null` (default `null`).

### Endpoints

- `GET /api/plan?start=YYYY-MM-DD&end=YYYY-MM-DD` → `200`, JSON array of slots with `start <= date <= end` (both inclusive), ordered by date, then by the meal's position in the meals setting. Only stored slots are returned; a date/meal with nothing in it is simply absent.
- `PUT /api/plan/{date}/{meal}` with a slot input → replaces that slot entirely, `200` with the saved slot (the same object a later `GET` returns for it).
  - If the input is empty (`not_cooking: false` and no entries), the slot is removed: the response is `{"date": ..., "meal": ..., "not_cooking": false, "entries": []}` and the slot no longer appears in `GET`. Removing a slot that doesn't exist is the same `200`.
- Everything saved survives an app restart on the same database file.

### Normalisation on write

Overrides are stored only when they differ from the default:

- A placement's `servings` equal to the dish's current `servings` is stored (and returned) as `null`.
- A placement's `cook` equal to the current main user's id (first item of `GET /api/settings/team`) is stored (and returned) as `null`.

Decision: a `null` means "follow the default". If the dish's servings or the main user change later, untouched placements follow along; stored overrides are not rewritten.

### Validation

`422`, nothing saved (the stored slot, if any, is unchanged):

| Case | Response |
|---|---|
| `start`/`end`/path `date` missing or not a valid ISO date (`2026-13-01`, `holnap`) | FastAPI validation error (any 422 body) |
| Body not an object of the shape above; `servings` < 1 or not an int; `dish` not an int | FastAPI validation error |
| A placement (`leftover` false) without a `dish` | FastAPI validation error |
| A leftovers entry with `servings` or `cook` set (not `null`) | FastAPI validation error |
| `not_cooking: true` with a non-empty `entries` | FastAPI validation error |
| `start` after `end` | `{"detail": "bad_range"}` |
| Path `meal` not in the current meals setting | `{"detail": "unknown_meal"}` |
| Two entries with the same `leftover` and `dish` (two placements of one dish, or two leftovers entries naming the same dish or both no dish) | `{"detail": "duplicate_entry"}` |
| A `dish` (placement or leftovers entry) that is not an existing recipe | `{"detail": "unknown_dish"}` |
| A `cook` that is not in the current team | `{"detail": "unknown_cook"}` |

Check order: Pydantic validation, then `unknown_meal`, `duplicate_entry`, `unknown_dish`, `unknown_cook`.

A leftovers entry and a placement of the same dish in one slot are allowed (they differ in `leftover`).

### Meals removed from the settings

Until feature 4, a meal can be removed while it has slots. Those slots stay in the database but `GET /api/plan` leaves out any slot whose meal is not in the current meals setting. Writing to such a meal is `422 unknown_meal`.

### Deleting a dish

`DELETE /api/recipes/{id}` removes every plan entry naming that dish (placements and leftovers entries). A slot left with no entries and not marked not cooking no longer appears in `GET`. (Milestone 2 will decide the real behaviour; this only keeps the plan free of dangling ids.)

## Design

### `backend/app/models.py`

```python
class PlanEntryIn(BaseModel):
    leftover: bool = False
    dish: int | None = None
    servings: int | None = Field(default=None, ge=1)
    cook: str | None = None

    @model_validator(mode="after")
    def _consistent(self) -> "PlanEntryIn":
        # placement needs a dish; leftovers entry has no servings/cook
        ...

class PlanEntry(BaseModel):
    leftover: bool
    dish: int | None
    servings: int | None
    cook: str | None

class PlanSlotIn(BaseModel):
    not_cooking: bool = False
    entries: list[PlanEntryIn] = Field(default_factory=list)

    @model_validator(mode="after")
    def _either(self) -> "PlanSlotIn":
        # not_cooking with entries is invalid
        ...

class PlanSlot(BaseModel):
    date: date            # serialised as "YYYY-MM-DD"
    meal: str
    not_cooking: bool
    entries: list[PlanEntry]
```

Use `datetime.date` (import it so it doesn't clash with the field name, e.g. `import datetime as dt` and `date: dt.date`).

### `backend/app/db.py`

- Add to `SCHEMA`:

  ```sql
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
      FOREIGN KEY (date, meal_id) REFERENCES plan_slots(date, meal_id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS plan_entries_slot ON plan_entries(date, meal_id, position);
  ```

  No foreign key from `meal_id` to `meals` or from `cook` to `team`: `SettingsRepo` deletes and reinserts every row on save, which would cascade or fail. The `recipe_id` cascade implements "Deleting a dish". Existing databases get both tables through `CREATE TABLE IF NOT EXISTS`; no migration step is needed.

- New `class PlanRepo` (same file, same `connect` helper; `__init__` runs `SCHEMA` and `migrate` like the other repos):

  ```python
  class PlanRepo:
      def __init__(self, path: str): ...
      def list_range(self, start: date, end: date) -> list[PlanSlot]: ...
      def save_slot(self, day: date, meal_id: str, not_cooking: bool, entries: list[PlanEntry]) -> PlanSlot: ...
  ```

  - `save_slot` takes already validated and normalised entries. In one transaction: delete the slot row (cascades to its entries); if `not_cooking` or `entries`, insert the slot row and the entries with `position` = index. Return the slot as given (an empty one when removed).
  - `list_range` returns stored slots in the range ordered by `date`, `meal_id`, with entries by `position`, and leaves out slots with `not_cooking = 0` and no entries (left behind by a dish delete). Ordering by the meals setting and hiding removed meals happen in the route, which knows the settings.
  - Dates are stored as ISO strings, so `BETWEEN ? AND ?` on `date` works.

### `backend/app/main.py`

- `plan_repo = PlanRepo(db_path)` next to `repo` and `settings` (not `plan`: that name is taken by the shopping route `async def plan` inside `create_app`).
- New section `# --- Plan ---`:
  - `GET /api/plan` with `start: date` and `end: date` query params (both required) → `bad_range` check, `plan_repo.list_range`, then drop slots whose meal isn't in `settings.list_meals()` and sort by `(date, meal position)`.
  - `PUT /api/plan/{day}/{meal}` with `day: date`, `meal: str`, `body: PlanSlotIn` → run the checks in the order above, normalise each entry (`servings` equal to the dish's servings → `None`; `cook` equal to `settings.list_team()[0].id` → `None`), then `plan_repo.save_slot(...)`. Look dishes up with `repo.get_many`.
- Validation lives in the route, as `_check_meals` does for dishes, so `PlanRepo` stays independent of settings and recipes.

## Test plan

`backend/tests/test_plan_api.py` (pytest, `client` fixture from `tests/conftest.py`, plus `new_client(db_path)` for restart tests). Each test creates its dishes through `POST /api/recipes` and, where needed, a second team member through `PUT /api/settings/team`.

- Round trip: a slot with two placements (one with a servings override, one with a non-main cook) is returned by the PUT and by `GET /api/plan` unchanged, and survives a restart.
- Leftovers: an entry with no dish, one with a dish, and a leftovers entry alongside a placement; a leftovers entry and a placement of the same dish in one slot.
- Not cooking round trip; switching a not-cooking slot back to entries.
- Normalisation: servings equal to the dish default and a cook equal to the main user are returned and stored as `null`.
- PUT replaces the whole slot; entry order is kept.
- Empty input removes the slot (and returns the empty slot); removing a missing slot is `200`.
- Range: inclusive bounds, slots outside are left out, ordering by date then meal setting order (including after reordering the meals), `start == end` works, empty range returns `[]`.
- A meal removed from the settings hides its slots from `GET`.
- Deleting a dish removes its entries; a slot left empty disappears; other entries of that slot stay.
- 422: unknown meal, unknown dish (placement and leftovers entry), unknown cook, duplicate entry, placement without dish, leftovers entry with servings or cook, `not_cooking` with entries, servings 0, invalid date in path and query, missing query params, `start > end` (`bad_range`); after a failed PUT the stored slot is unchanged.

Run before the change: all 42 tests in `test_plan_api.py` fail with `404` (no `/api/plan` routes); the other 168 tests pass.

## Acceptance criteria

- [ ] `cd backend && uv run pytest` passes (all tests, including `tests/test_plan_api.py`, with no existing test changed).
- [ ] Writing a slot with two placements, one with a servings override and one with a non-main cook, then reading the range returns it unchanged.
- [ ] A servings override equal to the dish default, or a cook equal to the main user, is not stored.
- [ ] A placement or leftovers entry naming an unknown dish, or a cook not in the team, is rejected with 422; an empty slot is removed.
- [ ] Manual (uses a copy of the real database, which holds recipes 1 "Bread" and 2 "majom", both 4 servings, and a team of one, `me`):
  1. `mkdir -p backend/data/scratch && cp backend/data/app.db backend/data/scratch/kifli-plan.db` (`backend/data/` is gitignored).
  2. `cd backend && KIFLI_APP_DB=data/scratch/kifli-plan.db uv run uvicorn app.main:app --host 127.0.0.1 --port 8000`
  3. `curl -X PUT -H 'content-type: application/json' -d '[{"id":"me","name":"Én"},{"name":"Anna"}]' 127.0.0.1:8000/api/settings/team` and note Anna's id (`p_…`).
  4. `curl -X PUT -H 'content-type: application/json' -d '{"entries":[{"dish":1,"servings":6},{"dish":2,"servings":4,"cook":"<Anna id>"},{"leftover":true}]}' 127.0.0.1:8000/api/plan/2026-12-07/ebed` returns the slot with `servings: 6` on dish 1, `servings: null` and Anna's id on dish 2, and the leftovers entry.
  5. Restart the server; `curl '127.0.0.1:8000/api/plan?start=2026-12-01&end=2026-12-31'` returns that one slot unchanged.
  6. The same PUT with `"dish":999` returns 422 `{"detail":"unknown_dish"}`; with `"cook":"p_nobody"` returns 422 `{"detail":"unknown_cook"}`.
  7. `curl -X PUT -H 'content-type: application/json' -d '{}' 127.0.0.1:8000/api/plan/2026-12-07/ebed` returns the empty slot and the range GET returns `[]`.
  8. Delete the copy: `rm -r backend/data/scratch`.
