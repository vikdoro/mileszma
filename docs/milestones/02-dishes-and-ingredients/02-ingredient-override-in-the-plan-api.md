# Ingredient override in the plan API

Status: done

Milestone 2, feature 2. Feature list: `docs/milestones/02-dishes-and-ingredients/README.md`. Plan: `docs/plan.md` (Data model: Placement, `ingredients`). Builds on milestone 1 feature 3 (`docs/milestones/01-meal-planner/03-meal-plan-api.md`) and feature 4 (`04-removing-meals-and-team-members-safely.md`). Ingredient shape and rules: `docs/recipe-cart-app.md`, `backend/app/models.py` (`Ingredient`).

## Goal

Let a placement carry an optional **override**: a replacement ingredient list used for that one occasion instead of its dish's list (leave one out, change an amount, swap a product). The plan API stores it with the slot and returns it unchanged. It is validated exactly like a dish's ingredients. Later features build the editor (from a placement) and use the override in the shopping plan (milestone 3).

## Non-goals

- Any frontend change (types, client, UI). The client already copies entries with a spread (`frontend/src/lib/picker.ts`), so an override it didn't touch survives its PUTs once the UI exists; the `PlanEntry` type gets `ingredients` in the feature that edits it.
- Showing that a placement differs from its dish, or diffing an override against the dish.
- Using overrides in shopping (milestone 3) or recording them in `plan_history` (history entries stay `{dish, leftover}`).
- Deleting a dish that the plan uses (feature 3). Today's cascade stays: deleting the dish removes its entries, overrides included.
- A separate endpoint for overrides. The override travels in the slot PUT like `servings` and `cook`.

## Behavior

### Shapes

Every entry in a slot response gets a fifth key, `ingredients`:

```json
{ "leftover": false, "dish": 3, "servings": 6, "cook": null,
  "ingredients": [
    { "name": "Joghurt", "amount": 300, "unit": "g", "source": "kifli", "kifli_product": { "product_id": 75933, "...": "..." } },
    { "name": "Liszt", "amount": 500, "unit": "g", "source": "kifli", "kifli_product": { "product_id": 5001, "...": "..." } }
  ] }
```

- `ingredients`: `null` = no override (the placement uses its dish's list), or an array of ingredients in the dish's `Ingredient` shape (`name`, `amount`, `unit`, `source`, `kifli_product`), in the order written.
- `[]` is a valid override, distinct from `null`: "this occasion needs no ingredients".
- Leftovers entries always have `ingredients: null`.

Entry input (PUT body) gets an optional `ingredients`: array of ingredient inputs or `null`, default `null`. Omitting it and sending `null` mean the same: no override.

### Rules

- **Frozen copy.** The override is the full list as sent, not a diff. Editing or re-saving the dish later does not change it, and the dish is never changed by an override. Other placements of the same dish are unaffected.
- **No normalisation against the dish.** Unlike `servings` and `cook`, an override equal to the dish's current list is stored as given, not turned into `null`. (Decision: the override is a snapshot; comparing lists would make it silently follow later dish edits, which contradicts the frozen-copy rule.)
- **Per-ingredient normalisation is the dish's.** Each ingredient goes through the same `Ingredient` model as a dish: names are trimmed, a `home` ingredient's `kifli_product` is dropped (returned as `null`), a missing `kifli_product` key reads as `null`.
- **Replacing clears.** PUT replaces the whole slot, so writing a placement with `ingredients` omitted or `null` clears its earlier override.
- **Old data.** Entries stored before this feature (no override column) read back with `ingredients: null`, and the database accepts overrides after the app starts on it. No other stored data changes.
- **Persistence.** Overrides survive an app restart on the same database file.

### Validation

`422`, nothing saved (the stored slot is unchanged). All are FastAPI validation errors (any 422 body), checked in the Pydantic step before `unknown_meal`, `duplicate_entry`, `unknown_dish`, `unknown_cook`:

| Case | Example |
|---|---|
| Any override ingredient that a dish would reject: Kifli ingredient without `kifli_product` or without `amount`; unknown `unit`; `amount` without `unit` or the reverse; `amount` ≤ 0; blank or over-100-char `name`; `source` not `home`/`kifli`; not an object | `{"dish": 3, "ingredients": [{"name": "Joghurt", "amount": 200, "unit": "cup", "source": "home"}]}` |
| `ingredients` not an array or `null` | `{"dish": 3, "ingredients": {"name": "Só", "source": "home"}}` |
| A leftovers entry with `ingredients` set to anything but `null` (`[]` included) | `{"leftover": true, "ingredients": []}` |

A leftovers entry with `"ingredients": null` is accepted. Duplicate detection (`duplicate_entry`) still keys on `(leftover, dish)` only.

## Design

### `backend/app/models.py`

```python
class PlanEntryIn(BaseModel):
    leftover: bool = False
    dish: int | None = None
    servings: int | None = Field(default=None, ge=1)
    cook: str | None = None
    ingredients: list[Ingredient] | None = None
    # _consistent: a leftovers entry rejects servings, cook, and ingredients that are not None

class PlanEntry(BaseModel):
    leftover: bool
    dish: int | None
    servings: int | None
    cook: str | None
    ingredients: list[Ingredient] | None = None
```

Reusing `Ingredient` gives the dish's validation and normalisation with no new rules. The default on `PlanEntry` keeps existing constructors (e.g. in `db.py`) valid while still serialising the key as `null`.

### `backend/app/db.py`

- Add `ingredients_json TEXT` (nullable) to `plan_entries` in `SCHEMA`. `NULL` = no override; otherwise a JSON array of ingredient objects (`[i.model_dump(mode="json") for i in ingredients]`, so `[]` is stored as `'[]'`, not `NULL`).
- `migrate(conn)`: if `plan_entries` lacks `ingredients_json`, `ALTER TABLE plan_entries ADD COLUMN ingredients_json TEXT`. Same pattern as the existing `side` migration; runs from every repo's `__init__` after `SCHEMA`.
- `PlanRepo.save_slot`: write `ingredients_json` for each entry (`None` when `e.ingredients is None`).
- `PlanRepo.list_range`: select `ingredients_json` and parse it back to `list[Ingredient]` (e.g. `TypeAdapter(list[Ingredient]).validate_json`) or `None`.
- Why a JSON column and not rows in a table: the override is a frozen snapshot read and written only as a whole with its entry, `kifli_product` is already stored as JSON in `ingredients`, and the entry row (with its cascades from slot and dish) owns it, so no extra table or keys are needed.

### `backend/app/main.py`

`put_plan_slot`: pass `ingredients=None if e.leftover else e.ingredients` into each `PlanEntry` (the model already rejects leftovers with an override). No new route, no new check, no change to `servings`/`cook` normalisation.

## Test plan

- New `backend/tests/test_plan_overrides_api.py` (31 tests): round trip (one ingredient left out, one amount changed, one product swapped) via PUT, GET and restart; no override → `null` (placement and leftovers); explicit `null`; `null` and omission clear an earlier override; `[]` kept and distinct from `null`, also after restart; override equal to the dish list still stored; frozen when the dish is edited, other placement of the dish unaffected; the dish itself unchanged; per-ingredient normalisation (trimmed name, home drops product); mixed with servings/cook overrides and a leftovers entry; deleting the dish removes the overridden placement; 422 for 11 invalid ingredients and for a non-array, stored slot unchanged; 422 for leftovers entries with a list or `[]` (with and without dish); leftovers entry with `null` accepted; a database with the milestone 1 `plan_entries` schema reads back with `null` and then accepts and persists overrides.
- `backend/tests/test_plan_api.py` and `backend/tests/test_removals_api.py`: expected entries now include `"ingredients": None` (helpers `placement`/`leftover` and three literal entries). No other change to existing tests.

Run before the change: 59 failed (29 in `test_plan_overrides_api.py`, 29 in `test_plan_api.py`, 1 in `test_removals_api.py`), 199 passed, 258 total. The 2 new tests that already pass (`test_override_does_not_change_the_dish`, `test_deleting_the_dish_removes_overridden_placements`) are regression guards.

## Acceptance criteria

- [ ] `cd backend && uv run pytest` passes: 258 tests, none edited by the executor.
- [ ] A placement written with an override (one ingredient left out, one amount changed, one product swapped) reads back unchanged; a placement without one reads `ingredients: null`.
- [ ] An override with a Kifli ingredient lacking a product or amount, or a bad unit, is rejected with 422; a leftovers entry with ingredients is rejected with 422.
- [ ] Sending `ingredients: null` clears an override; slots stored before this feature still read back, with `ingredients: null`.
- [ ] Manual (a copy of the real database, which holds recipes 1 "Bread" (ingredient "bread", 1 pcs, Kifli product 81087) and 2 "majom" (ingredient "banán", 5 pcs, Kifli product 80848), and three plan entries stored before this feature; port 8000 is taken by another process, so use 8770):
  1. `mkdir -p backend/data/scratch && cp backend/data/app.db backend/data/scratch/kifli-override.db`
  2. `cd backend && KIFLI_APP_DB=data/scratch/kifli-override.db uv run uvicorn app.main:app --host 127.0.0.1 --port 8770`
  3. `curl -s '127.0.0.1:8770/api/plan?start=2026-01-01&end=2027-12-31'` returns the two existing 2026-12-07 slots (`tizorai`: dish 1; `ebed`: dishes 2 and 1), every entry with `"ingredients": null`.
  4. `curl -s -X PUT -H 'content-type: application/json' -d '{"entries":[{"dish":2,"ingredients":[{"name":"banán","amount":3,"unit":"pcs","source":"home"},{"name":"Só","source":"home"}]}]}' 127.0.0.1:8770/api/plan/2027-01-04/ebed` returns the slot with that two-item list (`kifli_product: null`, `amount`/`unit` null on "Só").
  5. `curl -s 127.0.0.1:8770/api/recipes/2` still shows the dish's one ingredient "banán", 5 pcs, Kifli.
  6. Restart the server; the range GET from step 3 (or `start=2027-01-04&end=2027-01-04`) returns the override unchanged.
  7. The PUT from step 4 with `"source":"kifli"` on "banán" and no `kifli_product` returns 422; with `"unit":"cup"` returns 422; `{"entries":[{"leftover":true,"ingredients":[]}]}` returns 422. The GET still shows the step 4 override.
  8. The PUT from step 4 with `"ingredients":null` returns the placement with `"ingredients": null`.
  9. Stop the server and delete the copy: `rm -r backend/data/scratch`.
