# Removing meals and team members safely

Status: done

Milestone 1, feature 4. Plan: `docs/plan.md` (Meals setting, Team setting, Slot, Placement). Feature list: `docs/milestones/01-meal-planner/README.md`. Builds on feature 1 (`01-meals-and-team-settings-api.md`), feature 2 (`02-dish-fields-meals-and-side.md`) and feature 3 (`03-meal-plan-api.md`).

## Goal

Removing a meal or a team member through `PUT /api/settings/meals` or `PUT /api/settings/team` must not break the plan:

- A meal or team member still used on an **active day** (today or later) can't be removed. The API says which item and which dates block it, so the settings sheets (features 14 and 15) can show why.
- A meal used only on **past days** can be removed. What was eaten in its past slots is kept as a name-only record in a new `plan_history` table, then those slots are deleted.
- Nothing is left pointing at a removed id: a removed meal leaves every dish's `meals` list, and a removed team member stops being the cook of past placements, which fall back to the main user.

## Non-goals

- Any frontend work. Features 14 and 15 show the error.
- An endpoint to read `plan_history`. Nothing reads it in this milestone; it is a record kept for later. Tests read the table directly.
- Using the history in suggestions (feature 5 works from the plan only; history rows have no dish ids).
- Cleaning up slots left behind by meals removed before this feature (the "hidden slots" of feature 3). `GET /api/plan` keeps filtering them out.
- Re-normalising stored cooks when the main user changes (by reordering or by removing the first person). A stored cook that now equals the main user stays stored, as in feature 3.
- Treating the main user as "cooking" placements whose `cook` is `null`. Only a stored (explicit) cook blocks a removal; see Behavior.
- Timezones. "Today" is the server's local date.
- The open feature 3 issue that date params accept a datetime string.

## Behavior

### Active and past days

"Today" is `date.today()` on the server, read per request (injectable for tests, see Design). A date is **active** when it is `>= today`, **past** when `< today`.

A slot **counts** only when it is marked not cooking or holds at least one entry. A `plan_slots` row left with no entries and not cooking (possible after a dish is deleted, feature 3) does not count anywhere below: it never blocks a removal and gets no history row, but it is deleted along with its meal.

### Removing meals: `PUT /api/settings/meals`

The removed meals are the ids in the current setting that the body doesn't mention. Checks run in this order:

1. Pydantic validation (422, unchanged from feature 1).
2. `duplicate_id`, `unknown_id` (422 `{"detail": "<code>"}`, unchanged).
3. **In use**: if any removed meal has a counting slot on an active day, respond **409** and change nothing (settings, plan, dishes, history all unchanged):

   ```json
   {
     "detail": {
       "code": "meal_in_use",
       "items": [
         { "id": "ebed", "name": "Ebéd", "dates": ["2026-12-10", "2026-12-12"] }
       ]
     }
   }
   ```

   - `items`: one per blocked meal, in the order of the current (pre-request) meals setting. Meals that aren't blocked are not listed.
   - `name`: the name currently stored (not a new name from the body).
   - `dates`: ISO dates of that meal's counting slots on active days, ascending, no duplicates.

If nothing is blocked, in one transaction, for each removed meal:

- For each of its counting slots on a past day, insert one `plan_history` row (shape below), using the meal's currently stored name and each dish's current title.
- Delete all its `plan_slots` rows (entries go by cascade), past ones and empty ones included. (No active counting slot can exist at this point; an empty active row is deleted too.)
- Delete its `recipe_meals` rows. A dish whose only meal was removed ends up with `meals: []` ("every meal"). The dish's `updated_at` does not change.

Then the setting is saved as in feature 1 and the response is `200` with the saved list.

### History row

One row per past counting slot of a removed meal:

| column | value |
|---|---|
| `date` | the slot date, ISO `YYYY-MM-DD` |
| `meal_name` | the meal's name at removal time |
| `not_cooking` | `1` if the slot was marked not cooking, else `0` |
| `entries_json` | JSON list in slot entry order, each `{"dish": "<title>" or null, "leftover": true/false}`; `[]` for a not-cooking slot |

A placement always has a dish title. A leftovers entry has the title of its dish, or `null` when it names none. Servings and cook are not recorded. Rows never change afterwards (renaming or deleting the dish later doesn't touch them).

### Removing team members: `PUT /api/settings/team`

The removed members are the ids in the current team that the body doesn't mention. Checks:

1. Pydantic validation (empty team, bad names: 422, unchanged).
2. `duplicate_id`, `unknown_id` (422, unchanged).
3. **In use**: if any removed member is the stored `cook` of a placement in a counting slot on an active day, respond **409** and change nothing:

   ```json
   {
     "detail": {
       "code": "cook_in_use",
       "items": [
         { "id": "p_1a2b3c4d", "name": "Anna", "dates": ["2026-12-10"] }
       ]
     }
   }
   ```

   Same rules for `items`, `name` and `dates` as for meals. A slot's meal doesn't matter here (an entry in a slot whose meal was removed before this feature still counts if the slot row exists).

If nothing is blocked, in one transaction: set `cook = NULL` on every plan entry whose cook is a removed member (these are all on past days, or in non-counting rows), then save the team as in feature 1. Those placements now read back with `cook: null`, meaning the main user.

Only a stored cook counts. Removing the main user (first in the list) is allowed even when placements on active days have `cook: null`; those simply belong to the new first person, the same as after reordering.

### Unchanged

- Renaming, reordering and adding meals or team members behave as in feature 1, and a PUT that removes nothing never returns 409.
- `GET /api/plan` still drops slots whose meal is not in the setting (for rows left by removals made before this feature).

## Design

### `backend/app/db.py`

- Add to `SCHEMA`:

  ```sql
  CREATE TABLE IF NOT EXISTS plan_history (
      id INTEGER PRIMARY KEY,
      date TEXT NOT NULL,
      meal_name TEXT NOT NULL,
      not_cooking INTEGER NOT NULL,
      entries_json TEXT NOT NULL
  );
  ```

  `CREATE TABLE IF NOT EXISTS` covers existing databases; `migrate` needs no change.
- New exception `InUseError(Exception)` with attributes `code: str` (`"meal_in_use"` / `"cook_in_use"`) and `items: list[dict]` (`{"id", "name", "dates"}`).
- `_OrderedList.save(items, on_remove=None)`: after the `duplicate_id` / `unknown_id` checks and before `DELETE FROM {table}`, if any current items are missing from the body and `on_remove` is given, call `on_remove(conn, removed)` with `removed: list[SettingItem]` in current order. It runs in the same connection/transaction, so raising from it rolls everything back.
- Two module-level functions holding the plan-side logic (both take the open connection, so the check, history, deletes and settings write are one transaction):
  - `_remove_meals(conn, removed: list[SettingItem], today: date) -> None`: raise `InUseError("meal_in_use", ...)` if blocked; otherwise write history rows, delete the slots and the `recipe_meals` rows.
  - `_remove_cooks(conn, removed: list[SettingItem], today: date) -> None`: raise `InUseError("cook_in_use", ...)` if blocked; otherwise null the cooks.
  - "Counting slot": `not_cooking = 1 OR EXISTS (SELECT 1 FROM plan_entries ...)`. Dates compare as ISO strings (`date >= today.isoformat()`).
- `SettingsRepo.save_meals(items, today: date)` and `save_team(items, today: date)` pass `on_remove=lambda conn, removed: _remove_meals(conn, removed, today)` (and likewise for cooks). `today` is a required argument so a caller can't forget it.

Why here and not in `PlanRepo` / the route: the check, the history write and the settings write must be atomic, and `_OrderedList.save` already owns that transaction. The plan-side SQL stays in small functions rather than in `_OrderedList`.

### `backend/app/main.py`

- `create_app(db_path: str, gateway: KifliGateway, today: Callable[[], date] = date.today)`. Tests pass a fixed date. (A stub of this parameter already exists so the tests load; it is unused until this feature.)
- `put_meals` / `put_team` call `settings.save_meals(body, today())` / `save_team(body, today())` and map `InUseError` to `HTTPException(409, {"code": err.code, "items": err.items})`. `SettingsError` still maps to 422.

### `backend/tests/test_plan_api.py`

`test_removed_meal_hides_its_slots` wrote slots on 2026-12-07 with the real clock, which is now an active day, so the removal would be blocked. It now writes its slots on 2020-01-06 and reads a range around that date; its assertions are unchanged (the removed meal's slots are gone, writing to it is `unknown_meal`). This is the only existing test change.

## Test plan

`backend/tests/test_removals_api.py`. Every client is built with `create_app(path, FakeGateway(), today=lambda: TODAY)`, `TODAY = 2026-12-10`. History is read with `sqlite3` from the test database.

- Meal blocked: a slot today; slots today, later and in the past (only active dates listed, sorted); not-cooking and leftovers-only slots count; two blocked meals listed in setting order with their stored names; a rename in the same PUT is not applied; settings, plan, dish meals and history unchanged after 409.
- A slot row emptied by deleting its dish doesn't block, and gets no history row.
- Past-only meal removed: 200; history holds one row per counting slot with date, stored (renamed) meal name, not-cooking flag and entries (placement, leftovers with dish, leftovers without dish); other meals' slots untouched; the removed meal's slots are gone after a restart; deleting a dish afterwards doesn't change history.
- Meal with no slots removed: 200, no history rows.
- Dish meals: the removed meal leaves every dish's list (detail and list endpoints); a dish left with none has `[]`; `updated_at` unchanged.
- Team member blocked: cook on today / later, with past dates left out; 409 shape; nothing changed.
- Team member cooking only in the past removed: 200; their past placements read back with `cook: null`; another member's cook stays.
- Removing the main user with `null`-cook placements on active days is allowed.
- 422 checks (`unknown_id`) still win over 409.

Run before the change: 13 of the 16 tests in `test_removals_api.py` fail (no 409, no `plan_history` table, dish meals and cooks not cleaned up). The 3 that pass already (removing the main user, 422 before 409 for the team, reorder/rename never blocked) guard against over-blocking. All 211 other tests pass, including the edited `test_plan_api.py`.

## Acceptance criteria

- [ ] `cd backend && uv run pytest` passes (all tests; the only existing test changed is `test_removed_meal_hides_its_slots`, as described above).
- [ ] Removing a meal that has a slot on today or a later date is rejected with 409 `meal_in_use` naming the dates; removing a team member who cooks a placement on an active day is rejected with 409 `cook_in_use`.
- [ ] Removing a meal used only on past days succeeds, and `plan_history` holds one row per past slot with the date, meal name and dish names (leftovers marked).
- [ ] A removed meal is dropped from every dish's `meals`; a removed team member's past placements read back with `cook: null`.
- [ ] Manual, on a copy of the real database (recipes 1 "Bread" and 2 "majom", default meals, team of one `me`, no plan slots). Pick a free port, e.g. check `lsof -i :8765` is empty (8000 is taken by an unrelated process). Replace `<today>` with today's date and `<past>` with any earlier date.
  1. `mkdir -p backend/data/scratch && cp backend/data/app.db backend/data/scratch/kifli-removals.db` (`backend/data/` is gitignored).
  2. `cd backend && KIFLI_APP_DB=data/scratch/kifli-removals.db uv run uvicorn app.main:app --host 127.0.0.1 --port 8765`
  3. `curl -X PUT -H 'content-type: application/json' -d '[{"id":"me","name":"Én"},{"name":"Anna"}]' 127.0.0.1:8765/api/settings/team` and note Anna's id.
  4. `curl -X PUT -H 'content-type: application/json' -d '{"entries":[{"dish":1,"cook":"<Anna id>"}]}' 127.0.0.1:8765/api/plan/<today>/ebed`, and `curl -X PUT -H 'content-type: application/json' -d '{"entries":[{"dish":2},{"leftover":true}]}' 127.0.0.1:8765/api/plan/<past>/vacsora`.
  5. `curl -X PUT -H 'content-type: application/json' -d '[{"id":"me","name":"Én"}]' 127.0.0.1:8765/api/settings/team` returns 409 `cook_in_use` with Anna and `[<today>]`.
  6. `curl -X PUT -H 'content-type: application/json' -d '[{"id":"reggeli","name":"Reggeli"},{"id":"tizorai","name":"Tízórai"},{"id":"uzsonna","name":"Uzsonna"},{"id":"vacsora","name":"Vacsora"}]' 127.0.0.1:8765/api/settings/meals` (no `ebed`) returns 409 `meal_in_use` with Ebéd and `[<today>]`.
  7. The same body without `vacsora` instead (and with `ebed`) returns 200; `sqlite3 data/scratch/kifli-removals.db 'select date, meal_name, not_cooking, entries_json from plan_history'` shows `<past>|Vacsora|0|[{"dish": "majom", "leftover": false}, {"dish": null, "leftover": true}]`, and the plan range GET no longer has the vacsora slot.
  8. Stop the server and delete the copy: `rm -r backend/data/scratch`.
