# Shopping plan from a plan range

Status: done

Milestone 3, feature 2. Feature list: `docs/milestones/03-kifli-order/README.md` (terms "contributing placement" and "dish without ingredients" are defined there). Plan: `docs/plan.md` (milestone 3). Shopping maths and endpoints: `docs/recipe-cart-app.md` ("Shopping plan"). Selection overrides: `01-ingredient-overrides-in-the-shopping-maths.md`. Plan storage: `docs/milestones/01-meal-planner/03-meal-plan-api.md`, override on a placement: `docs/milestones/02-dishes-and-ingredients/02-ingredient-override-in-the-plan-api.md`.

## Goal

Add an endpoint that takes a date range, turns every contributing placement in it into a shopping selection (its servings, its ingredient override when it has one), runs the existing shopping maths, and returns the plan together with the dishes without ingredients in that range. Each `uses` entry carries the placement's date, so the review screen (feature 7) can say which days use a product.

## Non-goals

- Ordered markers, skipping ordered placements, an `include_ordered` flag, a skipped list (features 3 and 4). Every placement in the range counts here.
- A cart endpoint for a range (feature 5). `POST /api/shopping/cart` is unchanged.
- Any frontend change (features 6 to 8). The frontend ignores the new fields.
- Dates on `home_items`; meal names on `uses`.
- Removing the hand-picked `POST /api/shopping/plan` (still used by the current page).

## Behavior

### `POST /api/shopping/range/plan`

Request body:

```json
{ "start": "2026-12-07", "end": "2026-12-11", "pack_overrides": { "75933": 3 }, "refresh": false }
```

- `start`, `end`: ISO dates, both required, both inclusive. Any dates are allowed, past ones too. `start > end` → `422` with detail `bad_range` (same as `GET /api/plan`). Missing or malformed dates → `422` from request validation.
- `pack_overrides`: optional, default `{}`, same meaning as in `ShoppingRequest`.
- `refresh`: optional, default `false`, same meaning as on `POST /api/shopping/plan` (when true and Kifli is connected, fetch fresh price and stock for every product in the range, dish lists and overrides alike; nothing is stored).

Response `200`: the `ShoppingPlan` shape plus one key:

```json
{ "lines": [...], "home_items": [...], "total_cost": 1030,
  "dishes_without_ingredients": [ { "dish_id": 5, "title": "Rakott krumpli", "dates": ["2026-12-08", "2026-12-10"] } ] }
```

### Which placements contribute

- Slots with a date in `[start, end]` whose meal is in the current meal settings (slots of other meals are ignored, as `GET /api/plan` ignores them).
- A not-cooking slot contributes nothing (it has no entries).
- A leftovers entry contributes nothing, with or without a dish, and never appears in `dishes_without_ingredients`.
- Every other entry (a placement) contributes one selection:
  - `recipe_id` = the entry's dish;
  - `servings` = the entry's `servings` when set, otherwise the dish's current default `servings`;
  - `ingredients` = the entry's override when it is not `null` (including `[]`), otherwise absent, so the planner uses the dish's current list (feature 1 rules: an override is scaled by `servings / dish.servings`);
  - `date` = the slot's date.
- A placement whose dish no longer exists is skipped (it cannot happen through the API; dish deletion removes placements).
- Selections are ordered by date, then the meal's position in the meal settings, then the entry's position in the slot. That order is the order of each line's `uses` (planner rule: selection order).
- The same dish on several days gives one selection per placement; the planner sums them per product, so the line's `required` and `packs` equal those of `POST /api/shopping/plan` given the same selections.

### `uses[].date`

- `Use` gets `date`: the date of the placement that produced it, `null` when the selection had no date.
- `ShoppingSelection` gets an optional `date` (default `null`). The planner copies it to every `Use` of that selection. `POST /api/shopping/plan` and `POST /api/shopping/cart` accept it; the current frontend does not send it, so their `uses` carry `"date": null`.

### `dishes_without_ingredients`

- A contributing placement whose effective list is empty: its override is `[]`, or it has no override and the dish's ingredient list is empty.
- A placement with a non-empty override is not counted, even if the dish's own list is empty; a placement with `[]` is counted even if the dish's list is not empty.
- Each dish appears once: `dish_id`, the dish's current `title`, and `dates`, the distinct dates of its counted placements in ascending order (a dish counted twice on one day lists that day once).
- The list is ordered by first date, then title.
- These placements still go through the planner; they add no lines and no home items.

### Empty range

A range with no contributing placements returns `{"lines": [], "home_items": [], "total_cost": 0, "dishes_without_ingredients": []}` with `200`. It is not an error and needs no Kifli connection, even with `refresh: true`.

## Design

- `backend/app/models.py`:
  - `ShoppingSelection.date: dt.date | None = None`.
  - `Use.date: dt.date | None = None`.
  - `RangeShoppingRequest(BaseModel)`: `start: dt.date`, `end: dt.date`, `pack_overrides: dict[int, int] = {}`, `refresh: bool = False`. (Decision: a POST body, not query parameters, because feature 5 sends the user's pack overrides and the two endpoints should take the same body.)
  - `DishWithoutIngredients(BaseModel)`: `dish_id: int`, `title: str`, `dates: list[dt.date]`.
  - `RangeShoppingPlan(ShoppingPlan)`: adds `dishes_without_ingredients: list[DishWithoutIngredients]`.
- `backend/app/planner.py`:
  - `plan_shopping`: pass `date=sel.date` into each `Use`. Nothing else changes.
  - New pure function `selections_from_slots(slots: list[PlanSlot], dishes: dict[int, Recipe], meal_order: list[str]) -> tuple[list[ShoppingSelection], list[DishWithoutIngredients]]` applying the rules above (`meal_order` is the list of meal ids in settings order; slots of other meals are dropped). Keeping it pure lets feature 4 add the ordered filter in one place.
- `backend/app/main.py`: `POST /api/shopping/range/plan` → check the range, `plan_repo.list_range(start, end)`, load the dishes with `repo.get_many`, call `selections_from_slots`, build a `ShoppingRequest(selections=..., pack_overrides=..., refresh=...)`, reuse `_plan(req, req.refresh)` (refresh and 404 logic already there), return `RangeShoppingPlan(**plan.model_dump(), dishes_without_ingredients=...)`. (Decision: path `/api/shopping/range/plan` so feature 5 can add `/api/shopping/range/cart` beside it.)
- `docs/recipe-cart-app.md`: in "Shopping plan", mention the optional `date` on a selection and on `uses`, and add a line for the range endpoint pointing to this spec.

## Test plan

New file `backend/tests/test_shopping_range_api.py` (API level, real SQLite in `tmp_path`, `FakeGateway`):

- Same dish on two days, one with a servings override: summed `required`, `packs`, `leftover`, two `uses` with their dates and amounts; equal to `POST /api/shopping/plan` with the same selections.
- Not-cooking slot and leftovers entries (with and without dish) add nothing; a placement beside a leftovers entry still counts.
- Placement with an override uses the override (scaled), the dish's list is ignored; `[]` override adds nothing.
- Home items from placements carry the dish title.
- Range bounds are inclusive and placements outside are ignored; a past range works.
- `uses` order follows date, then meal order, then entry position.
- `pack_overrides` applied; `refresh: true` takes fresh prices for dish and override products; `refresh: false` keeps the snapshot.
- `dishes_without_ingredients`: listed once with distinct sorted dates; dish with ingredients not listed; `[]` override listed; non-empty override on an empty dish not listed; leftovers never listed; ordering by first date then title.
- Empty range → empty plan, with `refresh: true` and Kifli disconnected too.
- `start > end` → 422 `bad_range`; missing `end` → 422.
- `ShoppingSelection.date` on `POST /api/shopping/plan` is copied to `uses[].date`; absent → `null`.

Existing test deliberately changed: `backend/tests/test_shopping_overrides.py::test_api_plan_uses_override` compares a whole `uses` entry, which now also has `"date": None` (already edited by the spec author). All other existing tests stay unchanged.

## Acceptance criteria

- [ ] `cd backend && uv run pytest` passes: 313 tests (286 existing, one of them edited by the spec author, see above, plus 27 in `test_shopping_range_api.py`), none edited by the executor. Before implementation: 28 failed, 285 passed (the 27 new tests fail on 404 for the missing route or the missing `date` key; `test_api_plan_uses_override` fails on the missing `date` key).
- [ ] Two placements of one dish on two days, one with a servings override, give the summed quantities and pack counts.
- [ ] Not-cooking slots and leftovers add nothing; an override is used when present.
- [ ] Each dish without ingredients is listed once with its dates; an empty range gives an empty plan.
- [ ] `cd frontend && npm test` still passes (no frontend change expected).
- [ ] Manual (a copy of the real database; port 8000 may be taken, use 8772):
  1. `mkdir -p backend/data/scratch && cp backend/data/app.db backend/data/scratch/m3-f2.db`
  2. `cd backend && KIFLI_APP_DB=data/scratch/m3-f2.db uv run uvicorn app.main:app --host 127.0.0.1 --port 8772`
  3. The copy (checked on 2026-12-07) holds: 12-07 Tízórai "Bread"; 12-07 Ebéd "majom" and "Bread"; 12-08 Reggeli not cooking; 12-08 Tízórai "sada" (one home ingredient "sada"); 12-08 Ebéd "sds" and 12-08 Uzsonna "asd" (both without ingredients). "Bread" = 1 pcs of Kifli 81087, "majom" = 5 pcs of Kifli 80848, all 4 servings, no overrides.
  4. `curl -s -X POST -H 'content-type: application/json' -d '{"start":"2026-12-07","end":"2026-12-08"}' 127.0.0.1:8772/api/shopping/range/plan` returns: line 81087 with two `uses` (1 pcs each) dated `2026-12-07` (its `required` is 0 with warning `unit_mismatch`, because the dish uses pcs and the product's pack is 750 g: the existing unit rule, not this feature); line 80848 with `required` 5 and one use dated `2026-12-07`; home item "sada" with recipe title "sada"; `dishes_without_ingredients` = `asd` then `sds`, each with `["2026-12-08"]`.
  5. The same call with `"start":"2026-12-09","end":"2026-12-10"` returns an empty plan and an empty `dishes_without_ingredients`.
  6. The same call with `start` after `end` returns 422 `bad_range`.
  7. Stop the server and `rm backend/data/scratch/m3-f2.db`.
