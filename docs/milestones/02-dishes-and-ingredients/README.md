# Milestone 2: Dishes and ingredients — features

Source: `docs/plan.md`, milestone 2. Existing behaviour of ingredients, units and Kifli search: `docs/recipe-cart-app.md`. UI reference: `prototypes/meal-plan/index.html`. Wording: `docs/hungarian-ui.md`.

Terms: an **active day** is today or any later date; a **past day** is any earlier date. An **override** is the ingredient list a single placement uses instead of its dish's list.

## 1. Settings sheet fixes from milestone 1

Status: done

Fix two open issues from milestone 1: a slow save finishing after the sheet was closed and reopened must not close the reopened sheet, and the meals sheet must lock its rows while a save runs, as the team sheet already does.

Done when:
- With a delayed save (mocked), closing and reopening the meals or team sheet and then letting the save finish leaves the reopened sheet open.
- While a meals save is running the rows can't be edited, so no edit is silently lost when the save succeeds.

Depends on: none.

## 2. Ingredient override in the plan API

Status: todo

Let a placement carry an optional replacement ingredient list, stored with the plan and returned unchanged, validated like a dish's ingredients.

Done when:
- Writing a placement with an override list (one ingredient left out, one amount changed, one product swapped) and reading the range returns it unchanged; a placement without one returns `ingredients: null`.
- An override with a Kifli ingredient lacking a product or amount, or a bad unit, is rejected with 422 by the same rules as a dish.
- Sending `ingredients: null` clears the override; existing slots without the field still read back.

Depends on: none.

## 3. Deleting a dish that is used in the plan

Status: todo

Define and implement what deleting a dish does when it appears in the plan: block it while an active day uses it, and on past days keep a name-only history record before the slots lose it.

Done when:
- Deleting a dish used on today or a later date (placement or leftovers entry) is rejected with 409 naming the dates; an unused dish deletes as before.
- Deleting a dish used only on past days succeeds, the history table holds the dish name for those slots, and the plan no longer references the dish.
- Slots left empty by the deletion are removed, not left as empty slots.

Depends on: none.

## 4. Kifli connection state

Status: todo

A small frontend piece that reads the Kifli connection status and, when not connected, explains in Hungarian what to do and offers the login link; it is reused wherever Kifli is needed.

Done when:
- With status `connected: false` (mocked) it shows the explanation and a "connect" link to the login endpoint; with `true` it shows the connected state.
- A Kifli search that answers 409 `kifli_not_connected` shows the same explanation instead of a generic error.

Depends on: none.

## 5. Responsive dish editor layout

Status: todo

Rework the dish editor page so it is comfortable at 390px and on desktop: clear sections for the basics, meals and side, ingredients and steps, with large touch targets and a save button that is always reachable.

Done when:
- At 390px there is no horizontal scroll, every control is at least 40px tall, and an ingredient row is readable without zooming.
- On desktop the same page uses the width sensibly, and all existing editor behaviour and tests still pass.
- Ingredient rows are a standalone component with a draft in and a draft out, ready for reuse in feature 9.

Depends on: none.

## 6. Linking Kifli products in the editor

Status: todo

Rework the product search and link on an ingredient row for a phone, using the connection state: search by keyword, pick a product, see it with price, pack size and stock, change or remove it.

Done when:
- Searching, picking a result and saving, then reopening the dish, shows the stored product snapshot (name, price, image, pack size, stock) on the ingredient.
- "Change" replaces the product and "remove" clears it, leaving the ingredient valid only if it is switched to "at home".
- With Kifli not connected (mocked), home ingredients still save and the product search area shows the connect explanation.

Depends on: 4, 5.

## 7. Dish list: search and missing ingredients

Status: todo

Add a name search to the dish list and mark dishes that have no ingredients, with a way to show only those.

Done when:
- Typing part of a name (accents ignored) narrows the list; clearing it restores the full list.
- A dish with `ingredient_count` 0 shows a "nincs hozzávaló" marker, and the "only without ingredients" filter lists just those.
- The layout works at 390px and on desktop.

Depends on: none.

## 8. Deleting a dish in the UI

Status: todo

Wire dish deletion in the editor to feature 3: confirm, and when the dish is used on an active day, explain why it can't be deleted and on which dates.

Done when:
- Deleting an unused dish asks for confirmation and returns to the dish list without it.
- Deleting a dish used on an active day shows the blocking dates in Hungarian and keeps the dish.
- Deleting a dish used only in the past succeeds, and the plan view then shows those past slots without it.

Depends on: 3, 5.

## 9. Opening the editor from a placement

Status: todo

Add an "edit dish" link in a placement's dish panel that opens the editor, and bring the user back to the same plan range after saving or cancelling.

Done when:
- The dish panel has a link to `/etelek/:id`; saving or cancelling there returns to the plan with the same date range visible.
- Opening the editor from the dish list still returns to the list.

Depends on: 5.

## 10. Ingredient override for one occasion

Status: todo

In a placement's dish panel, edit the ingredient list for that occasion only: leave an ingredient out, change an amount, swap a product, add one; the saved dish is untouched.

Done when:
- Changing an amount and leaving one ingredient out on one placement, then reloading, shows the override on that placement, while the dish and a second placement of the same dish still show the original list.
- The editor starts from the dish's current list (or the existing override), reusing the ingredient rows from feature 5, and product swapping works as in feature 6.
- An override saved with every ingredient removed is kept as an empty list, not treated as "no override".

Depends on: 2, 5, 6.

## 11. Override indicator and reset

Status: todo

Show on the chip and in the panel that a placement differs from its dish, and let the user reset it to the dish's list.

Done when:
- A placement with an override shows a "módosított hozzávalók" marker on the chip; one without shows nothing.
- "Reset to the dish's ingredients" removes the override and the marker, and survives a reload.
- Editing a dish does not change the list of a placement that already has an override.

Depends on: 10.
