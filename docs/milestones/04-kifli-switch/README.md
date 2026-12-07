# Milestone 4: Kifli switch — features

Source: `docs/plan.md`, milestone 4. Existing Kifli endpoints and gateway: `docs/recipe-cart-app.md`. Wording: `docs/hungarian-ui.md`.

Terms: **off** means `KIFLI_ENABLED` is not set or not turned on, **on** means it is. A **linked ingredient** is one stored with `source: "kifli"` and a product.

## Decisions

1. With Kifli off, the two shopping *plan* endpoints (`/api/shopping/plan` and `/api/shopping/range/plan`) keep working and skip the price refresh; they never contact Kifli. Only the Kifli endpoints and both cart endpoints answer 404.
2. `KIFLI_ENABLED` is on for `1` or `true` (any case); anything else, including unset, is off.
3. With Kifli off, renaming a linked ingredient keeps its hidden product link.
4. With Kifli off, clearing a linked ingredient's amount blocks the save with a neutral message that doesn't mention Kifli (`<name>: adj meg mennyiséget.`).
5. If the frontend can't load the switch state, it treats Kifli as off.

## 1. The switch in the backend

Status: done

Read `KIFLI_ENABLED` at startup, report the state to the frontend through one endpoint, and with it off create no gateway and answer 404 on the Kifli and cart endpoints; document the variable in the README.

Done when:
- With the variable unset, the state endpoint says off, the Kifli endpoints (status, search, product details, login, callback) and both cart endpoints answer 404, and starting the app creates no gateway and neither reads nor writes `kifli_auth.json`.
- With it on, the state endpoint says on and the existing Kifli and cart tests pass unchanged against the fake gateway.
- The README lists the variable and its default, and says how to run locally with Kifli on.

Depends on: none.

## 2. Navigation and dish list without Kifli

Status: done

The frontend reads the switch once on load, and with it off drops the `Bevásárlás` menu entry, the dish list's `Bevásárlás` button and connection badge, and sends the shopping route back to the plan.

Done when:
- With a faked backend saying off, the menu and the dish list show none of these, no Kifli status request is made, and opening `/bevasarlas` by hand lands on the plan.
- With it on, all of them appear as today and the shopping page opens.
- Nothing Kifli flashes on screen while the state is still loading.

Depends on: 1.

## 3. Plan page without Kifli

Status: done

With the switch off, the plan has no `Bevásárlás tervezése` button and no ordered markers, while the markers already stored stay on their placements.

Done when:
- With it off, an ordered placement looks like any other, both on its chip and in its panel, and there is no shopping button.
- Saving a slot that holds an ordered placement (for example changing the cook) sends the marker back unchanged.
- With it on, the button and the markers appear as today.

Depends on: 2.

## 4. Ingredients without Kifli

Status: done

With the switch off, an ingredient row in the dish editor and in the one-occasion override editor is a name, an amount and a unit, and linked products are kept through saving.

Done when:
- With it off, neither editor shows the `Otthon` / `Kifli` choice, product search, product card or connect prompt, and a new ingredient is saved as `home`.
- Opening and saving a dish or an override with a linked ingredient sends its source and product back unchanged, including after its amount is edited.
- No message shown with Kifli off mentions Kifli, including the validation error for a linked ingredient whose amount was cleared.

Depends on: 2.

## Live check

Done by hand after the last feature:

- Started with no environment variables, no page shows Kifli wording or controls, on a phone and on a desktop, and planning meals and saving a dish with ingredients work.
- A dish with a linked product, saved with Kifli off, still has the product after restarting with it on.
- With Kifli on, going from the plan to a filled cart still works.
