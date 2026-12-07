# Leaving ordered placements out of the shopping plan

Status: done

Milestone 3, feature 4. Feature list: `docs/milestones/03-kifli-order/README.md` (terms "contributing placement", "ordered placement", "dish without ingredients"). Builds on feature 2 (`02-shopping-plan-from-a-plan-range.md`: `POST /api/shopping/range/plan`, `selections_from_slots`) and feature 3 (`03-ordered-markers-on-placements.md`: the `ordered` flag on plan entries).

## Goal

`POST /api/shopping/range/plan` leaves ordered placements out by default, so a range that was already shopped is not bought twice. It reports each placement it left out (dish, date, meal; the count is the list's length) so the shopping page (feature 6) can say "N placements left out as already ordered" and offer to include them. An `include_ordered` option shops them too. Feature 5 (fill the cart) will reuse the same filter.

## Non-goals

- Setting the flag when a cart is filled (feature 5).
- Any frontend change (features 6 and 10).
- `POST /api/shopping/plan` and `POST /api/shopping/cart` (hand-picked): unchanged, no new field, ordered flags play no part.
- Partly ordered placements, or "leftovers from ordered days" (backlog).

## Behavior

### Request

`RangeShoppingRequest` gets `include_ordered: bool = False`:

```json
{ "start": "2026-12-07", "end": "2026-12-11", "pack_overrides": {}, "refresh": false, "include_ordered": false }
```

Omitted means `false`. A non-boolean that Pydantic doesn't read as a boolean (`null`, `"maybe"`, `[]`, `{}`) → `422` from request validation. Everything else in the request is as in feature 2.

### Response

`RangeShoppingPlan` gets one more key, `skipped_ordered`, after `dishes_without_ingredients`:

```json
{ "lines": [...], "home_items": [...], "total_cost": 515, "dishes_without_ingredients": [...],
  "skipped_ordered": [ { "dish_id": 3, "title": "Tzatziki", "date": "2026-12-07", "meal": "ebed" } ] }
```

- One item per skipped placement (not per dish): the same dish ordered on two days or in two meals gives two items. "How many" is `len(skipped_ordered)`; there is no separate count field (decided: it would only repeat the length).
- `title` is the dish's current title; `meal` is the slot's meal id.
- Order: the selection order of feature 2 (date, then the meal's position in the meal settings, then the entry's position in the slot).
- Always present; `[]` when nothing was skipped, and always `[]` when `include_ordered` is `true`.

### Which placements are skipped

With `include_ordered: false`, a placement that feature 2 would turn into a selection is skipped when its entry has `ordered: true`. Skipped means:

- it adds no selection: no lines, no `uses`, no home items, no cost, for both the dish's list and an override;
- it is not counted in `dishes_without_ingredients` (decided: an ordered placement was already dealt with when its cart was filled, so listing it as missing would be noise; it still shows up in `skipped_ordered`, and including ordered placements lists it again);
- it is listed in `skipped_ordered`.

Only placements that feature 2 would count can be skipped, so the list never holds: slots outside the range or of a meal not in the settings, not-cooking slots, leftovers entries (they are never ordered anyway), placements whose dish no longer exists.

A dish without ingredients that has an ordered and an unordered placement in the range is listed in `dishes_without_ingredients` with only the unordered dates.

With `include_ordered: true`, the result is exactly what feature 2 gives when no placement is marked (ordered placements count like any other, in their usual place in `uses`), and `skipped_ordered` is `[]`.

A placement whose flag was cleared by feature 3's rule (its dish, servings or override changed after ordering) is not ordered and is shopped as usual.

### Everything ordered

A range whose contributing placements are all ordered returns `200` with `lines: []`, `home_items: []`, `total_cost: 0`, `dishes_without_ingredients: []` and `skipped_ordered` filled. Like any empty plan it needs no Kifli connection, even with `refresh: true`.

## Design

### `backend/app/models.py`

```python
class RangeShoppingRequest(BaseModel):
    ...
    include_ordered: bool = False

class SkippedPlacement(BaseModel):
    dish_id: int
    title: str
    date: dt.date
    meal: str

class RangeShoppingPlan(ShoppingPlan):
    dishes_without_ingredients: list[DishWithoutIngredients]
    skipped_ordered: list[SkippedPlacement]
```

### `backend/app/planner.py`

The filter lives only in `selections_from_slots` (feature 5 calls it too):

```python
def selections_from_slots(
    slots: list[PlanSlot], dishes: dict[int, Recipe], meal_order: list[str], include_ordered: bool = False,
) -> tuple[list[ShoppingSelection], list[DishWithoutIngredients], list[SkippedPlacement]]:
```

In the existing loop, after the leftovers / missing-dish `continue`: if `entry.ordered and not include_ordered`, append a `SkippedPlacement(dish_id=dish.id, title=dish.title, date=slot.date, meal=slot.meal)` and `continue` before the selection and the empty-list check. Return the triple. The default `False` matches the endpoint default.

### `backend/app/main.py`

- `range_plan`: pass `req.include_ordered`, unpack three values, return `RangeShoppingPlan(**shopping_plan.model_dump(), dishes_without_ingredients=without, skipped_ordered=skipped)`.
- Optional cleanup (the double load noted in the feature 2 check): `range_plan` loads the dishes with `repo.get_many`, then `_plan` loads them again. Give `_plan` an optional `recipes: dict[int, Recipe] | None = None`; when given, use it instead of calling `repo.get_many` (the missing-recipe check stays and runs against it). `range_plan` passes the dict it already loaded. A superset (dishes of skipped placements and leftovers) is fine: `plan_shopping` only reads the selections' dishes. With `refresh`, `_plan` fetches fresh prices for every dish in `recipes`, so pass only the dishes of the selections (e.g. `{s.recipe_id: dishes[s.recipe_id] for s in selections}`) to keep refresh from fetching products of skipped placements, matching today's behaviour. Do it only if it stays this small; behaviour must not change and no test covers it.

### `docs/recipe-cart-app.md`

In "Shopping plan", where the range endpoint line points to feature 2's spec, add `include_ordered` and `skipped_ordered` with a pointer to this spec.

## Test plan

New `backend/tests/test_shopping_range_ordered_api.py` (27 tests; API level, real SQLite in `tmp_path`, `FakeGateway`; a placement is marked ordered by writing its slot, then writing it again unchanged with `ordered: true`, per feature 3):

- One ordered, one unordered: only the unordered is shopped (lines, home items, cost), one skipped item with dish, title, date, meal. Nothing ordered → `skipped_ordered: []`.
- Same dish ordered on one day and planned on another; ordered and unordered in one slot; ordered placement with an override (override products absent).
- Skipped list: one item per placement, order by date, meal order, position; ordered placements outside the range not reported; leftovers never reported; title is the current dish title; a placement changed after ordering is shopped again.
- `include_ordered: true` shops both and gives `[]`; equals the plan of the same placements with no markers (second database); omitted and `false` both skip; non-boolean → 422 (4 values).
- Everything ordered → exact empty response with the skipped list; also with Kifli disconnected and `refresh: true`.
- Dishes without ingredients: an ordered one is not listed; ordered and unordered placements list only the unordered date; an ordered `[]` override not listed; `include_ordered` lists all dates.
- `POST /api/shopping/plan` has no `skipped_ordered`.
- Pure `selections_from_slots`: default skips ordered (selections, without, skipped list); `include_ordered=True` keeps all and returns `[]`.

Existing test deliberately changed (by the spec author): `backend/tests/test_shopping_range_api.py`, the `EMPTY` constant gets `"skipped_ordered": []`. That makes 4 of its tests fail before implementation (`test_not_cooking_and_leftovers_add_nothing`, `test_empty_range_needs_no_kifli`, `test_empty_range`, `test_leftovers_of_dish_without_ingredients_not_listed`). No other existing test changes.

Run before implementation: `cd backend && uv run pytest -q` → 29 failed, 354 passed, 383 total. The 25 failing new tests fail on the missing `skipped_ordered` key, the ignored `include_ordered` (200 instead of 422, ordered placements still shopped), or `selections_from_slots` not taking `include_ordered` / returning two values. Two new tests already pass (non-regression: the hand-picked plan has no new key; `include_ordered` equals an unmarked plan).

## Acceptance criteria

- [ ] `cd backend && uv run pytest` passes: 383 tests, none edited by the executor.
- [ ] A range with one ordered and one unordered placement shops only the unordered one and reports one skipped, with its dish and date.
- [ ] `include_ordered: true` shops both.
- [ ] A range where everything is ordered returns an empty plan with `skipped_ordered` filled.
- [ ] The ordered filter is only in `selections_from_slots`.
- [ ] `cd frontend && npm test` still passes (no frontend change expected).
- [ ] Manual, on a copy of the real database (never the real `backend/data/app.db`; port 8000 may be taken, use 8773). The copy (checked on 2026-12-07) holds, all 4 servings, no overrides, nothing ordered: 12-07 Ebéd "majom" (dish 2) then "Bread" (dish 1); 12-07 Tízórai "Bread"; 12-08 Reggeli not cooking; 12-08 Ebéd "sds" (dish 3, no ingredients); 12-08 Tízórai "sada" (dish 10, one home ingredient "sada", no amount); 12-08 Uzsonna "asd" (dish 7, no ingredients). Units checked against the products: "majom" = 5 pcs of Kifli 80848, which has **no pack size** (so its line is `required` 5, `unit` pcs, `packs` 1, warning `unknown_pack_size`); "Bread" = 1 pcs of Kifli 81087, whose pack is **750 g**, so the units don't match and its line has `required` 0 with warning `unit_mismatch` (existing unit rule, not this feature); on the 2026-12-07 copy it also carries `unavailable` (the product is out of stock), in both the default and the `include_ordered: true` run. Don't read pack numbers as feature results beyond those.
  1. `mkdir -p backend/data/scratch && cp backend/data/app.db backend/data/scratch/m3-f4.db`
  2. `cd backend && KIFLI_APP_DB=data/scratch/m3-f4.db uv run uvicorn app.main:app --host 127.0.0.1 --port 8773`
  3. Mark the 12-07 Ebéd placements and the 12-08 Uzsonna placement ordered (they are stored unchanged, so `ordered: true` sticks):
     `curl -s -X PUT -H 'content-type: application/json' -d '{"entries":[{"dish":2,"ordered":true},{"dish":1,"ordered":true}]}' 127.0.0.1:8773/api/plan/2026-12-07/ebed` and
     `curl -s -X PUT -H 'content-type: application/json' -d '{"entries":[{"dish":7,"ordered":true}]}' 127.0.0.1:8773/api/plan/2026-12-08/uzsonna`; both responses show `"ordered": true` on those entries.
  4. `curl -s -X POST -H 'content-type: application/json' -d '{"start":"2026-12-07","end":"2026-12-08"}' 127.0.0.1:8773/api/shopping/range/plan`: no line for 80848; line 81087 with one `uses` entry dated 2026-12-07 (the Tízórai "Bread"); home item "sada"; `dishes_without_ingredients` = only `sds` with `["2026-12-08"]`; `skipped_ordered` = majom 2026-12-07 ebed, Bread 2026-12-07 ebed, asd 2026-12-08 uzsonna (3 items, in that order).
  5. The same call with `"include_ordered":true`: line 80848 back (`required` 5 pcs, `packs` 1, `unknown_pack_size`); line 81087 with two `uses` dated 2026-12-07; `dishes_without_ingredients` = `asd` then `sds`, each `["2026-12-08"]`; `skipped_ordered: []`. This equals the feature 2 manual result.
  6. The same call as step 4 with `"start":"2026-12-07","end":"2026-12-07"` after also marking Tízórai: `curl -s -X PUT -H 'content-type: application/json' -d '{"entries":[{"dish":1,"ordered":true}]}' 127.0.0.1:8773/api/plan/2026-12-07/tizorai`: `lines: []`, `home_items: []`, `total_cost: 0`, `dishes_without_ingredients: []`, `skipped_ordered` = Bread tizorai, majom ebed, Bread ebed (all 2026-12-07; Tízórai comes before Ebéd in the meal settings).
  7. Stop the server and `rm backend/data/scratch/m3-f4.db`.
