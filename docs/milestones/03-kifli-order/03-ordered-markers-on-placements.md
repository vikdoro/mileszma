# Ordered markers on placements

Status: done

Milestone 3, feature 3. Feature list: `docs/milestones/03-kifli-order/README.md` (see its Decisions: "Identifying a placement", "Editing the dish itself"). Plan: `docs/plan.md`, milestone 3, "Remember what was ordered". Builds on the plan API (`docs/milestones/01-meal-planner/03-meal-plan-api.md`) and the override field (`docs/milestones/02-dishes-and-ingredients/02-ingredient-override-in-the-plan-api.md`, which this spec follows for the column, migration and shape).

## Goal

Each placement carries an `ordered` flag: it was part of a cart the app filled. The plan API stores it, returns it, and keeps it when the slot is saved again with the flag sent back. A placement whose dish, servings or ingredient override changes no longer counts as ordered, so the next shop includes it again. Feature 4 uses the flag to leave ordered placements out of the shopping plan, feature 5 sets it when it fills the cart, feature 10 shows and clears it.

## Non-goals

- Setting the flag when a cart is filled (feature 5; it adds its own repo method, see Design).
- Skipping ordered placements in `POST /api/shopping/range/plan` (feature 4). This feature does not change any shopping endpoint: an ordered placement is still shopped.
- Any frontend change (feature 10; see "What feature 10 needs").
- Recording the flag in `plan_history`.
- Clearing the flag when the dish itself is edited in the editor (decided: it is not cleared).

## Behavior

### Shape

Every entry in a slot response (`GET /api/plan`, `PUT /api/plan/{date}/{meal}`) gets a sixth key, `ordered` (boolean), after `ingredients`:

```json
{ "leftover": false, "dish": 3, "servings": 6, "cook": null, "ingredients": null, "ordered": true }
```

Leftovers entries always have `ordered: false`.

Entry input (PUT body) gets an optional `ordered`: boolean, default `false`. Omitting it means `false`: a client that drops the field clears the flag (the decision says the client sends it back on every save).

### Identifying a placement

A slot can't hold the same dish twice as a placement (`duplicate_entry` keys on `(leftover, dish)`), so within one slot `(date, meal, dish)` identifies a placement. An incoming placement is matched to the stored **placement of the same dish in the same slot** (`date` and `meal` from the path), whatever its position. There is no positional matching. This gives:

- **Reorder** keeps every flag.
- **Removing** an entry drops it with its flag; the remaining entries keep theirs. Adding the dish back later (in any later PUT) starts not ordered.
- **Changing the dish** of a placement is, for the server, removing one dish and adding another: the new dish has no stored match, so it is not ordered even if the client copied `ordered: true` onto it.
- **Duplicate dishes** can't occur in one slot (422 `duplicate_entry`, unchanged). The same dish in another slot (other day or meal) is a different placement with its own flag.
- **Marking the slot not cooking** drops its entries and flags; placing the dish again starts not ordered.

### The rule on PUT

For each incoming placement (not leftovers), the stored `ordered` is `true` only when all of these hold, otherwise `false`:

1. The incoming entry has `ordered: true`.
2. The slot as stored before this PUT has a placement of the same dish.
3. Same servings: the effective servings are equal, where effective = the entry's `servings` if not `null`, else the dish's current default servings. Incoming servings are compared before the existing normalisation (an incoming `servings` equal to the dish default counts as the default). This makes sending the default number explicitly no change, and an override that has since become the dish default (because the dish was edited) no change either.
4. Same ingredient override: the incoming list after validation (the `Ingredient` model's normalisation: trimmed names, `kifli_product` dropped on `home` items) equals the stored list, item by item in order, all fields (including the whole `kifli_product`). `null` and `[]` differ; order matters.

The cook is not compared: changing only the cook keeps the flag.

Consequences, all deliberate:

- A client may set `ordered: true` on an **existing, unchanged** placement (single user, no reason to forbid it). This is also how tests mark a placement before feature 5 exists: write the slot, then write it again unchanged with `ordered: true`.
- A **brand-new placement** sent with `ordered: true` (no stored placement of that dish in that slot) is stored and returned with `ordered: false`. No error. Reason: under dish matching a new dish in the slot is indistinguishable from a changed dish, and a changed dish must not stay ordered.
- `ordered: false` (or omitted) on any placement clears it. This is the clear button of feature 10.
- Editing the dish (`PUT /api/recipes/{id}`: title, servings, ingredients) does not touch any flag, and a later slot PUT with the placement unchanged keeps it.
- A PUT rejected with 422 (any reason) changes nothing, flags included.

### Leftovers entries

- Always stored and returned with `ordered: false`.
- Input `ordered: false` (or omitted) is accepted, so a client that copies leftovers entries back keeps working.
- Input `ordered: true` on a leftovers entry is a 422 validation error (Pydantic step, same as `servings`/`cook`/`ingredients` on leftovers), nothing saved.

### Validation

`ordered` must be a JSON boolean or absent. `null`, arrays, objects and strings that Pydantic doesn't read as a boolean (e.g. `"maybe"`) give 422. (Pydantic's lax mode also accepts `"true"`, `1` and the like; that is fine and not tested.)

### Other writers

- **Deleting a dish** (`DELETE /api/recipes/{id}`, past placements only): the history record stays `{dish, leftover}` per entry, no `ordered` key; the deleted dish's placements go with their flags; other entries in those slots keep theirs. Leftovers entries turned dish-less stay `ordered: false`.
- **Removing a meal**: history unchanged, same shape.
- **Removing a team member** clears `cook` on past placements; flags stay (only the cook changed).

### Old data

Entries stored before this feature (no `ordered` column) read back with `ordered: false`; the database accepts the flag after the app starts on it. No other stored data changes. Flags survive a restart.

## Design

### `backend/app/models.py`

```python
class PlanEntryIn(BaseModel):
    ...
    ordered: bool = False
    # _consistent: a leftovers entry also rejects ordered=True

class PlanEntry(BaseModel):
    ...
    ingredients: list[Ingredient] | None = None
    ordered: bool = False
```

The default on `PlanEntry` keeps existing constructors valid and serialises the key as `false`.

### `backend/app/db.py`

- `SCHEMA`: add `ordered INTEGER NOT NULL DEFAULT 0` to `plan_entries`.
- `migrate(conn)`: if `plan_entries` lacks `ordered`, `ALTER TABLE plan_entries ADD COLUMN ordered INTEGER NOT NULL DEFAULT 0` (same pattern as `ingredients_json`; SQLite allows `NOT NULL` with a default on `ADD COLUMN`).
- `PlanRepo.save_slot`: write `int(e.ordered)`.
- `PlanRepo.list_range`: select `ordered`, return `bool(...)`.
- `_remove_dish_from_plan`, `_remove_meals`: no change (history shape stays). The `UPDATE ... SET recipe_id = NULL` for leftovers entries leaves `ordered` at 0, which leftovers always have.

### `backend/app/main.py`

`put_plan_slot`, after the existing checks (`unknown_meal`, `duplicate_entry`, `unknown_dish`, `unknown_cook`) and before building entries:

- Read the stored placements of the slot, e.g. `{e.dish: e for s in plan_repo.list_range(day, day) if s.meal == meal for e in s.entries if not e.leftover}` (or a small `PlanRepo.get_slot(day, meal)`; executor's choice).
- For each placement compute `ordered` with the rule above, using `dishes[e.dish].servings` as the default; leftovers get `False`. Put the comparison in one small helper (e.g. `_still_ordered(incoming: PlanEntryIn, stored: PlanEntry | None, default_servings: int) -> bool`) so the rule reads in one place.

Read and write are two connections; with one user that is fine (no lock needed).

Why match by dish and not by position: positions shift on every removal and reorder, which would clear or move flags wrongly; dish is already unique per slot.

Why compare effective servings and not the stored normalised value: the normalisation (`servings == default → null`) uses the dish's current default, so comparing raw stored values would clear the flag when the dish's default was edited to equal a placement's override, contradicting "editing the dish does not clear it".

### For feature 5 (not built here)

Feature 5 marks placements ordered server-side, e.g. `PlanRepo.mark_ordered(keys: list[tuple[date, str, int]])` setting `ordered = 1` for `(date, meal_id, recipe_id)` placements, in the same request after `add_to_cart` succeeds. It must not go through the PUT rule.

### What feature 10 needs (frontend, not built here)

- `frontend/src/api/types.ts`: `PlanEntry` gets `ordered?: boolean` (optional, like `ingredients`, so existing literals and test fixtures stay valid; responses always carry it).
- The slot helpers in `frontend/src/lib/picker.ts` (`withPlacement`, `withoutPlacement`, `withLeftover`, `withoutLeftover`, `withServings`, `withCook`, `withIngredients`, `withoutUnknownCooks`) copy entries with `{ ...e }`, so they already send `ordered` back unchanged at runtime; the server clears it where servings or the override changed. They must keep copying with a spread (never rebuild entries field by field), and new entries (`withPlacement`, `withLeftover`) must not set `ordered: true`.
- Clearing: a helper like `withoutOrdered(slot, dish)` that sends the placement with `ordered: false`.
- Its tests should pin that each helper keeps `ordered` on untouched entries.

## Test plan

- New `backend/tests/test_plan_ordered_api.py` (43 tests): new placement not ordered; `ordered: true` on an existing placement reads back, survives restart, and stays over repeated saves (with servings and override); `false` and omission clear; brand-new placement sent as ordered stored as not ordered, also next to an ordered one; dish change, remove-then-re-add, and not cooking drop it; servings changes clear (4 cases), sending the default servings keeps; override changes clear (add, reset, amount, order, `[]`↔`null`, to `[]`); an override equal after normalisation keeps; placements judged independently; cook change keeps; reorder, removing another entry, adding a leftovers entry keep; editing the dish (title, servings, ingredients) keeps, also on a later PUT, including an override that became the dish default; same dish in another day or meal is separate; a 422 PUT leaves flags unchanged; leftovers entries read back `false`, accept `false`, reject `true` with 422 (with and without dish); `ordered` must be a boolean (4 bad values); deleting a dish keeps history as `{dish, leftover}` and the other entry's flag; removing a past cook keeps the flag; a database with the milestone 2 `plan_entries` schema reads back `false` and then accepts and persists the flag.
- Existing tests changed deliberately (expected entries now include `"ordered": False`): `placement`/`leftover` helpers in `test_plan_api.py`, `test_plan_overrides_api.py`, `test_dish_deletion_api.py`, and three literal entries in `test_removals_api.py` (`test_past_only_cook_removed_and_placements_fall_back`). No other existing test changes.

Run before the change: 87 failed (43 in `test_plan_ordered_api.py`, 29 in `test_plan_api.py`, 13 in `test_plan_overrides_api.py`, 1 in `test_dish_deletion_api.py`, 1 in `test_removals_api.py`), 269 passed, 356 total. All failures are the missing `ordered` key or the missing 422s.

## Acceptance criteria

- [ ] `cd backend && uv run pytest` passes: 356 tests, none edited by the executor.
- [ ] A placement saved again unchanged with `ordered: true` reads back ordered; saving it again with the flag keeps it; changing its servings, override or dish clears it; changing only the cook keeps it.
- [ ] Slots stored before this feature read back with `ordered: false`; leftovers entries never carry `true`.
- [ ] Manual, on a copy of the real database (never the real `backend/data/app.db`; port 8000 may be taken, so use 8771). The database holds recipe 1 "Bread" and plan entries stored before this feature:
  1. `mkdir -p backend/data/scratch && cp backend/data/app.db backend/data/scratch/kifli-ordered.db`
  2. `cd backend && KIFLI_APP_DB=data/scratch/kifli-ordered.db uv run uvicorn app.main:app --host 127.0.0.1 --port 8771`
  3. `curl -s '127.0.0.1:8771/api/plan?start=2026-01-01&end=2027-12-31'`: every entry has `"ordered": false`.
  4. `curl -s -X PUT -H 'content-type: application/json' -d '{"entries":[{"dish":1}]}' 127.0.0.1:8771/api/plan/2027-02-01/ebed`, then the same with `{"dish":1,"ordered":true}`: the second response has `"ordered": true`.
  5. Restart the server; `curl -s '127.0.0.1:8771/api/plan?start=2027-02-01&end=2027-02-01'` still shows `"ordered": true`.
  6. PUT `{"entries":[{"dish":1,"servings":9,"ordered":true}]}` to the same slot: `"ordered": false`.
  7. PUT `{"entries":[{"leftover":true,"ordered":true}]}`: 422, and the GET from step 5 still shows the slot as step 6 left it (dish 1, servings 9, `"ordered": false`).
  8. Stop the server and delete the copy: `rm -r backend/data/scratch`.
