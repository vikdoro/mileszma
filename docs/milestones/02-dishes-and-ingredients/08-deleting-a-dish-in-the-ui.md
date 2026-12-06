# Deleting a dish in the UI

Status: done

Milestone 2, feature 8. Feature list: `docs/milestones/02-dishes-and-ingredients/README.md`. Backend behaviour (done): `03-deleting-a-dish-used-in-the-plan.md`. Editor layout and save bar: `05-responsive-dish-editor-layout.md`. Wording: `docs/hungarian-ui.md`. The "in use" wording and date format follow the M1 meals sheet (`frontend/src/lib/listDraft.ts`, `blockedText`; `components/plan/MealsEditor.tsx`).

## Goal

The editor's `Törlés` → `Biztosan törlöd?` → `Igen, törlöm` flow already calls `DELETE /api/recipes/{id}` and goes back to the list on success, but any error just shows a generic line and leaves the confirmation open. Since feature 3 the backend refuses to delete a dish used on an active day (409 `dish_in_use` with the dates). Make the editor:

- explain in Hungarian why the dish can't be deleted and on which dates, keeping the dish and the user's unsaved edits on the page;
- treat a 404 as "already deleted";
- lock the buttons while a delete (or a save) runs.

The plan view needs no change: a deleted dish's past leftovers entries come back from `GET /api/plan` as `dish: null` and already render as `Maradék`; this spec adds tests that pin that down.

## Non-goals

- Any backend change.
- A link from the message to the plan. The message names the dates; the plan's `Első nap` picker gets the user there. A link would need to carry a date range into the plan page, which feature 9 designs; adding a second way now would have to be redone.
- Removing the dish from those days from inside the editor.
- Deleting from the dish list page.
- Changing the confirmation wording or the save bar layout from feature 5.

## Behavior

All of this is in the sticky save bar of `DishEditPage` (`/etelek/:id`). A new dish (`/etelek/uj`) has no `Törlés`, as now.

1. **Confirmation (unchanged).** `Törlés` opens `Biztosan törlöd?` with `Igen, törlöm` / `Mégse`. Nothing is sent until `Igen, törlöm`. `Mégse` closes it.
2. **Start.** `Igen, törlöm` clears any message in the bar and sends one `DELETE /api/recipes/{id}`. While it runs, `Mentés`, `Igen, törlöm` and `Mégse` are disabled (the confirmation stays visible). A form submit (e.g. Enter in a field) while deleting does nothing.
3. **204** → navigate to `/etelek`. The list is fetched fresh there, so the dish is gone.
4. **404** (any detail) → the dish is already gone: navigate to `/etelek`, no message.
5. **409 `dish_in_use`** (`detail.code === "dish_in_use"` and `detail.items[0].dates` a non-empty array of strings): close the confirmation (back to `Törlés`, enabled), stay on the page, and show in the bar's existing `role="alert"` line:

   `Nem törölhető, mert be van tervezve: <dates> Előbb vedd ki a tervből.`

   `<dates>` is exactly what M1's `blockedText` makes: at most three dates as `dec. 10., dec. 12.` (Hungarian short month and day, same `dayInfo(...).monthDay` format), then ` és még <n> napon.` if there are more. Because the month-day format ends with a full stop, the text always reads as one sentence before `Előbb…`. Dates are shown as given (the backend sends them ascending, active days only); no `Ma` / `Holnap` wording, as in M1.

   Examples:
   - `["2026-12-10","2026-12-12"]` → `Nem törölhető, mert be van tervezve: dec. 10., dec. 12. Előbb vedd ki a tervből.`
   - 5 dates → `Nem törölhető, mert be van tervezve: dec. 10., dec. 11., dec. 12. és még 2 napon. Előbb vedd ki a tervből.`

   Nothing else on the page changes: every field keeps what the user typed (saved or not), no PUT is sent, `Mentés` works and saves the edits. The dish list is unchanged (the backend kept the dish).
6. **Any other error** (500, a 409 with another or malformed body, a network failure, …): close the confirmation and show `errorMessage(err)` in the same alert (`A kérés nem sikerült (500).`, `A kérés nem sikerült (409).`, `A szerver nem érhető el.`). Fields are kept, as in 5.
7. **Message lifetime.** The message stays until the next `Igen, törlöm` or `Mentés` (save already clears it / replaces it with a validation message). Opening the confirmation again does not clear it.
8. **While a save runs** (`Mentés` pressed, PUT pending): `Törlés` and `Igen, törlöm` are disabled, so a delete can't race a save.
9. **Leaving mid-delete.** If the page unmounts before the answer arrives (e.g. `Vissza az ételekhez`), the late answer changes no state and does not navigate (an `alive` ref, as `SettingsListEditor` does).
10. **Plan view after a past-only deletion** (no code change expected): a past slot that had the dish's placement and leftovers shows the other dishes and a plain `Maradék` chip; a past slot left empty was removed by the backend and shows as an empty row that can still be planned; nothing shows `Ismeretlen étel` or the deleted name; a dish-less leftovers chip opens the `Maradék` panel.

## Design

### `frontend/src/lib/dishDelete.ts` (new; a throwing stub is in place)

```ts
export function dishInUseDates(err: unknown): string[] | null;
export function dishInUseText(dates: string[]): string;
```

- `dishInUseDates`: `err instanceof ApiError && err.status === 409`, `err.detail` an object with `code === "dish_in_use"`, `items` a non-empty array whose first item has `dates` as a non-empty array; returns those dates, else `null`. The item's `id` is a number here (strings for `meal_in_use` / `cook_in_use`), so don't reuse `blockedItems` / `BlockedItem` (typed for string ids and the settings codes); write the small check here.
- `dishInUseText`: `` `${blockedText("Nem törölhető, mert be van tervezve", dates)} Előbb vedd ki a tervből.` `` — reuse `blockedText` from `lib/listDraft.ts` so the date list is worded identically to the meals sheet (same prefix as `MealsEditor`).
- Why a separate module: keeps `DishEditPage` thin and makes the wording unit-testable, as `listDraft` does for M1.

### `frontend/src/pages/DishEditPage.tsx`

- New state `deleting` (boolean) and an `alive` ref (`useRef(true)`, set false on unmount).
- `remove()`:
  ```ts
  if (recipeId === null || deleting || saving) return;
  setDeleting(true); setError(null);
  try { await api.deleteRecipe(recipeId); if (alive.current) navigate("/etelek"); }
  catch (err) {
    if (!alive.current) return;
    if (err instanceof ApiError && err.status === 404) { navigate("/etelek"); return; }
    const dates = dishInUseDates(err);
    setError(dates ? dishInUseText(dates) : errorMessage(err));
    setConfirmDelete(false);
  } finally { if (alive.current) setDeleting(false); }
  ```
  (Shape, not exact code. Avoid setting state after `navigate` unmounted the page; the `alive` guard covers it.)
- `save()`: return early when `deleting`.
- Buttons: `Mentés` `disabled={saving || deleting}`; `Törlés` `disabled={saving}`; `Igen, törlöm` `disabled={saving || deleting}`; `Mégse` `disabled={deleting}`. Add `disabled:opacity-50` (or the bar's existing disabled style) to the ones that lack it.
- The alert stays the existing `{error && <p role="alert" …>}` in the bar; no new element.
- Import `ApiError` from `../api/client`.

### `docs/hungarian-ui.md`

Already updated by this spec (DishEditPage, "Dish used on an active day").

### Plan view

No change. `PlanPage.tsx` already renders `dish: null` leftovers as `Maradék` (`leftoverText`) and missing slots as empty rows.

## Test plan

New files (written with this spec; the executor doesn't edit them):

- `frontend/src/lib/dishDelete.test.ts` (4 tests): `dishInUseDates` accepts a real `dish_in_use` 409 and rejects other codes, empty/non-array dates or items, string/null details, 404, 500, `TypeError`, `null`; `dishInUseText` for 1, 2 and 5 dates.
- `frontend/src/pages/DishEditPage.delete.test.tsx` (14 tests), real `DishesPage` at `/etelek` and a stateful fake backend: confirm/cancel sends nothing; unused dish → one DELETE, back to the list without it; 404 → list, no alert; 409 → exact message in the bar's alert, confirmation closed, `Törlés`/`Mentés` enabled, page and fields kept; >3 dates; unsaved edits (name, notes) kept and then saved by `Mentés` with one PUT; dish still in the list after going back; a new attempt clears the message and can succeed; mid-delete disabled buttons and only one DELETE; `Törlés` / `Igen, törlöm` disabled during a save; 500, network failure, other 409 → generic messages.
- `frontend/src/pages/PlanPage.deletedDish.test.tsx` (3 tests): the plan as returned after a past-only deletion (behaviour 10). These pass already and guard against regressions.

Existing tests stay unchanged and must keep passing, notably `DishEditPage.layout.test.tsx` (save bar), `DishEditPage.test.tsx`, `App.test.tsx` ("returns to the dish list after deleting a dish").

Run when written: `cd frontend && npx vitest run` → 36 files, 408 tests, 13 failing (4 in `dishDelete.test.ts`: stub throws `not implemented`; 9 in `DishEditPage.delete.test.tsx`: no dish_in_use text, confirmation left open, buttons not disabled, 404 not treated as gone). The 5 passing new editor tests and the 3 plan tests pin behaviour that already holds.

## Acceptance criteria

- [ ] `cd frontend && npx vitest run` passes: 408 tests in 36 files, no existing or new test edited.
- [ ] `cd frontend && npm run build` passes (`tsc -b` + vite build). (No linter is configured in this repo.)
- [ ] `cd backend && uv run pytest` still passes: 265 tests (no backend change).
- [ ] `docs/hungarian-ui.md` lists the new string (done by the spec).
- [ ] Manual check below passes at 390px and 1280px.

### Manual check

Run from the repo root. Never touch, move or delete `backend/data/kifli_auth.json` or `backend/data/app.db`. Ports: backend `8782`, Vite `5197`; `lsof -nP -iTCP:8782 -sTCP:LISTEN` and `lsof -nP -iTCP:5197 -sTCP:LISTEN` must print nothing (8000 is held by an unrelated process; if one is busy pick another free port and use it throughout). The backend decides "active" with the real clock (server local date), so all dates are computed from the real today with macOS `date` in the shell and passed to the script; don't run this across midnight.

1. Fresh scratch DB (the backend creates tables and the default meals `reggeli`, `tizorai`, `ebed`, `uzsonna`, `vacsora`):
   ```sh
   mkdir -p backend/data/scratch && rm -f backend/data/scratch/dish-delete-ui.db
   ```
2. Terminal A: `cd backend && KIFLI_APP_DB=data/scratch/dish-delete-ui.db uv run uvicorn app.main:app --host 127.0.0.1 --port 8782`
3. Terminal B: `cd frontend && KIFLI_API_PROXY=http://127.0.0.1:8782 npx vite --host 127.0.0.1 --port 5197 --strictPort`
4. Terminal C, from the repo root — dates and seed data:
   ```sh
   export TODAY=$(date +%F) LATER=$(date -v+2d +%F) P2=$(date -v-2d +%F) P3=$(date -v-3d +%F)
   B=http://127.0.0.1:8782/api
   post() { curl -s -X POST $B/recipes -H 'Content-Type: application/json' --data-binary "{\"title\":\"$1\",\"servings\":4,\"steps\":[],\"notes\":\"\",\"ingredients\":[],\"meals\":[],\"side\":\"none\"}"; echo; }
   post 'Gulyásleves'      # id 1: used today and later (blocked at both widths)
   post 'Pörkölt'          # id 2: used only on P2 (deleted at 390px)
   post 'Paprikás csirke'  # id 3: used only on P3 (deleted at 1280px)
   post 'Lecsó'            # id 4: shares the past slots, stays
   post 'Lencsefőzelék'    # id 5: unused (deleted at 390px)
   post 'Rakott krumpli'   # id 6: unused (deleted behind the page's back at 1280px → 404 path)
   put() { curl -s -o /dev/null -w "%{http_code} PUT $1/$2\n" -X PUT "$B/plan/$1/$2" -H 'Content-Type: application/json' --data-binary "$3"; }
   put $TODAY ebed    '{"not_cooking":false,"entries":[{"dish":1}]}'
   put $LATER vacsora '{"not_cooking":false,"entries":[{"dish":1}]}'
   put $P2 ebed       '{"not_cooking":false,"entries":[{"dish":2},{"dish":4}]}'
   put $P2 vacsora    '{"not_cooking":false,"entries":[{"leftover":true,"dish":2}]}'
   put $P3 ebed       '{"not_cooking":false,"entries":[{"dish":3},{"dish":4}]}'
   put $P3 vacsora    '{"not_cooking":false,"entries":[{"leftover":true,"dish":3}]}'
   curl -s -o /dev/null -w "%{http_code}\n" -X DELETE $B/recipes/1   # 409 (do not proceed on 204)
   curl -s -X DELETE $B/recipes/1; echo                               # body: {"detail":{"code":"dish_in_use","items":[{"id":1,"name":"Gulyásleves","dates":["<TODAY>","<LATER>"]}]}}
   ```
   The posts must print ids 1–6 in this order and every PUT `200`; otherwise stop and start again from step 1.
5. One headless `playwright-core` script (install in the scratchpad: `mkdir -p <scratchpad>/pw && cd <scratchpad>/pw && npm i playwright-core`; write the script there and run it with `node` from there, with the four date variables exported from step 4). `chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" })`. On every page, before navigating: `page.route("**/api/kifli/**", …)` answers `/api/kifli/status` with `{"connected":true}` (200 JSON) and aborts and logs anything else under `/api/kifli/` (a logged abort fails the check). `md(iso)` = `new Intl.DateTimeFormat("hu-HU", {month:"short", day:"numeric", timeZone:"UTC"}).format(new Date(iso + "T00:00:00Z"))`. `bar` = the `.sticky.bottom-0` element. After each sub-step check `document.documentElement.scrollWidth <= innerWidth` and take a screenshot into the scratchpad.

   For `{width: 390, height: 844}` with `X=2` (Pörkölt), `U=5`, past date `P2`, then `{width: 1280, height: 800}` with `X=3` (Paprikás csirke), `U=6`, past date `P3`, each on a fresh page:

   - a. **Blocked.** Open `http://127.0.0.1:5197/etelek/1`, wait for heading `Étel szerkesztése`. Change `Név` to `Gulyásleves próba`. Add a route for `DELETE **/api/recipes/1` that waits 800 ms and then `route.continue()`. Click `Törlés`, then `Igen, törlöm`; within the 800 ms `Mentés`, `Igen, törlöm` and `Mégse` in `bar` are disabled. Then `bar`'s `role=alert` text is exactly `` `Nem törölhető, mert be van tervezve: ${md(TODAY)}, ${md(LATER)} Előbb vedd ki a tervből.` ``; `Biztosan törlöd?` is gone; `Törlés` and `Mentés` are enabled; `Név` is still `Gulyásleves próba`; the alert's bounding box is inside the viewport. Unroute. Click `Vissza az ételekhez`: the list shows `Gulyásleves` (not `Gulyásleves próba`).
   - b. **Unused dish** (390 only). Open `/etelek/5`, `Törlés` → `Igen, törlöm`; the URL becomes `/etelek` and the list has no `Lencsefőzelék`, still has `Gulyásleves` and `Lecsó`.
     **Already deleted** (1280 only). Open `/etelek/6`, wait for the heading, then from Node `await fetch("http://127.0.0.1:8782/api/recipes/6", {method: "DELETE"})` (expect 204). Now `Törlés` → `Igen, törlöm`: the URL becomes `/etelek`, no `role=alert` anywhere, no `Rakott krumpli` in the list.
   - c. **Past-only dish.** Open `/etelek/X`, `Törlés` → `Igen, törlöm`; URL `/etelek`, the dish is not in the list.
   - d. **Plan.** Open `http://127.0.0.1:5197/`, fill `Első nap` with `P3`. In `[data-testid=plan-days]`, the region whose `aria-label` ends with `, ${md(P)}` (P = this viewport's past date): its `Ebéd` group has one `[data-kind=dish]` chip `Lecsó` and no leftovers chip; its `Vacsora` group has one `[data-kind=leftover]` chip with text `Maradék`. Neither `Pörkölt` (after 390) / `Paprikás csirke` (after 1280) nor `Ismeretlen étel` appears in `plan-days`. The today card's `Ebéd` still shows `Gulyásleves`. Clicking the `Maradék` chip opens a dialog with heading `Maradék`; close it with Escape.

6. Final state, terminal C: `curl -s $B/recipes` lists exactly `Gulyásleves` and `Lecsó`; `curl -s "$B/plan?start=$P3&end=$LATER"` shows `$P3`/`$P2` `ebed` with only `{"dish":4,…}`, `$P3`/`$P2` `vacsora` with one `{"leftover":true,"dish":null,…}`, and the `$TODAY` / `$LATER` slots with dish 1. `sqlite3 backend/data/scratch/dish-delete-ui.db 'select date, meal_name, entries_json from plan_history order by date, id'` shows four rows: `$P3|Ebéd|[{"dish": "Paprikás csirke", "leftover": false}]`, `$P3|Vacsora|[… "leftover": true}]`, and the same two for `$P2` with `Pörkölt`.
7. Stop Vite and the backend; `rm -r backend/data/scratch`.
