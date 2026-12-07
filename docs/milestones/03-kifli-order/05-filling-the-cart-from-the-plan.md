# Filling the cart from the plan

Status: done

Milestone 3, feature 5. Feature list: `docs/milestones/03-kifli-order/README.md` (terms "contributing placement", "ordered placement", "dish without ingredients"). Builds on feature 2 (`02-shopping-plan-from-a-plan-range.md`: `POST /api/shopping/range/plan`, `selections_from_slots`), feature 3 (`03-ordered-markers-on-placements.md`: the `ordered` flag; its "For feature 5" section) and feature 4 (`04-leaving-ordered-placements-out-of-the-shopping-plan.md`: `include_ordered`, `skipped_ordered`). Existing hand-picked cart: `POST /api/shopping/cart` in `backend/app/main.py`, `docs/recipe-cart-app.md` ("Shopping plan").

## Goal

One call that turns a plan range into a filled Kifli cart: build the range plan (with the user's pack overrides, fresh prices and stock), add every line with packs > 0 to the Kifli cart, mark the placements that were shopped as ordered, and return the plan, what was added and the checkout link. Marking makes the next shop of the same days leave them out (feature 4), so the same food is not bought twice. Feature 9 puts a button on it.

## Non-goals

- Any frontend change (features 6, 7, 9, 10).
- Changing `POST /api/shopping/cart` (hand-picked) or `POST /api/shopping/range/plan`. Both stay as they are; the hand-picked cart never marks anything.
- Removing or changing items already in the Kifli cart (the app only adds, as before).
- Marking part of a placement (per product), undoing marks after a failure further down, or "leftovers from ordered days" (backlog).
- Checking stock before adding: lines with the `unavailable` warning are added like any other (same as the hand-picked cart).

## Behavior

### Request

`POST /api/shopping/range/cart`

```json
{ "start": "2026-12-07", "end": "2026-12-11", "pack_overrides": { "75933": 3 }, "include_ordered": false }
```

- `start`, `end`: required dates, as in feature 2. `pack_overrides` (default `{}`) and `include_ordered` (default `false`) as in features 2 and 4.
- There is no `refresh` field: the plan is always built with refresh. A `refresh` key (or any unknown key) in the body is ignored (Pydantic default), so `"refresh": false` still refreshes.
- Validation errors (missing/invalid date, non-boolean `include_ordered`, non-integer `pack_overrides` key) → `422` from request validation.

### Steps, in this order

1. `start > end` → `422 {"detail": "bad_range"}`.
2. Kifli not connected (`gateway.is_connected()` false) → `409 {"detail": "kifli_not_connected"}`. This comes before the empty check, so an empty range while disconnected is 409 (as the hand-picked cart).
3. Build the range plan exactly as `POST /api/shopping/range/plan` would for `{start, end, pack_overrides, include_ordered, refresh: true}`: the same selections (`selections_from_slots`), the same `dishes_without_ingredients` and `skipped_ordered`, fresh `price`/`in_stock` from `gateway.get_products` (stored dishes not changed).
4. `items` = `(product_id, packs)` for each plan line with `packs > 0`, in the plan's line order (by name). No items → `400 {"detail": "nothing_to_order"}`. This covers: no contributing placements, only home items, only dishes without ingredients, every line overridden to 0 (or below), everything already ordered.
5. `gateway.add_to_cart(items)`, once.
6. Mark ordered every placement that became a selection in step 3 (see "Which placements are marked").
7. `gateway.checkout_url()`. If it raises (anything, `KifliNotConnected` included), log it and use `null` (see "Atomicity").
8. `200` with the result below.

### Response

```json
{
  "plan": { "lines": [...], "home_items": [...], "total_cost": 1545,
            "dishes_without_ingredients": [...], "skipped_ordered": [...] },
  "added": [ { "product_id": 101025, "packs": 1 }, { "product_id": 75933, "packs": 3 } ],
  "checkout_url": "https://www.kifli.hu/...",
  "marked_ordered": [ { "dish_id": 3, "title": "Tzatziki", "date": "2026-12-07", "meal": "ebed" } ]
}
```

- `plan`: the `RangeShoppingPlan` of step 3 (as it was before marking: `skipped_ordered` lists what was already ordered before this call). Lines with `packs: 0` stay in the plan; they are just not in `added`.
- `added`: exactly the items sent to `add_to_cart`, same order.
- `checkout_url`: string, or `null` when step 7 failed.
- `marked_ordered`: one item per marked placement (same shape as a `skipped_ordered` item: `dish_id`, current dish `title`, `date`, `meal` id), in selection order (date, the meal's position in the meal settings, the entry's position in the slot). With `include_ordered: true` it also lists the placements that were already ordered (they are part of this cart and stay ordered).
- Exactly these four keys.

### Which placements are marked

Decided: **every placement that became a selection in step 3 is marked, once `add_to_cart` succeeded**, i.e. every contributing placement of the range (plus, with `include_ordered: true`, the already-ordered ones, which stay ordered). This includes:

- a placement whose Kifli products were all given pack override 0 (the user decided on that placement's shopping in this review; leaving it unmarked would bring it back next time and need the 0 again);
- a placement whose ingredients are all home items (nothing to buy, so it would never otherwise leave the shopping plan);
- a dish without ingredients (dish list or override `[]`). It was shown on the review (feature 8) before the cart was filled. Consequence: if ingredients are added to that dish later, the placement stays ordered (editing the dish does not clear the marker, README decision) and must be cleared by hand (feature 10). See open question 1 in the hand-off; this spec pins "marked".

Not marked (they are not selections): placements outside the range, in not-cooking slots, in slots of a meal not in the settings, of a deleted dish, leftovers entries (also a leftovers entry of the same dish in the same slot), and ordered placements skipped because `include_ordered` is `false` (already ordered anyway).

If step 4 gives `400`, nothing is marked, even when the plan has home items or dishes without ingredients.

### What marking changes

Only `ordered` becomes `true` on the marked placements. Nothing else changes: not the entry's dish, servings, cook, ingredient override or position, not other entries in the slot, not the slot's `not_cooking`, not the dish (its `updated_at` stays as it was; there is no `updated`-style field on plan entries). A marked placement read back and saved again unchanged keeps the flag (feature 3 rule); changing its servings, override or dish clears it as usual.

### Atomicity

- Nothing is marked before `add_to_cart` returns successfully. If `is_connected`, `get_products` (refresh) or `add_to_cart` fails, nothing is marked: `KifliNotConnected` → `409 kifli_not_connected` (existing handler); any other exception is not caught → `500` (as in the hand-picked cart). Note: a failing `add_to_cart` may still have added some items on Kifli's side; the app can't know, and leaves all placements unmarked so the user can retry.
- The marks for one call are written in one SQLite transaction (all or none).
- Decided: once `add_to_cart` succeeded the placements are marked **before** the checkout link is fetched, and a failing `checkout_url` does not undo them or fail the call: the response is `200` with `checkout_url: null` and the real `added` and `marked_ordered`. Reason: the products are in the cart at that point, so by the README's definition the placements were ordered; failing the call would make the user retry and fill the cart twice. Feature 9 shows "added" without a checkout link (the user opens Kifli by hand).
- If writing the marks itself fails (database error), the call fails with `500` after the cart was filled; accepted (single local SQLite file, not expected).

### Repeated and concurrent calls

- A second call for the same range right after a successful one finds the placements ordered, skips them (feature 4), has no lines → `400 nothing_to_order`; `add_to_cart` is not called and nothing changes. The same after a `checkout_url: null` success.
- With `include_ordered: true` a second call adds them to the cart again (the user asked for it) and they stay ordered.
- A placement changed after its cart (servings, override, dish) is unmarked by feature 3 and is ordered again by the next call.
- Double submit: range-cart calls are serialised by one `asyncio.Lock` per app (held from the connection check to the end of step 7). A second call that arrives while the first is inside `add_to_cart` waits, then builds its plan after the marks are written, and gets `400 nothing_to_order`; the cart is filled once. The lock does not cover plan PUTs; a slot edited while a cart call runs may be marked with its new contents (single user, accepted).

## Design

### `backend/app/models.py`

```python
class ShoppingSelection(BaseModel):
    ...
    date: dt.date | None = None
    meal: str | None = None          # new: set by selections_from_slots; hand-picked requests may omit it

class RangeCartRequest(BaseModel):
    start: dt.date
    end: dt.date
    pack_overrides: dict[int, int] = Field(default_factory=dict)
    include_ordered: bool = False
```

`meal` on the selection is how the endpoint knows each placement's `(date, meal, dish)` key without a second walk over the slots (the ordered filter stays only in `selections_from_slots`, per feature 4). `plan_shopping` ignores it.

### `backend/app/planner.py`

`selections_from_slots`: pass `meal=slot.meal` when building each `ShoppingSelection`. No other change (signature and return triple unchanged).

### `backend/app/db.py`

```python
class PlanRepo:
    def mark_ordered(self, keys: list[tuple[date, str, int]]) -> None:
        """Set ordered = 1 on the placements (date, meal_id, recipe_id); one transaction. Leftovers untouched."""
```

`UPDATE plan_entries SET ordered = 1 WHERE date = ? AND meal_id = ? AND recipe_id = ? AND leftover = 0` via `executemany` in one `connect(...)` block. Empty `keys` does nothing. It does not go through the PUT rule (feature 3).

### `backend/app/main.py`

- Response model next to `CartResult`:

  ```python
  class RangeCartResult(BaseModel):
      plan: RangeShoppingPlan
      added: list[Added]
      checkout_url: str | None
      marked_ordered: list[SkippedPlacement]
  ```

  (`SkippedPlacement` has the needed shape; renaming it to a neutral name such as `PlacementRef` is optional and must keep `skipped_ordered`'s JSON unchanged.)
- `cart_lock = asyncio.Lock()` created in `create_app`.
- `@app.post("/api/shopping/range/cart") async def range_cart(req: RangeCartRequest) -> RangeCartResult` doing the steps above. Reuse the range-plan building of `range_plan` (slots → dishes → `selections_from_slots` → `_plan(..., refresh=True, recipes=...)` → `RangeShoppingPlan`) by pulling it into one shared helper (e.g. `async def _range_plan(start, end, pack_overrides, include_ordered, refresh) -> tuple[RangeShoppingPlan, list[ShoppingSelection], dict[int, Recipe]]`) used by both endpoints, rather than copying it. `range_plan`'s behaviour must not change.
- Marking keys: `[(s.date, s.meal, s.recipe_id) for s in selections]`; `marked_ordered` from the same list with `dishes[s.recipe_id].title`.
- `checkout_url` failure: `try/except Exception` around that call only, `logging` the exception (module logger), `None` in the result.

### `docs/recipe-cart-app.md`

In "Shopping plan", after the `POST /api/shopping/range/plan` bullet, add a bullet for `POST /api/shopping/range/cart` (body, response keys, the marking, `checkout_url` may be `null`, 409/400/422) pointing to this spec.

## Test plan

New `backend/tests/test_shopping_range_cart_api.py` (39 tests, API level, real SQLite in `tmp_path`, `FakeGateway`):

- Cart filled: the exact `add_to_cart` call (summed over placements, sorted by name), `added`, `checkout_url`, the four keys, plan totals and home items; pack overrides (3 and 0) applied; refresh prices/stock used (stored dish unchanged) and a `refresh: false` key ignored; a placement override used.
- Marking: contributing placements read back ordered; `marked_ordered` content and order; a placement whose products were all overridden to 0, a home-only dish and a dish without ingredients are marked; outside the range, leftovers (also of the same dish), not-cooking, dish-less leftovers not marked; nothing else in the slot or the dish changes (`updated_at` kept); the cook kept; saving a marked slot back unchanged keeps it.
- Ordered: skipped by default (and not in `marked_ordered`); `include_ordered` adds them again; a second call → 400 and no second `add_to_cart`; a second call with `include_ordered` adds again; a placement changed after its cart is ordered again.
- Errors with nothing marked: 409 not connected (also over an empty range), 400 empty range, 400 only home items/empty dishes, 400 all overridden to 0, 400 everything ordered, 422 `bad_range`, 422 bad bodies (5), `add_to_cart` raising `KifliNotConnected` → 409, `add_to_cart` raising another error → 500, refresh raising → 500 and no cart call.
- `checkout_url` failing (generic error and `KifliNotConnected`) → 200, `checkout_url: null`, marks kept, a retry → 400 with no second cart call.
- Double submit: two concurrent calls (httpx `ASGITransport`, `asyncio.gather`, fake `add_to_cart` delayed 50 ms) → one 200, one 400, one cart call. Verified to fail without the lock.
- `POST /api/shopping/cart` marks nothing and has no `marked_ordered`.
- `PlanRepo.mark_ordered` marks only the given placement (not its leftovers entry, not the same dish elsewhere); empty list is a no-op. `selections_from_slots` sets `meal`.

Test infrastructure changed by the spec author: `backend/tests/fakes.py` `FakeGateway` gets `fail_add`, `fail_checkout`, `fail_products` (exception to raise, default `None`) and `add_delay` (seconds, default 0). Defaults keep every existing test's behaviour.

No existing test is changed.

Run before implementation: `cd backend && uv run pytest -q` → 38 failed, 384 passed, 422 total. The 38 failures are all in the new file: 36 on `404` from the missing route, one on `PlanRepo` having no `mark_ordered`, one on `ShoppingSelection` having no `meal`. The one new test that passes already is the non-regression `test_hand_picked_cart_marks_nothing`. (A throwaway implementation of this spec passed all 422 and was reverted; without the lock only the double-submit test failed.)

## Acceptance criteria

- [ ] `cd backend && uv run pytest` passes: 422 tests, none edited by the executor (`tests/fakes.py` included).
- [ ] With a fake gateway, a range gives the expected `add_to_cart` call (overrides applied), the response carries the plan and the checkout URL, and the contributing placements read back as ordered.
- [ ] 409 `kifli_not_connected` and 400 `nothing_to_order` mark nothing; a failing `add_to_cart` marks nothing.
- [ ] Marks are written only after `add_to_cart` succeeded, in one transaction; a failing `checkout_url` gives `checkout_url: null` and keeps the marks.
- [ ] `POST /api/shopping/cart` and `POST /api/shopping/range/plan` behave as before; the ordered filter is still only in `selections_from_slots`.
- [ ] `docs/recipe-cart-app.md` mentions the new endpoint.
- [ ] `cd frontend && npm test` still passes (no frontend change expected).
- [ ] Manual, with a **fake gateway** on a copy of the real database, so the real Kifli cart and `backend/data/kifli_auth.json` are never used and the real `backend/data/app.db` is never opened by the server. The server below is started from `create_app` with `tests.fakes.FakeGateway()`; `KIFLI_APP_DB` points the module-level default app (built on import, never served) at the copy too. Port 8000 may be taken; use 8775.

  The copy (checked on 2026-12-07) holds, all 4 servings, no overrides, nothing ordered: 12-07 Tízórai "Bread" (dish 1); 12-07 Ebéd "majom" (dish 2) then "Bread"; 12-08 Reggeli not cooking; 12-08 Tízórai "sada" (dish 10, one home ingredient "sada", no amount); 12-08 Ebéd "sds" (dish 3, no ingredients); 12-08 Uzsonna "asd" (dish 7, no ingredients). Units checked against the products: "majom" = 5 pcs of Kifli 80848 (Banán), which has **no pack size**, so its line is `required` 5, `unit` pcs, `packs` 1, warning `unknown_pack_size`, cost 1099; "Bread" = 1 pcs of Kifli 81087 (PANO kenyér), whose pack is **750 g**, so the units don't match: line `required` 0, `unit` g, `packs` 1, warnings `unit_mismatch` and `unavailable` (stored as out of stock; the fake's catalog doesn't know either product, so refresh keeps the stored price and stock), cost 1349. The packs of 1 come from the existing unknown-pack and unit-mismatch rules, not from this feature; don't read them as amounts actually needed. The fake's checkout URL is `https://www.kifli.hu/rendeles/kosar`.
  1. `mkdir -p backend/data/scratch && cp backend/data/app.db backend/data/scratch/m3-f5.db`
  2. `cd backend && KIFLI_APP_DB=data/scratch/m3-f5.db uv run python -c "import uvicorn; from app.main import create_app; from tests.fakes import FakeGateway; uvicorn.run(create_app('data/scratch/m3-f5.db', FakeGateway()), host='127.0.0.1', port=8775)"`
  3. One day with an override of 0: `curl -s -X POST -H 'content-type: application/json' -d '{"start":"2026-12-07","end":"2026-12-07","pack_overrides":{"80848":0}}' 127.0.0.1:8775/api/shopping/range/cart` → `200`; `added` = `[{"product_id":81087,"packs":1}]`; plan line 80848 has `packs` 0 and line 81087 `packs` 1 with two `uses`; `checkout_url` = the fake URL; `marked_ordered` = Bread 2026-12-07 tizorai, majom 2026-12-07 ebed, Bread 2026-12-07 ebed (majom marked although its product was set to 0).
  4. `curl -s '127.0.0.1:8775/api/plan?start=2026-12-07&end=2026-12-08'`: the three 12-07 entries have `"ordered": true` with `servings`, `cook`, `ingredients` as before (`null`); the 12-08 entries have `"ordered": false`.
  5. Both days: `curl -s -X POST -H 'content-type: application/json' -d '{"start":"2026-12-07","end":"2026-12-08"}' 127.0.0.1:8775/api/shopping/range/cart` → `400 {"detail":"nothing_to_order"}` (12-07 is ordered, 12-08 has only a home item and dishes without ingredients); step 4's call shows the 12-08 entries still `false`.
  6. Both days with `"include_ordered":true` added to step 5's body → `200`; `added` = `[{"product_id":80848,"packs":1},{"product_id":81087,"packs":1}]`; `plan.total_cost` 2448; `plan.home_items` = "sada"; `plan.dishes_without_ingredients` = `asd` then `sds`, each `["2026-12-08"]`; `plan.skipped_ordered` = `[]`; `marked_ordered` = Bread 12-07 tizorai, majom 12-07 ebed, Bread 12-07 ebed, sada 12-08 tizorai, sds 12-08 ebed, asd 12-08 uzsonna (6 items, in that order). Step 4's call now shows every entry `"ordered": true` (the 12-08 Reggeli slot is not cooking and has no entries).
  7. Step 5's call again → `400 nothing_to_order`.
  8. Stop the server and `rm backend/data/scratch/m3-f5.db`.

  The 409, the `add_to_cart` failure and the `checkout_url` failure are covered by the tests only (the fake can't be switched from outside the process).
