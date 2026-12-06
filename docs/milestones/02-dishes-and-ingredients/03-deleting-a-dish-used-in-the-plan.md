# Deleting a dish that is used in the plan

Status: done

Milestone 2, feature 3. Feature list: `docs/milestones/02-dishes-and-ingredients/README.md`. Plan: `docs/plan.md`. Follows the pattern of milestone 1 feature 4 (`docs/milestones/01-meal-planner/04-removing-meals-and-team-members-safely.md`): `InUseError` → 409 with dates, the `plan_history` table, `create_app(today=...)`. Placement overrides: feature 2 (`02-ingredient-override-in-the-plan-api.md`).

## Goal

`DELETE /api/recipes/{id}` today cascades: every plan entry naming the dish disappears silently, on any date, and slots can be left empty. Instead:

- A dish used on an **active day** (today or later), by a placement or a leftovers entry, can't be deleted. The API says which dates block it, so the editor (feature 8) can explain why.
- A dish used only on **past days** can be deleted. What it was is kept as a name-only record in `plan_history` before the slots lose it; its placements go, its leftovers entries stay as dish-less leftovers, and slots left empty are removed.
- An unused dish deletes exactly as before.

## Non-goals

- Any frontend work (feature 8).
- An endpoint to read `plan_history` (still read only by tests).
- Cleaning up empty slot rows that this deletion didn't touch (none should exist after this feature, but older ones are left alone; `GET /api/plan` already hides them).
- Recording servings, cook or ingredient overrides in history (name-only, as in M1 feature 4).
- Changing the `ON DELETE CASCADE` foreign keys in the schema. They stay as a safety net; the new code clears plan references before deleting the recipe, so the cascade finds nothing.
- Timezones. "Today" is the server's local date, injected as in M1 feature 4.

## Behavior

### Order of checks for `DELETE /api/recipes/{id}`

1. Unknown id: **404** `{"detail": "recipe_not_found"}` (unchanged).
2. **In use**: if any `plan_entries` row with `recipe_id = id` has `date >= today` (placement or leftovers entry, in any slot row, whatever its meal; an entry in a slot of a meal no longer in the setting counts too, as for cooks in M1 feature 4), respond **409** and change nothing (dish, plan on every date, history):

   ```json
   {
     "detail": {
       "code": "dish_in_use",
       "items": [
         { "id": 7, "name": "Gulyás", "dates": ["2026-12-10", "2026-12-12"] }
       ]
     }
   }
   ```

   - `items` has exactly one item: the dish. The shape matches `meal_in_use` / `cook_in_use` so the frontend can read all three the same way.
   - `id` is the dish id (an integer), `name` its current title.
   - `dates`: ISO dates of the active days that use it, ascending, no duplicates (two slots on one day give one date).
3. Otherwise **204**, empty body, after the steps below in **one transaction**.

### Deleting a dish used only on past days

An **affected slot** is a `plan_slots` row with at least one entry whose `recipe_id = id`. All of them are on past days at this point. For each affected slot:

1. **History row.** Insert one `plan_history` row:

   | column | value |
   |---|---|
   | `date` | the slot date |
   | `meal_name` | the meal's current name from the meals setting; the meal id if the meal is no longer in the setting |
   | `not_cooking` | `0` (a slot with entries is never not cooking) |
   | `entries_json` | JSON list of **only the entries that named this dish**, in slot order, each `{"dish": "<current title>", "leftover": true/false}` |

   Only the lost entries are recorded, not the whole slot: the rest of the slot stays in the plan with its dish ids, and recording it here would duplicate it if a second dish or the meal is removed later (M1 feature 4 records what is left then). Rows are inserted in date order, then in the meals setting order within a date; slots of meals not in the setting come after those, by meal id. Tests read history `ORDER BY date, id`.

2. **Placements** of the dish (`leftover = 0`, `recipe_id = id`) are deleted, overrides included.

3. **Leftovers entries** of the dish (`leftover = 1`, `recipe_id = id`):
   - If the slot already has a dish-less leftovers entry (`leftover = 1`, `recipe_id IS NULL`), the dish's entry is deleted (the two merge into the existing one, which keeps its position). Otherwise the PUT endpoint would later reject the slot as `duplicate_entry`.
   - Otherwise its `recipe_id` is set to `NULL`: it stays a leftovers entry with no dish, in its position. **This includes a slot holding only that entry**: it becomes a slot with one dish-less leftovers entry (`{"leftover": true}`) and is kept, because "ate leftovers" is still true and that is valid slot content on its own.

4. **Empty slot.** If the slot has no entries left (it is never not cooking), its `plan_slots` row is deleted.

Remaining entries keep their relative order; their `position` values may have gaps (reads order by position, so gaps are harmless, and the next PUT of the slot renumbers them).

Then the recipe row is deleted (its ingredients and `recipe_meals` go by cascade) and the response is 204.

Example (today 2026-12-10, dish Gulyás = G, Saláta = S):

| slot before | slot after | history `entries_json` |
|---|---|---|
| 12-01 ebed `[G, S, leftovers G]` | `[S, leftovers]` | `[G, leftovers G]` |
| 12-01 vacsora `[leftovers G, leftovers, S]` | `[leftovers, S]` | `[leftovers G]` |
| 12-09 ebed `[G]` | slot removed | `[G]` |
| 12-09 reggeli `[leftovers G]` | `[leftovers]` | `[leftovers G]` |
| 12-01 uzsonna `[S]` | unchanged | none |

### Unused dish

A dish with no plan entries: 204, recipe deleted, no history row, plan unchanged. A second DELETE gives 404.

### Unchanged

- `GET /api/plan`, `PUT /api/plan/...`, settings removals (M1 feature 4) and their 409s behave as before. A later meal removal records whatever its past slots then hold (e.g. a dish-less leftovers entry as `{"dish": null, "leftover": true}`).

## Design

### `backend/app/db.py`

- `RecipeRepo.delete(recipe_id: int, today: date) -> bool`. `today` is required so a caller can't forget it. In one `connect(...)` block:
  1. If the recipe doesn't exist, return `False`.
  2. `SELECT DISTINCT date FROM plan_entries WHERE recipe_id = ? AND date >= ? ORDER BY date`; if any, raise `InUseError("dish_in_use", [{"id": recipe_id, "name": <title>, "dates": dates}])` (reuse the existing exception; raising inside the `with conn:` rolls back, though nothing has been written yet).
  3. Otherwise a module-level helper `_remove_dish_from_plan(conn, recipe_id: int, title: str) -> None` does the history rows and plan clean-up described above, in the order given (history first, while the entries still name the dish). Meal names come from the `meals` table (`LEFT JOIN meals m ON m.id = s.meal_id`, `COALESCE(m.name, s.meal_id)`; order by `s.date, m.position IS NULL, m.position, s.meal_id`).
  4. `DELETE FROM recipes WHERE id = ?`, return `True`.

  Why in `RecipeRepo` and one connection: the check, history and plan clean-up and the recipe delete must be atomic, and the repo already owns that connection. The plan-side SQL lives in a small helper next to `_remove_meals` / `_remove_cooks`, which it mirrors.
- Update the `InUseError` docstring to mention dishes.

### `backend/app/main.py`

`delete_recipe` calls `repo.delete(recipe_id, today())` and maps `InUseError` to `HTTPException(409, {"code": err.code, "items": err.items})`, as `put_meals` does. 404 is unchanged.

### `backend/app/models.py`

No change.

### Existing tests changed by this spec (already done; the executor doesn't edit them)

These deleted a dish used on dates that are active with the real clock (2026-12-07/08, today being 2026-12-06), or relied on the old cascade:

- `tests/test_plan_api.py`: `test_deleting_dish_removes_its_entries` → `test_deleting_dish_used_in_the_past_removes_its_entries`, on 2020 dates; the lone `leftovers G` slot now stays as a dish-less leftovers slot.
- `tests/test_plan_overrides_api.py`: `test_deleting_the_dish_removes_overridden_placements` moved to 2020-01-06.
- `tests/test_removals_api.py`: `test_slot_emptied_by_dish_deletion_does_not_block` → `test_empty_slot_row_does_not_block` (inserts the empty rows directly, since deletion no longer leaves them); `test_past_only_meal_removed_and_history_written` now deletes Saláta (Gulyás is used on an active day) and expects the extra history row that deletion adds.

## Test plan

New file `backend/tests/test_dish_deletion_api.py`, 7 tests. Clients use `create_app(path, FakeGateway(), today=lambda: TODAY)`, `TODAY = 2026-12-10`. History and raw rows are read and written with `sqlite3`.

- Unused dish: 204, gone from detail and list, plan and history unchanged, second DELETE 404.
- Blocked today: exact 409 body with the current (renamed) title; nothing changes (plan on all dates, raw entry and slot rows, dishes, history).
- Blocked dates: only active dates, sorted, one per day; leftovers entries count.
- A leftovers entry alone on an active day blocks; nothing changes.
- An entry in a slot of a meal not in the setting, on an active day, blocks.
- Past-only: the example table above, plus a not-cooking slot and an active slot of another dish left untouched, a renamed meal (`Vacsi`) and a renamed dish (`Gulyásleves`) in history, history order by date then setting order, the same plan after a restart, no entry pointing at the dish, no empty slot rows, and every remaining slot can be PUT back unchanged.
- A past slot in a meal not in the setting: history uses the meal id, the slot is removed.

Run before the change: 265 tests, 8 fail (6 of the new 7, plus the edited `test_deleting_dish_used_in_the_past_removes_its_entries` and `test_past_only_meal_removed_and_history_written`), all because deletion still returns 204 / cascades / writes no history. `test_unused_dish_deletes_as_before` and the other edited tests already pass and guard against over-blocking.

## Acceptance criteria

- [ ] `cd backend && uv run pytest` passes: 265 tests, none edited by the executor.
- [ ] Deleting a dish used on today or a later date (placement or leftovers entry) returns 409 `dish_in_use` with its dates and changes nothing; an unused dish deletes with 204 as before.
- [ ] Deleting a dish used only on past days returns 204; `plan_history` holds one row per affected slot with the dish name (leftovers marked); no plan entry references the dish.
- [ ] Slots left empty are removed; a leftovers entry of the dish stays as a dish-less leftovers entry (merged if the slot already has one).
- [ ] Manual, on a copy of the real database (recipes 1 "Bread" and 2 "majom", default meals, plan entries on 2026-12-07). Port 8000 is taken by an unrelated process and 8765 was in use when this was written; check `lsof -i :8766` is empty (else pick another and use it below). Replace `<later>` with any later date, `<past>` with any earlier date, and `<G>` with the id returned in step 3.
  1. `mkdir -p backend/data/scratch && cp backend/data/app.db backend/data/scratch/kifli-dish-delete.db` (`backend/data/` is gitignored).
  2. `cd backend && KIFLI_APP_DB=data/scratch/kifli-dish-delete.db uv run uvicorn app.main:app --host 127.0.0.1 --port 8766`
  3. `curl -s -X POST -H 'content-type: application/json' -d '{"title":"Gulyás","servings":4}' 127.0.0.1:8766/api/recipes` and note its `id` as `<G>`.
  4. `curl -s -X PUT -H 'content-type: application/json' -d '{"entries":[{"dish":<G>}]}' 127.0.0.1:8766/api/plan/<later>/vacsora`
  5. `curl -s -X PUT -H 'content-type: application/json' -d '{"entries":[{"dish":<G>},{"dish":2}]}' 127.0.0.1:8766/api/plan/<past>/ebed` and `curl -s -X PUT -H 'content-type: application/json' -d '{"entries":[{"leftover":true,"dish":<G>}]}' 127.0.0.1:8766/api/plan/<past>/vacsora`
  6. `curl -s -i -X DELETE 127.0.0.1:8766/api/recipes/<G>` returns 409 `{"detail":{"code":"dish_in_use","items":[{"id":<G>,"name":"Gulyás","dates":["<later>"]}]}}`.
  7. `curl -s -X PUT -H 'content-type: application/json' -d '{"entries":[]}' 127.0.0.1:8766/api/plan/<later>/vacsora`, then the DELETE from step 6 returns 204.
  8. `curl -s '127.0.0.1:8766/api/plan?start=<past>&end=<past>'` shows `ebed` with only dish 2 and `vacsora` with one entry `{"leftover":true,"dish":null,...}`.
  9. `sqlite3 data/scratch/kifli-dish-delete.db 'select date, meal_name, not_cooking, entries_json from plan_history'` shows `<past>|Ebéd|0|[{"dish": "Guly\u00e1s", "leftover": false}]` and `<past>|Vacsora|0|[{"dish": "Guly\u00e1s", "leftover": true}]` (`entries_json` is written with `json.dumps` defaults, so non-ASCII is escaped, as in M1 feature 4's history rows).
  10. Stop the server and delete the copy: `rm -r backend/data/scratch`.
