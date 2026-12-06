# Override indicator and reset

Status: done

Milestone 2, feature 11 (the last of the milestone). Feature list: `docs/milestones/02-dishes-and-ingredients/README.md`. Plan: `docs/plan.md` (milestone 2: "The placement shows that it differs"; the override is a frozen copy). Backend contract (done, unchanged here): `02-ingredient-override-in-the-plan-api.md` (`ingredients` `null` or omitted = no override, `[]` is an override, PUT replaces the slot so omitting/`null` clears, no comparison with the dish). Builds on feature 10 (`10-ingredient-override-for-one-occasion.md`: `OverrideEditor`, `DishPanel` editing mode, `withIngredients`, `PlanPage.saveIngredients`/`store`) and on M1 feature 13 (`docs/milestones/01-meal-planner/13-servings-and-cook-per-placement.md`: the chip's `<small>` note `N adag · <cook>`, the panel's servings `Visszaállítás`).

## Goal

Make an ingredient override visible and undoable: the chip of a placement with an override shows `módosított hozzávalók`, the dish panel says the list differs and offers `Eredeti hozzávalók visszaállítása`, which clears the override (with a short confirmation). Saving the override editor without a real change no longer creates an override, so the marker never appears for a list the user did not change.

## Non-goals

- Showing *how* the override differs from the dish (backlog: "Show how an override differs").
- Comparing an override with the dish's **current** list anywhere in the plan view (no dish fetch for chips or the panel). An override that the user edited back to equal the dish is still an override (it is a frozen copy) and shows the marker; reset is the way back.
- Any backend change. Any change to `IngredientRow`, `ProductPicker`, `Sheet`, `DishEditPage`, `api/client.ts`, `api/types.ts`.
- Reset from inside the override editor, or an undo after reset.
- Using overrides in shopping (milestone 3).

## Decision on the open point from feature 10 (unchanged save)

Feature 10 stores whatever the editor saves, so opening the editor and pressing `Mentés ennél az alkalomnál` without changing anything wrote an override equal to the dish. Options were (a) show the marker for any `ingredients` array, accepting that case, or (b) stop the editor from writing an unchanged list.

**Chosen: both, in their simplest form.**

- The **marker rule is (a)**: a placement has an override exactly when `entry.ingredients` is an array (`[]` included). No dish fetch, no comparison in the plan view. This is also the truthful rule for a frozen copy: once stored, the list no longer follows dish edits, which is what the marker warns about.
- The **editor gets a narrow (b)**: `Mentés ennél az alkalomnál` compares the edited list with **the list the editor opened with** (the dish's list when there was no override, otherwise the override). If they are the same after normalisation, it sends nothing and just closes, like `Mégse`. No extra fetch is needed: the editor already holds its starting list. Starting from the dish, an unchanged save therefore leaves no override and no marker. Starting from an override, an unchanged save sends nothing, which is equivalent to re-sending the same override.

Why not the full (b) (compare against the dish even when starting from an override): it needs a dish fetch on every save from an override and turns an override back into "no override" silently, which contradicts the backend's frozen-copy rule (`02-…` "No normalisation against the dish"). The reset control covers that case explicitly.

## Behavior

### Chip marker (`EntryChip` in `PlanPage.tsx`)

- A dish chip (`data-kind="dish"`) whose entry has `Array.isArray(entry.ingredients)` (including `[]`) renders, as its **last** child, `<span data-override>módosított hozzávalók</span>` (lowercase, exactly that text). Otherwise no such element. Leftovers chips never show it (their `ingredients` is always `null`). A chip for an unknown dish (`Ismeretlen étel`) shows it too when the data has an override.
- It is a `span`, not a `small`, so `chip.querySelector("small")` keeps returning the servings/cook note (existing tests use that).
- Child order: title `span` (still `firstElementChild`), then the note `small` when non-empty (unchanged, `placementNote` unchanged), then the marker.
- Accessible name: the chip is a button with no `aria-label`; its name is its text, so it ends with `módosított hozzávalók` when marked. A chip without an override keeps exactly its current text (`textContent === title` when there is no note).
- Layout, 390px to desktop: the chip may wrap between its parts but never inside the note or marker and never overflows the row:
  - chip classes: replace `inline-flex max-w-full items-center gap-2 break-words rounded-full …` with `inline-flex max-w-full flex-wrap items-center gap-x-2 gap-y-0.5 break-words rounded-2xl …` for **both** dish and leftovers chips (shared `base`). `rounded-2xl` (16px) still reads as a pill on a one-line chip (~28px tall) and keeps text clear of the corners on a two-line chip; `rounded-full` would make a two-line chip a stadium with clipped-looking corners.
  - marker classes: `whitespace-nowrap text-xs font-medium text-amber-800` (amber-800 on white is ≥ 4.5:1). The note `small` keeps `whitespace-nowrap text-xs text-gray-500`.
  - So at 390px `Paprikás csirke` + `6 adag · Anna` + `módosított hozzávalók` wraps between its parts as the row width allows (in the 390px plan the dish column is about 200px wide, so title, note and marker each take a line; on wider rows title and note may share one), always inside the row.

### Panel status (`DishPanel`, normal mode)

When the dish is known and the entry exists (the condition that shows the servings stepper) **and** `Array.isArray(entry.ingredients)`, directly below the `Hozzávalók ennél az alkalomnál` button (above `Eltávolítás innen`) show a block:

- text (`<p>`, `mt-2 text-sm text-amber-800`):
  - non-empty override: `Módosított hozzávalók ennél az alkalomnál.`
  - `[]`: `Módosított hozzávalók ennél az alkalomnál: nincs hozzávaló.`
- below it, the button **`Eredeti hozzávalók visszaállítása`** (text-link style like the servings `Visszaállítás`, but a 40px target: `inline-flex min-h-10 items-center text-sm text-green-700 underline disabled:opacity-40`), `disabled` while the slot is saving (`busy`).

Without an override neither the text nor the button exists. The `Hozzávalók ennél az alkalomnál` button keeps its label in both cases. Decision: the note sits with the ingredients button rather than under the `h2`, so the status, the editor entry point and the reset are one group; the `h2` stays the dish title.

While the override editor is open (feature 10's edit mode) none of this is shown (the editor replaces the controls); after `Mégse` or a save it is back. Reset therefore lives only in the panel. (Decision: a reset while the editor holds drafts would leave the drafts stale; the editor already has `Mégse`.)

### Reset

1. `Eredeti hozzávalók visszaállítása` replaces itself with an inline confirmation (same block, no new sheet): text `Biztosan visszaállítod? A módosított lista elvész.` and two buttons, primary `Igen, visszaállítom` (`min-h-10`, green filled) and secondary `Mégse` (`min-h-10`, bordered). Nothing is sent. Decision: confirm, because the reset throws away a list the user built by hand and there is no undo; one extra tap is cheap. Pattern: the dish editor's `Biztosan törlöd?` (feature 8).
2. `Mégse` closes the confirmation (back to the reset button); nothing is sent.
3. `Igen, visszaállítom` is disabled while the slot is saving (e.g. a servings change started while confirming); `Mégse` stays enabled.
4. `Igen, visszaállítom` closes the confirmation at once and saves the slot through the page's normal `save()` (the one servings/cook use): body = `withIngredients(cachedSlot, dish, null)`: this placement's entry with `ingredients: null` (explicit `null`, servings and cook kept), every other entry copied unchanged (their overrides included), `not_cooking: false`. The cached slot is read at click time (`slots.get(key)`, as servings/cook do).
5. While it saves: the usual slot `busy` state: the chip is disabled, the panel's stepper, cook buttons, editor button and reset button are disabled. A second click does nothing.
6. Success: the stored slot comes back with `ingredients: null`; the chip loses its marker, the panel (still open, same dialog) loses the note and the reset button, servings/cook unchanged. Opening the editor afterwards fetches the dish and starts from its list. Survives a reload (it is stored).
7. Failure: the page-level alert `A változást nem sikerült menteni.` (as every servings/cook save), the cached slot is unchanged, so the marker, the note and the (enabled) reset button stay.
8. Closing the sheet mid-reset: the PUT still finishes and updates the chip (no sheet reopens), as every `save()`.

### Override editor: unchanged save sends nothing

In `OverrideEditor`, `Mentés ennél az alkalomnál` now runs:

1. If the slot is saving, do nothing (unchanged).
2. **New:** if `sameIngredients(drafts.map(fromDraft), start)` is true, call `onDone()` (leave edit mode, back to the panel) and send nothing; no validation message.
3. Otherwise as in feature 10 (`ingredientsError`, then `onSave(drafts.map(fromDraft))`, …).

`start` is `initialDrafts.map(fromDraft)`, computed once when the drafts are first set: from `override.map(toDraft)` at mount, or from `recipe.ingredients.map(toDraft)` when the dish loads. (Both sides go through `toDraft` → `fromDraft`, so text/number round-tripping cannot create a difference.) While loading or after a load failure there is no save button, so there is nothing to compare.

Effects (all pinned by tests): opening and saving from the dish → no PUT, no marker; `60` → `60,0` (parses to 60) → no PUT; a name with added spaces → no PUT (the backend trims names, so it would store the same list); changing and changing back → no PUT; an empty dish saved empty → no PUT; an override (also `[]`) saved unchanged → no PUT, marker stays. Any real change (amount, unit, source, product, name text, order, added/removed row) saves as before.

### `sameIngredients(a, b)`

`true` exactly when `a.length === b.length` and for every index `i`:

- `a[i].name.trim() === b[i].name.trim()` (case-sensitive),
- `amount`, `unit`, `source` strictly equal (`===`; `null` equals `null`),
- if `a[i].source === "kifli"`: `kifli_product` values deeply equal as JSON values (objects compared key by key regardless of key order, arrays element-wise, primitives with `===`, `null` only equals `null`); if the source is `"home"` the products are ignored (`fromDraft` and the backend drop them).

Order-sensitive (a reordered list is a change). Does not modify its arguments.

### Editing a dish does not change an overridden placement

Already true by construction (backend frozen copy; `DishEditPage` only writes `/api/recipes/:id`; the plan view reads `ingredients` from `GET /api/plan`). Pinned by a test that edits the dish through `DishEditPage` (reached from the panel's `Étel szerkesztése`), saves, returns to the plan and checks: no plan PUT, the overridden placement still shows the marker and its editor starts from the override (old amount), the plain placement of the same dish shows no marker and its editor starts from the dish's new list.

## Design

### `frontend/src/lib/ingredientDraft.ts`

Add (with a small private `jsonEqual(a: unknown, b: unknown): boolean` helper):

```ts
// Feature 11 (M2): is an edited override list the same as the one the editor opened with?
export function sameIngredients(a: Ingredient[], b: Ingredient[]): boolean
```

Nothing else in the file changes.

### `frontend/src/lib/picker.ts`

Widen `withIngredients(slot, dish, ingredients: Ingredient[] | null)`; body unchanged (`{ ...e, ingredients }`), so `null` clears. Existing callers and tests are unaffected.

### `frontend/src/components/plan/OverrideEditor.tsx`

Add a `start` ref (`useRef<Ingredient[] | null>`), set from the initial drafts at mount (override) or when the dish loads; in `save()` insert step 2 above before validation. Import `sameIngredients`. Nothing else changes.

### `frontend/src/components/plan/DishPanel.tsx`

- New prop `onResetIngredients: () => void`.
- New local component `OverrideStatus({ ingredients, busy, onReset })` holding the `confirming` state (so the state is dropped whenever the block unmounts: entering edit mode, reset succeeded, sheet closed). Rendered after the editor button when `Array.isArray(entry.ingredients)`. Markup per Behavior; `Igen, visszaállítom` → `setConfirming(false); onReset()`.

### `frontend/src/pages/PlanPage.tsx`

- `EntryChip`: new `base` classes (see Behavior) and the marker span after the note.
- `DishPanel` gets `onResetIngredients={() => resetIngredients(sheet, sheet.dish)}` with
  ```ts
  const resetIngredients = (sh: SlotSheet, dish: number) =>
    void save(sh.date, sh.meal.id, withIngredients(slots.get(slotKey(sh.date, sh.meal.id)), dish, null));
  ```
  (Reuses `save`: page alert on failure, busy mark, store on success. The sheet is not closed.)

### `docs/hungarian-ui.md`

- **Plan dish panel** bullet: add: with an override, below the button, `Módosított hozzávalók ennél az alkalomnál.` (or `Módosított hozzávalók ennél az alkalomnál: nincs hozzávaló.` for an empty override) and `Eredeti hozzávalók visszaállítása`, which asks `Biztosan visszaállítod? A módosított lista elvész.` with `Igen, visszaállítom` / `Mégse` (milestone 2 feature 11). Saving the override editor without a change sends nothing.
- Wherever the plan chip's note (`N adag · <cook>`) is described, add the marker `módosított hozzávalók` after it for a placement with an override (feature 11). If no chip entry exists, add it to the plan section next to the panel bullet.

## Test plan

New / changed, already in place (vitest, mocked `fetch`, held PUTs released inside `act`):

- `frontend/src/lib/ingredientDraft.same.test.ts` (new, 6 tests): `sameIngredients`: equal lists (empty, copies), order and length, trimmed name / case / amount / unit / source, product by value regardless of key order (id, price, pack, null), home product ignored, arguments untouched.
- `frontend/src/pages/PlanPage.overrideMarker.test.tsx` (new, 14 tests), in-memory plan + dish backend (PUT echoes `ingredients ?? null`, leftovers `null`):
  - chip: marker on a non-empty and an empty override, none on `null`, absent key or leftovers; text, last child, title first, not a `small`, accessible name; with `6 adag · Anna` the order title/note/marker, `flex-wrap`, `rounded-2xl` (not `rounded-full`), marker `whitespace-nowrap`;
  - panel: the two note texts, reset `min-h-10`, nothing without an override; no reset or note inside the editor, back after `Mégse`;
  - reset: confirmation then `Mégse` sends nothing; confirmed reset → exact PUT body (servings 6, cook Anna kept, other overrides and a leftovers entry unchanged), note/marker gone, panel open, editor fetches the dish, other overrides (same slot, same dish other day) untouched, survives remount, no dish write; `[]` reset; mid-save disabled controls and chip, second click nothing, closing the sheet still updates the chip; `Igen` disabled while a servings save is in flight (and that save keeps the override); PUT 500 → page alert, everything kept;
  - unchanged save: from the dish (plain, `60,0`, padded name, change-and-revert, empty dish) → no plan PUT, no marker; from an override (non-empty and `[]`) → no PUT, marker stays; a real change → PUT, marker and note appear;
  - dish edited in `DishEditPage` (via `Étel szerkesztése`, `Mentés`) → no plan PUT, override placement keeps marker and list (40), plain placement follows the dish (80).
- `frontend/src/pages/PlanPage.override.test.tsx` (feature 10), **two tests deliberately changed** (and commented as such):
  - `"an override equal to the dish's list is still saved as given"` → renamed `"saving the dish's list unchanged sends nothing and closes the editor"`: now expects no PUT, the editor closed and the slot unchanged. Why: the behaviour change above.
  - `"a 422 shows the field error message"`: now removes `Vöröshagyma` before saving, because an unchanged save no longer reaches the PUT. Expectations unchanged.

Run now: `cd frontend && npx vitest run` → **21 failed, 459 passed (480 tests in 42 files)**. The 21: the 6 `sameIngredients` tests (not a function), the 14 new page tests (no marker / note / reset; unchanged saves still PUT) and the renamed feature 10 test. The changed 422 test passes already. A throwaway implementation following this spec made all 480 pass and `npx tsc -b` clean; it was removed.

No other existing test is changed. Existing chip tests (`PlanPage.test.tsx`, `.servings`, `.team`, `.picker`, `.leftovers`, `.notCooking`, `.newDish`, `.deletedDish`, `.returnTrip`) query the title text, `firstElementChild`, the first `small`, or the button name of chips **without** an override, all of which this design keeps.

## Acceptance criteria

- [ ] `cd frontend && npx vitest run` passes: **480 tests in 42 files** (was 460 in 40). No test file edited (the two changes above are already made).
- [ ] `cd frontend && npm run build` passes (includes `tsc -b`). (The frontend has no lint script/config; nothing to compare.)
- [ ] `cd backend && uv run pytest` still passes: 265 tests (no backend change).
- [ ] `git diff --stat` touches only `frontend/src/lib/ingredientDraft.ts`, `frontend/src/lib/picker.ts`, `frontend/src/components/plan/OverrideEditor.tsx`, `frontend/src/components/plan/DishPanel.tsx`, `frontend/src/pages/PlanPage.tsx`, `docs/hungarian-ui.md`, this spec's and the README's `Status:` lines, plus the test files listed above (already present).
- [ ] Manual check below passes at 390px and 1280px.

### Manual check

Run from the repo root. Never touch, move or delete `backend/data/app.db` or `backend/data/kifli_auth.json`. Ports: backend `8794`, Vite `5202`; `lsof -nP -iTCP:8794 -sTCP:LISTEN` and `lsof -nP -iTCP:5202 -sTCP:LISTEN` must print nothing (8000 is held by an unrelated process; if one is busy pick another free port and use it throughout). Dates come from the real today via macOS `date`; don't run this across midnight (start it again from step 1 if the date changed). If the sandbox stops Chrome reaching `127.0.0.1`, run the script with the sandbox disabled.

1. Fresh scratch DB (the backend creates the tables, the default meals `reggeli`, `tizorai`, `ebed`, `uzsonna`, `vacsora`, and the one-person team `me`):
   ```sh
   mkdir -p backend/data/scratch && rm -f backend/data/scratch/reset.db
   ```
2. Terminal A: `cd backend && KIFLI_APP_DB=data/scratch/reset.db uv run uvicorn app.main:app --host 127.0.0.1 --port 8794`
3. Terminal B: `cd frontend && KIFLI_API_PROXY=http://127.0.0.1:8794 npx vite --host 127.0.0.1 --port 5202 --strictPort`
4. Terminal C, from the repo root — dates, team and seed:
   ```sh
   export D1=$(date -v+1d +%F) D2=$(date -v+2d +%F) D3=$(date -v+3d +%F) D4=$(date -v+4d +%F)
   B=http://127.0.0.1:8794/api
   curl -s -X PUT $B/settings/team -H 'Content-Type: application/json' --data-binary '[{"id":"me","name":"Én"},{"name":"Anna"}]' > backend/data/scratch/team.json
   ANNA=$(python3 -c 'import json;print([p["id"] for p in json.load(open("backend/data/scratch/team.json")) if p["name"]=="Anna"][0])'); echo "$ANNA"
   MIZO='{"product_id":12345,"name":"Mizo tejföl 20%","price":389,"image_url":null,"description":null,"textual_amount":null,"pack":{"amount":330,"unit":"g"},"in_stock":true}'
   CH60='{"name":"Csirkemell","amount":60,"unit":"dkg","source":"home","kifli_product":null}'
   CH40='{"name":"Csirkemell","amount":40,"unit":"dkg","source":"home","kifli_product":null}'
   TF="{\"name\":\"Tejföl\",\"amount\":2,\"unit\":\"dl\",\"source\":\"kifli\",\"kifli_product\":$MIZO}"
   HA='{"name":"Vöröshagyma","amount":1,"unit":"pcs","source":"home","kifli_product":null}'
   curl -s -X POST $B/recipes -H 'Content-Type: application/json' --data-binary "{\"title\":\"Paprikás csirke\",\"servings\":4,\"steps\":[],\"notes\":\"\",\"meals\":[],\"side\":\"none\",\"ingredients\":[$CH60,$TF,$HA]}"; echo
   curl -s -X POST $B/recipes -H 'Content-Type: application/json' --data-binary '{"title":"Lecsó","servings":4,"steps":[],"notes":"","meals":[],"side":"none","ingredients":[]}'; echo
   put() { curl -s -o /dev/null -w "%{http_code} PUT $1/$2\n" -X PUT "$B/plan/$1/$2" -H 'Content-Type: application/json' --data-binary "$3"; }
   put $D1 ebed    "{\"not_cooking\":false,\"entries\":[{\"dish\":1,\"servings\":6,\"cook\":\"$ANNA\",\"ingredients\":[$CH40,$TF]},{\"dish\":2,\"ingredients\":[]}]}"
   put $D2 vacsora '{"not_cooking":false,"entries":[{"dish":1}]}'
   put $D3 ebed    '{"not_cooking":false,"entries":[{"dish":1}]}'
   put $D4 ebed    "{\"not_cooking\":false,\"entries\":[{\"dish\":1,\"ingredients\":[$CH40,$TF]}]}"
   ```
   `$ANNA` must print a `p_…` id, the posts ids 1 and 2 in this order, and every PUT `200`; otherwise stop and start again from step 1.
5. One headless `playwright-core` script (install in the scratchpad: `mkdir -p <scratchpad>/pw && cd <scratchpad>/pw && npm i playwright-core`; write and run the script there with `node`, the date variables exported from step 4). `chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" })`. On every page, before navigating, `page.route("**/api/kifli/**", …)`: `/api/kifli/status` → `{"connected":true}`; `/api/kifli/products/12345` → the `MIZO` object above; anything else under `/api/kifli/` is aborted and logged (a logged abort fails the check). Count every request to `/api/plan/` with method `PUT` (`page.on("request")`). `U = "http://127.0.0.1:5202/?tol=" + D1 + "&ig=" + D4`. `md(iso)` = `new Intl.DateTimeFormat("hu-HU", {month:"short", day:"numeric", timeZone:"UTC"}).format(new Date(iso + "T00:00:00Z"))`. `card(iso)` = the `[data-testid=plan-days] > section` whose `aria-label` ends with `, ${md(iso)}`; `row(iso, meal)` = that card's `role=group` named `meal`; `chip(iso, meal, title)` = in that row the `[data-kind=dish]` button containing `title`; `marker(c)` = `c.locator("[data-override]")`. `dlg` = `role=dialog`; `ed` = the dialog's `role=region` named `Hozzávalók ennél az alkalomnál`. After each sub-step check `document.documentElement.scrollWidth <= innerWidth`, that every dish chip's bounding box lies inside its row's bounding box (left/right ± 1px), that an open dialog fits the viewport width, and take a screenshot into the scratchpad.

   **390px** (`{width: 390, height: 844}`), fresh page, open `U`:
   - a. `chip(D1, "Ebéd", "Paprikás csirke")`: `marker` text `módosított hozzávalók`; its `small` reads `6 adag · Anna`; the marker's bounding box is inside the chip and its height ≤ 20 (one line). `chip(D1, "Ebéd", "Lecsó")` has the marker; `chip(D2, "Vacsora", "Paprikás csirke")`, `chip(D3, …)` have none; `chip(D4, "Ebéd", "Paprikás csirke")` has it.
   - b. Open `chip(D1, "Ebéd", "Paprikás csirke")`: the dialog shows `Módosított hozzávalók ennél az alkalomnál.` and the button `Eredeti hozzávalók visszaállítása` (bounding box height ≥ 40). Click `Hozzávalók ennél az alkalomnál`: neither the note nor the reset button is in the dialog; click `Mentés ennél az alkalomnál` (unchanged): the editor closes, the note is back, the plan-PUT count is still 0. Close. Open `chip(D1, "Ebéd", "Lecsó")`: `Módosított hozzávalók ennél az alkalomnál: nincs hozzávaló.`. Close.
   - c. Open `chip(D3, "Ebéd", "Paprikás csirke")`: no note, no reset button. Open the editor, click `Mentés ennél az alkalomnál` (unchanged): the editor closes, plan-PUT count still 0, no marker on the chip. Open the editor again, click `Eltávolítás: Vöröshagyma`, save: the editor closes, the note `Módosított hozzávalók ennél az alkalomnál.` appears; plan-PUT count 1. Close; `chip(D3, …)` has the marker.
   - d. Open `chip(D4, "Ebéd", "Paprikás csirke")`, click `Eredeti hozzávalók visszaállítása`: `Biztosan visszaállítod? A módosított lista elvész.` with `Igen, visszaállítom` and `Mégse` (both height ≥ 40); click `Mégse`: the reset button is back, count still 1. Click the reset button, then `Igen, visszaállítom`: the note and reset button disappear, the dialog stays open; count 2. Close: `chip(D4, …)` has no marker.
   - e. `page.reload()`: markers on D1 Paprikás csirke, D1 Lecsó, D3; none on D2, D4.

   **1280px** (`{width: 1280, height: 800}`), fresh page, open `U`:
   - f. The chip checks of step a still hold (markers on D1 ×2 and D3, none on D2 and D4; every chip inside its row).
   - g. Open `chip(D2, "Vacsora", "Paprikás csirke")`, click `Étel szerkesztése`: the dish editor opens. Set `Mennyiség: Csirkemell` to `80`, click `Mentés`: back on the plan (URL `U`); plan-PUT count unchanged (2). Markers still on D1 Paprikás csirke and D3; none on D2.
   - h. Open `chip(D1, "Ebéd", "Paprikás csirke")` → `Hozzávalók ennél az alkalomnál`: rows `Csirkemell, Tejföl`, `Mennyiség: Csirkemell` = `40`. `Mégse`, close. Open `chip(D2, "Vacsora", "Paprikás csirke")` → editor: rows `Csirkemell, Tejföl, Vöröshagyma`, amount `80`. `Mégse`, close.
6. Final state, terminal C (compare with `python3 -c`, reading the curls):
   - `curl -s $B/recipes/1`: Csirkemell **80** dkg home, Tejföl 2 dl kifli product 12345, Vöröshagyma 1 pcs home. `curl -s $B/recipes/2`: `"ingredients":[]`.
   - `curl -s "$B/plan?start=$D1&end=$D4"`:
     - `$D1` `ebed`: dish 1 with `servings` 6, `cook` `$ANNA`, `ingredients` = `[Csirkemell 40 dkg home, Tejföl 2 dl kifli 12345]` (unchanged by the dish edit); dish 2 with `ingredients` `[]`.
     - `$D2` `vacsora`: dish 1, `ingredients` `null`.
     - `$D3` `ebed`: dish 1, `ingredients` = `[Csirkemell 60 dkg home, Tejföl 2 dl kifli 12345]` (frozen at 60, not 80).
     - `$D4` `ebed`: dish 1, `ingredients` `null`.
7. Stop Vite and the backend; `rm -r backend/data/scratch`.

## For the milestone-wide manual check (milestone 2 is complete after this feature)

Cover in one pass, on a phone width and desktop, against a scratch DB:

- The plan's "Done when": a dish created from the plan, ingredient added, linked on Kifli (Kifli faked by `page.route`), saved product shown on reopening; with Kifli "not connected", home ingredients still save and the connect prompt shows.
- An override on one placement leaves the dish and its other placements unchanged; the marker shows on that chip only; a later dish edit does not change it; reset brings back the dish's **current** list.
- A chip with servings + non-main cook + marker at 390px in a long-titled dish (e.g. `Rakott krumpli kolbásszal és tojással`) does not overflow.
- Deleting a dish that has overridden placements (feature 3/8 rules) behaves as specced.
- Dish list search and the missing-ingredients hint (feature 7) count a dish's own list, not overrides.
- Unchanged override saves (from the dish) never create an override; feature 10's manual-check step e (Lecsó empty → empty) now sends nothing, so do not expect `[]` from that flow any more.

## Open questions

- None blocking. Possible later refinement (backlog): show *what* differs, or offer to drop an override that equals the dish's current list.
