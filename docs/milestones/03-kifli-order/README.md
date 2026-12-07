# Milestone 3: Kifli order — features

Source: `docs/plan.md`, milestone 3. Existing shopping maths, cart and Kifli gateway: `docs/recipe-cart-app.md` (the planner, `POST /api/shopping/plan`, `POST /api/shopping/cart`). UI reference: `prototypes/meal-plan/index.html`. Wording: `docs/hungarian-ui.md`.

Terms: a **contributing placement** is a placement (not a leftovers entry) in a slot that is not marked not cooking, on a date in the chosen shopping range, and not yet ordered. An **ordered** placement is one that was part of a cart the app filled. A **dish without ingredients** is a dish whose ingredient list (or override list) is empty.

## 1. Ingredient overrides in the shopping maths

Status: done

Let one shopping selection carry its own ingredient list, so the planner can use a placement's override instead of its dish's list, scaled against the dish's default servings.

Done when:
- A selection with an `ingredients` list produces lines and home items from that list, and the dish's own list is ignored for that selection; a selection without one behaves as today.
- The same dish selected twice, once with an override and once without, sums both correctly and lists both under `uses`.
- A bad override list (a Kifli ingredient without a product or amount) is rejected with 422 by the dish rules.

Depends on: none.

## 2. Shopping plan from a plan range

Status: done

Add an endpoint that takes a date range, builds the selections from the contributing placements (servings and overrides applied) and returns the shopping plan, plus the dishes without ingredients that fall in the range.

Done when:
- Two placements of the same dish on two days, one with a servings override, give the summed quantities and pack counts of the two selections.
- A not-cooking slot and a leftovers entry add nothing; a placement with an override uses the override list.
- The response lists each dish without ingredients once, with its dates; a range with no contributing placements returns an empty plan.

Depends on: 1.

## 3. Ordered markers on placements

Status: done

Store on each placement whether it was ordered, return it with the plan, and keep it when the slot is saved again; a placement whose dish, servings or ingredient list changes after it was ordered counts as not ordered.

Done when:
- A placement written with `ordered: true` reads back with it, and saving the same slot again with the field present keeps it.
- Changing the servings, ingredient override or dish of an ordered placement clears the marker; changing only the cook keeps it.
- Slots written before the field existed read back as not ordered.

Depends on: none.

## 4. Leaving ordered placements out of the shopping plan

Status: done

The shopping plan from a range skips ordered placements by default, lists each placement it skipped (the count is the list's length), and can include them when asked.

Done when:
- A range holding one ordered and one unordered placement shops only the unordered one and reports one skipped, with its dish and date.
- Asking to include ordered placements shops both.
- A range where everything is ordered returns an empty plan with the skipped list filled.

Depends on: 2, 3.

## 5. Filling the cart from the plan

Status: done

Add an endpoint that builds the plan for a range (with the pack overrides the user set), refreshes prices and stock, adds the packs to the Kifli cart, marks the included placements ordered and returns the checkout link.

Done when:
- With a fake gateway, a range produces the expected `add_to_cart` call (packs, with overrides applied), the response carries the plan and the checkout URL, and the contributing placements read back as ordered.
- Kifli not connected gives 409 `kifli_not_connected` and an empty plan gives 400 `nothing_to_order`, with nothing marked.
- If adding to the cart fails, nothing is marked ordered.

Depends on: 2, 3, 4.

## 6. Shopping page for a range

Status: done

Rework the shopping page to start from the plan: choose the days (default today to the end of the visible plan range, from the URL), see how many ordered placements were left out, and get the plan from the new endpoint instead of hand-picked dishes.

Done when:
- Opening the page from the plan with a range in the URL shows that range, and changing the two dates reloads the plan.
- A note says how many placements are left out as already ordered, with a way to include them.
- At 390px the range controls and note fit without sideways scrolling; an empty range says there is nothing to buy.

Depends on: 2, 4.

## 7. Review screen

Status: done

Show the review per product: amount needed, packs, leftover and cost, which dishes and days use it, a pack-count override, the total, warnings, and the list of things expected at home.

Done when:
- Each line shows needed amount, packs, leftover, cost and the dishes with their dates; editing the pack count updates the line and the total without calling Kifli again.
- The warnings (unknown pack size, unit mismatch, out of stock) and the home list appear, and a dish used on several days lists each day.
- At 390px and 1280px a line fits without clipped text, and the page reads as lines in a column on a phone.

Depends on: 6.

## 8. Dishes without ingredients on the review

Status: done

List the dishes without ingredients that fall in the range, each linking to the editor and back, so nothing is silently missing from the shop.

Done when:
- A range holding a dish with no ingredients shows it with its dates above the review, and a range without such a dish shows no such block.
- The link opens the dish editor and returns to the shopping page with the same range.
- A dish whose override list is empty is listed, and one with a non-empty override is not.

Depends on: 6.

## 9. Add to cart and checkout link

Status: done

Add a button that fills the cart through the new endpoint, shows what was added and the checkout link, and handles Kifli not connected and failures.

Done when:
- With a faked backend, pressing the button sends the range and the pack overrides, then shows the added products and an "open checkout" link that opens in a new tab.
- Kifli not connected shows the connect prompt instead of an error; any other failure keeps the plan on screen with a message and no checkout link.
- The button is off while the request runs, so a second tap sends nothing; at 390px it is reachable without hunting for it.

Depends on: 5, 7.

## 10. Ordered marker in the plan

Status: done

Show on the plan which placements were ordered, and let the user clear the marker on one placement.

Done when:
- An ordered placement has a visible marker on its chip and in its panel, in the existing chip style, and an unordered one does not.
- The panel has a button that clears the marker, after which the next shopping plan includes that placement again.
- The marker does not make the chips wrap worse at 390px.

Depends on: 3.

## Decisions

- **Identifying a placement**: an `ordered` flag on each entry that the client sends back on every save. The server clears it when the entry's dish, servings or ingredient override differ from what is stored.
- **Editing the dish itself** (its ingredients in the editor) does not clear the marker.
- **The old hand-picked shopping mode** is replaced by the plan-based page (feature 6).
- **Past days** may be chosen in the range; the default starts today.
- **Leftovers from ordered days** stays in `docs/backlog.md`.

## Live check

- **End to end on a phone** (2026-12-07): going from the plan to a filled Kifli cart and a working checkout link was tested by hand against the real Kifli.
