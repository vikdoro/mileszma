# Milestone 1: Meal planner — features

Source: `docs/plan.md`, milestone 1. UI reference: `prototypes/meal-plan/index.html`. Wording: `docs/hungarian-ui.md`.

Setup from the plan (git repository, frontend dependencies reinstalled for arm64) is done.

Terms used below: an **active day** is today or any later date; a **past day** is any earlier date.

## 1. Meals and team settings API

Status: done

Store the meals list and the team list in SQLite and expose them through the backend API, starting with the five default meals and a team of one.

Done when:
- A fresh database returns Reggeli, Tízórai, Ebéd, Uzsonna, Vacsora in that order, and a team of one person.
- Renaming, adding, removing and reordering meals or team members is saved and returned unchanged after a restart.
- An empty team or a meal with an empty name is rejected with 422.

Depends on: none.

## 2. Dish fields: meals it suits and side

Status: done

Extend the recipe record into a dish with an optional list of meal ids it suits and a three-way side setting (none, is a side, needs a side), with existing recipes migrated to an empty list and "none".

Done when:
- An existing database opens with all recipes intact, each with `meals: []` and `side: "none"`.
- Create and update accept and return `meals` and `side`; an unknown side value or a meal id not in the meals setting is rejected with 422.
- A dish can be created with only a title and default servings (no ingredients, no steps).

Depends on: 1.

## 3. Meal plan API

Status: done

Store slots keyed by date and meal id — either "not cooking" or a list of entries (placements with optional servings and cook overrides, and leftovers entries with an optional dish) — and read them back for a date range.

Done when:
- Writing a slot with two placements, one with a servings override and one with a non-main cook, then reading the range returns it unchanged.
- A servings override equal to the dish default, or a cook equal to the main user, is not stored.
- A placement or leftovers entry naming an unknown dish, or a cook not in the team, is rejected with 422; an empty slot is removed.

Depends on: 1, 2.

## 4. Removing meals and team members safely

Status: done

Block removing a meal or a team member while they are used on an active day, and when a removed meal has slots on past days, keep a name-only record of what was eaten there in a separate history table before those slots go.

Done when:
- Removing a meal that has a slot on today or a later date is rejected with a clear error naming the dates; removing a team member who cooks a placement on an active day is likewise rejected.
- Removing a meal used only on past days succeeds, and the history table then holds, per past slot, the date, the meal name and the dish names (leftovers marked as such).
- A removed meal is dropped from every dish's meals list; a removed team member is dropped as cook from past placements, which fall back to the main user.

Depends on: 1, 2, 3.

## 5. Suggestion function

Status: done

A pure frontend (TypeScript) function that, given the dishes, the plan and a target slot, returns dishes ranked by how far their nearest appearance (past or planned, leftovers with a dish included) is from that date, filtered to dishes that suit the meal, never already in the slot, with sides only offered when the slot holds a "needs a side" dish and no side yet, and paged for the shuffle button.

Done when:
- With a seeded history, a dish last eaten ten days ago ranks above one eaten yesterday, and a never-used dish ranks first.
- Dishes already in the slot are never returned; dishes whose meal list excludes the meal are filtered out, and an empty meal list matches every meal.
- "Is a side" dishes are absent from ordinary suggestions and are the only suggestions for a slot holding a "needs a side" dish without a side.

Depends on: 2, 3 (data shapes only).

## 6. App shell and navigation

Status: done

Make the plan the home route, move the dish list to its own route with Hungarian paths (`/etelek`, `/etelek/uj`, `/etelek/:id`), add a responsive top navigation, and rename "recept" to "étel" throughout the existing UI.

Done when:
- `/` shows the (placeholder) plan page and the dish list opens from the navigation on its own route.
- No visible text says "recept"; the list is titled "Ételek".
- Navigation is usable at 390px and on desktop.

Depends on: none.

## 7. Dish editor: meals and side

Status: done

Add the "meals it suits" choice and the side setting to the existing dish editor, using the meals from the settings.

Done when:
- Choosing two meals and "needs a side", saving and reopening shows the same choices.
- Leaving all meals unticked saves an empty list, shown as "every meal".

Depends on: 1, 2, 6.

## 8. Plan view and date range

Status: done

Render the plan as in the prototype — one card per day, one row per meal from the settings, real dates with weekday names, "Ma" and "Holnap", today highlighted — with a start and end date, presets of 3, 5, 7 and 14 days and a "from today" button, showing saved slots (dishes, not cooking, leftovers, overrides) read-only.

Done when:
- Opening the app shows five days from today; choosing the 14-day preset or an earlier start date shows those days, including past ones.
- Saved slots from the API (mocked in tests) appear in the right cards and rows, with leftovers shown differently from cooked dishes and overrides on the chip.
- Cards sit side by side on desktop and in one column at 390px.

Depends on: 1, 3, 6.

## 9. Dish picker: add and remove

Status: done

Open a picker on a slot with suggestions (from feature 5), a shuffle button and search over all dishes, add the chosen dish as a placement, and remove a placement from the dish's own panel, saving each change.

Done when:
- Adding two dishes to one slot and reloading shows both.
- Search finds a side that isn't suggested and adds it; the shuffle button shows the next suggestions.
- Removing a dish from its panel removes it from the slot and the saved plan.

Depends on: 5, 8.

## 10. New dish from the picker

Status: done

Create a dish with just a name from the picker's search (default servings, no ingredients), place it in the slot, and offer a link to the full editor.

Done when:
- Typing a name that matches no dish offers "new dish", which creates it and places it in the slot.
- The new dish appears in the dish list and opens in the editor.

Depends on: 2, 9.

## 11. Not cooking

Status: done

Mark and unmark a slot as not cooking, labelled "Nem főzök" with one team member and "Nem főzünk" with more.

Done when:
- Marking a slot not cooking survives a reload and shows the label; unmarking returns it to empty.
- The label follows the team size.

Depends on: 1, 9.

## 12. Leftovers

Status: done

Add an "eating leftovers" entry to a slot, optionally choosing a dish, with dishes planned in the previous 7 days offered first (any other dish still reachable by search), and show it distinct from a cooked dish.

Done when:
- A slot can hold a leftovers entry with no dish, one with a dish, and a leftovers entry alongside a fresh dish, all surviving a reload.
- The dish choice lists dishes from the previous 7 days first, most recent first, and search finds any other dish.

Depends on: 3, 9.

## 13. Servings and cook per placement

Status: done

In the dish panel, change servings for this occasion only (with a reset to the dish default) and, with more than one team member, choose who cooks; non-default values show on the chip.

Done when:
- Changing servings shows "N adag" on the chip and survives a reload; resetting removes it.
- The cook choice appears only with two or more team members, and only a non-main cook shows on the chip.

Depends on: 1, 9.

## 14. Meals setting UI

Status: done

A sheet to rename, add, remove and reorder meals, reflected immediately in the plan view.

Done when:
- Renaming and reordering meals changes the plan rows and survives a reload.
- Adding a meal adds a row to every day; removing one removes its row, and when it is used on an active day the sheet shows why it can't be removed.

Depends on: 1, 4, 8.

## 15. Team setting UI

Status: done

A sheet to add, rename, remove and reorder the team, the first person being the main user.

Done when:
- Adding a second person switches the label to "Nem főzünk" and shows the cook choice in dish panels.
- The last person can't be removed, nor a person who cooks on an active day (the sheet says why); changes survive a reload.

Depends on: 1, 4, 11, 13.

## 16. Progress summary

Status: done

Show how many slots in the visible range are planned (dishes, not cooking or leftovers) and how many different dishes they use.

Done when:
- A range with three planned slots out of twenty-five, using two different dishes, shows those numbers.
- The summary updates when a slot changes or the range changes.

Depends on: 8.
