# Ingredient overrides in the shopping maths

Status: done

Milestone 3, feature 1. Feature list: `docs/milestones/03-kifli-order/README.md`. Plan: `docs/plan.md` (milestone 3). Shopping maths and endpoints: `docs/recipe-cart-app.md` ("Shopping plan"). The override itself (stored on a placement as `ingredients`): `docs/milestones/02-dishes-and-ingredients/02-ingredient-override-in-the-plan-api.md`.

## Goal

Let one shopping selection carry its own ingredient list. When it does, the planner uses that list instead of the dish's, scaled against the dish's default servings, exactly as a placement's override replaces its dish's list for that occasion. Feature 2 builds selections from placements and passes their overrides through this field.

## Non-goals

- Building selections from the plan, date ranges, ordered markers (features 2 to 5).
- Any frontend change. The current shopping page never sends `ingredients`, so it behaves as today.
- Changing how a dish's own list is planned, the pack maths, warnings, sorting or the `ShoppingPlan` shape.
- A new field on `Use` or `HomeItem` saying a use came from an override.

## Behavior

### Request shape

`ShoppingSelection` gets an optional `ingredients`:

```json
{ "recipe_id": 2, "servings": 8,
  "ingredients": [
    { "name": "banán", "amount": 3, "unit": "pcs", "source": "kifli", "kifli_product": { "product_id": 80848, "name": "…", "price": 1099 } },
    { "name": "Só", "source": "home" }
  ] }
```

- `ingredients`: `null` or absent = use the dish's list (today's behaviour). An array = use this list for this selection only. Each item is the dish `Ingredient` shape and is validated by the same model (`backend/app/models.py`, `Ingredient`).
- `[]` is valid and distinct from `null`: the selection contributes nothing (no lines, no home items). The recipe must still exist.

### Planning (`plan_shopping`)

- For each selection, the list used is `sel.ingredients` when it is not `None`, otherwise `recipe.ingredients`. The dish's list is ignored for a selection with an override.
- `scale = sel.servings / recipe.servings` for both lists: an override's amounts are per the dish's default servings, like the dish's own.
- Every other rule is unchanged and applies to the override items as if they were the dish's: grouping by `kifli_product.product_id` (the override's product snapshot is used for the line, first seen wins as today), base-unit conversion, home grouping, warnings, `pack_overrides`.
- `uses` entries from an override carry the selection's `recipe_id` and the dish's `recipe_title`, with the override item's `ingredient_name`. `home_items[].recipe_titles` uses the dish's title.
- The same dish selected twice, once with an override and once without, counts both: their amounts sum per product, and the line lists one `uses` entry per contributing ingredient, in selection order.
- The `recipes` dict passed in is not mutated.

### Endpoints (`POST /api/shopping/plan`, `POST /api/shopping/cart`)

- Both accept the new field (they share `ShoppingRequest`).
- An invalid override item gets `422` from request validation, with the dish rules: Kifli ingredient without `kifli_product`, Kifli ingredient without `amount`, `amount` without `unit` or the reverse, unknown unit, empty name, `amount <= 0`. Nothing is planned and, for the cart, nothing is added.
- A selection with an override whose `recipe_id` doesn't exist → `404 recipe_not_found: <id>` as today.
- **Refresh** (`refresh: true` on the plan endpoint, always on the cart endpoint, when connected): the product ids fetched include those in override lists, and override items get the fresh `price` and `in_stock` like dish items. (Decision: otherwise the cart would price an overridden product from a stale snapshot.) Nothing is stored.
- The cart adds the packs computed from the override.

## Design

- `backend/app/models.py`: `ShoppingSelection` gets `ingredients: list[Ingredient] | None = None`. No other model changes.
- `backend/app/planner.py`: in `plan_shopping`, iterate `sel.ingredients if sel.ingredients is not None else recipe.ingredients`. Keep the function signature.
- `backend/app/main.py`, `_plan`: when refreshing, collect ids from recipes and from every `sel.ingredients`, then apply the fresh values to both. Factor the per-ingredient update in `_with_fresh_prices` into a helper (e.g. `_fresh_ingredients(ingredients, fresh) -> list[Ingredient]`) and build a refreshed request with `req.model_copy(update={"selections": [...]})`, each selection copied with refreshed `ingredients` when it has them.
- `docs/recipe-cart-app.md`: update the "Shopping plan" input line and the endpoint notes to mention the optional `ingredients` per selection (one or two sentences).

## Test plan

New file `backend/tests/test_shopping_overrides.py`:

- Planner (pure): override replaces the dish list (lines and home items); override scaled by `servings / recipe.servings`; override that swaps the product; `[]` contributes nothing; explicit `None` equals no field; same dish twice with and without override sums and lists both uses with the right names; recipes dict not mutated.
- API: plan with an override; same dish twice via the API; `ingredients: null` same as absent; `[]` gives an empty plan; 422 for seven invalid override items on both endpoints (and the cart adds nothing); 404 for an unknown recipe with an override; refresh prices override products; cart adds packs from the override.

Existing tests in `test_planner.py` and `test_shopping_api.py` stay unchanged and keep passing.

## Acceptance criteria

- [ ] `cd backend && uv run pytest` passes: 286 tests (265 existing + 21 in `test_shopping_overrides.py`), none edited by the executor. Before implementation the new file gives 17 failed, 4 passed (the 4 guard today's behaviour: `None` override, no mutation, 404).
- [ ] A selection with `ingredients` is planned from that list only; one without behaves as before.
- [ ] Same dish twice, once with an override, sums both and lists both under `uses`.
- [ ] A Kifli override item without product or amount gives 422.
- [ ] Manual (a copy of the real database: recipe 2 "majom", 4 servings, one ingredient "banán" 5 pcs Kifli product 80848 with unknown pack size; port 8000 may be taken, use 8771):
  1. `mkdir -p backend/data/scratch && cp backend/data/app.db backend/data/scratch/m3-f1.db`
  2. `cd backend && KIFLI_APP_DB=data/scratch/m3-f1.db uv run uvicorn app.main:app --host 127.0.0.1 --port 8771`
  3. `curl -s -X POST -H 'content-type: application/json' -d '{"selections":[{"recipe_id":2,"servings":8,"ingredients":[{"name":"banán","amount":3,"unit":"pcs","source":"kifli","kifli_product":{"product_id":80848,"name":"Banán","price":1099}},{"name":"Só","source":"home"}]}]}' 127.0.0.1:8771/api/shopping/plan` returns one line for 80848 with `required` 6, `packs` 1, warning `unknown_pack_size`, and `home_items` with "Só" (recipe title "majom").
  4. The same call without `ingredients` returns `required` 10 and no home items.
  5. The step 3 call with the `"kifli_product":{…}` key removed from the banán item returns 422.
