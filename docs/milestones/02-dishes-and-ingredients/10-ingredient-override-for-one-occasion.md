# Ingredient override for one occasion

Status: done

Milestone 2, feature 10. Feature list: `docs/milestones/02-dishes-and-ingredients/README.md`. Plan: `docs/plan.md` (Data model: Placement `ingredients`; milestone 2 scope). Backend contract (done): `02-ingredient-override-in-the-plan-api.md`. Reuses the ingredient rows of feature 5 (`05-responsive-dish-editor-layout.md`) and the product linking of feature 6 (`06-linking-kifli-products-in-the-editor.md`, "What feature 10 can rely on"). Builds on the dish panel of milestone 1 feature 13 and milestone 2 feature 9.

## Goal

From a placement's dish panel, edit the ingredient list for that one occasion: leave an ingredient out, change an amount, swap a Kifli product, add one. Saving writes the list as the placement's `ingredients` override in the slot PUT. The saved dish and every other placement are untouched. The page keeps the override in its slot state so feature 11 can show and reset it.

## Non-goals

- Any marker on the chip or in the panel saying the placement differs, and any "reset to the dish's list" (feature 11). The panel button reads the same with or without an override.
- Comparing an override with the dish, or clearing it when it equals the dish (the API stores it as given; see Behavior).
- Using the override in shopping (milestone 3), scaling amounts by servings.
- An unsaved-changes guard: closing the sheet (×, Escape, backdrop) discards the edits, as the dish editor does today.
- Backend changes. Any change to `IngredientRow`, `ProductCard`, `ProductPicker`, `useKifliStatus`, `lib/ingredientDraft.ts`.

## Behavior

### Panel

- `DishPanel`, for a placement whose dish is known and whose entry exists (the same condition as the servings stepper), shows a button **`Hozzávalók ennél az alkalomnál`** below the servings stepper and cook choice, above `Eltávolítás innen`. Touch size: class `min-h-10`. Disabled while the slot is saving (`busy`), like the other panel controls.
- Not shown for leftovers entries (`LeftoverPanel` is unchanged) or for an unknown dish.
- Opening the panel fetches nothing new.

### Edit mode

Clicking the button switches the **same sheet** into edit mode (no second sheet, no navigation):

- The dialog widens from `sm:max-w-md` to `sm:max-w-2xl` (so `IngredientRow`'s one-line `sm:` layout fits on desktop; at 390px it is the same full-width bottom sheet, rows on two lines as in the dish editor). Back to `sm:max-w-md` when edit mode ends.
- The panel keeps its `h2` dish title. Hidden while editing: `Étel szerkesztése`, the servings stepper, the cook choice, `Eltávolítás innen` and the `Hozzávalók ennél az alkalomnál` button. (Decision: hiding them is the simplest way to never lose unsaved override edits to a servings/cook save, and keeps the 390px sheet short. A servings/cook save never touches the drafts anyway, since the draft list lives in the editor.)
- The editor is a `<section>` labelled by its `h3` heading `Hozzávalók ennél az alkalomnál` (role `region` with that name), with the hint `Csak erre az alkalomra változik, az étel hozzávalói maradnak.`

**Starting list:**

- The entry has an override (`entry.ingredients` is an array, `[]` included): the drafts are `entry.ingredients.map(toDraft)`, at once, with no fetch.
- No override (`ingredients` `null` or absent): show `Betöltés…`, call `api.getRecipe(dish)`, drafts = `recipe.ingredients.map(toDraft)`. One fetch per editor opening.
- A list (from either source) with no ingredients starts with **no rows** (no blank row, unlike a new dish) and shows `Nincs hozzávaló.` while the list is empty, also after removing every row.
- Load failure (any error): `A hozzávalókat nem sikerült betölteni.`, no rows, no add or save button, only `Mégse`.
- A response that arrives after the editor was closed is ignored.

**Editing**, exactly as in the dish editor:

- One `IngredientRow` per draft in a `<ul>`, keyed by `draft.key`; `onChange` replaces that draft, `onRemove` drops it ("leave out"). Name, amount, unit, source `Otthon`/`Kifli`, and the product card/search with the Kifli connect prompt all come from `IngredientRow`/`ProductPicker` unchanged. Switching a row to `Otthon` keeps its product in the draft but `fromDraft` sends `kifli_product: null`, as in the editor.
- `Hozzávaló hozzáadása` appends `emptyDraft()`.

**Buttons** (bottom of the editor, in a footer that sticks to the bottom of the sheet's scroll area: `sticky bottom-0 bg-white`): primary `Mentés ennél az alkalomnál`, secondary `Mégse`. Both `min-h-10`. The editor's error (`role="alert"`) sits just above them.

- **Mégse**: leaves edit mode, drops the drafts, no request. The next opening starts again from the entry (override or dish).
- **Mentés ennél az alkalomnál** (explicit save; no autosave, so one occasion is one PUT and half-typed amounts are never sent):
  1. If the slot is saving, do nothing.
  2. `ingredientsError(drafts)`; if it returns a message, show it in the editor's alert and send nothing.
  3. Otherwise PUT the slot with this placement's `ingredients` = `drafts.map(fromDraft)` (in row order), every other entry copied unchanged (their `servings`, `cook`, `ingredients` included), `not_cooking: false`. The slot body is built from the **latest** cached slot at save time.
  4. An empty list is sent as `ingredients: []` and must come back and be kept as `[]`.
  5. A list equal to the dish's is sent and stored as given (no comparison, no `null`): the backend's frozen-copy rule. Saving without changing anything therefore also stores an override. (Feature 11 decides how that is shown.)
  6. Success: the page stores the response slot (as every slot save does), the editor closes back to the normal panel in the same sheet (sheet stays open, width back to `sm:max-w-md`), no error shown.
  7. Failure: the editor stays open with the drafts as they were, and its alert shows `errorMessage(err)` (`api/client.ts`): 422 → `Néhány mező hibás. Ellenőrizd a neveket, a mennyiségeket és a mértékegységeket.`; other status → `A kérés nem sikerült (<status>).`; network → `A szerver nem érhető el.` The page-level save alert (`A változást nem sikerült menteni.`) is **not** shown for this save, so there is exactly one alert. (The plan PUT has no 409; nothing special for it.) The cached slot is unchanged.
- **While saving** (the slot's `saving` mark, which also covers any other in-flight save of the same slot): every control in the editor is disabled: rows (inputs, selects, source buttons, remove, product card buttons and search), `Hozzávaló hozzáadása`, `Mentés ennél az alkalomnál`, `Mégse`. Implement with `<fieldset disabled={busy}>` around the rows and buttons (native, so `IngredientRow` needs no prop). The sheet's `×` stays usable.
- **Closing mid-save**: the PUT still finishes and updates the page (chip enabled again, slot state holds the override); a later answer never reopens a sheet or changes another sheet. The unmounted editor does nothing with the answer (no state updates, no error).

### Every other slot save keeps the override

Servings, cook, removing a placement, adding a dish (picker, new dish), adding/removing a leftovers entry, and the team-save cook cleanup all rebuild entries by spreading the cached entry (`{ ...e }`) in `lib/picker.ts`; that must stay so: an existing `ingredients` (including `[]`) is sent back unchanged in their PUT bodies. New entries created by `withPlacement` / `withLeftover` carry **no** `ingredients` key (absent = no override; the backend defaults it to `null`), so existing PUT-body expectations stay exact.

## Design

### `frontend/src/api/types.ts`

```ts
export interface PlanEntry {
  leftover: boolean;
  dish: number | null;
  servings: number | null;
  cook: string | null;
  // Placement override for this occasion (M2 feature 10). null or absent = no override; [] is an override.
  ingredients?: Ingredient[] | null;
}
```

Optional so the helpers that create entries need not set it (see above) and existing fixtures stay valid. `GET /api/plan` and the PUT response always send it (`null` or a list); `PlanSlotIn` reuses `PlanEntry`, so the PUT body carries it. No change to `client.ts`.

### `frontend/src/lib/picker.ts`

```ts
// Feature 10 (M2): docs/milestones/02-dishes-and-ingredients/10-ingredient-override-for-one-occasion.md
export function withIngredients(slot: PlanSlot | undefined, dish: number, ingredients: Ingredient[]): PlanSlotIn
```

Same shape as `withServings`: maps the entries, `{ ...e, ingredients }` on the placement (`!e.leftover && e.dish === dish`), `{ ...e }` otherwise; `not_cooking: false`. Adds nothing if there is no such placement. No change to the other helpers.

### `frontend/src/components/plan/Sheet.tsx`

Add `wide?: boolean`: the dialog uses `sm:max-w-2xl` when true, `sm:max-w-md` otherwise (exactly one of the two classes is present). Everything else unchanged.

### `frontend/src/components/plan/OverrideEditor.tsx` (new)

```ts
export function OverrideEditor(props: {
  dishId: number;
  override: Ingredient[] | null;      // entry.ingredients ?? null
  busy: boolean;                      // the slot's saving mark
  onSave: (ingredients: Ingredient[]) => Promise<void>; // resolves on success, rejects with the API error
  onDone: () => void;                 // leave edit mode (after a successful save, or Mégse)
}): JSX.Element
```

Owns the drafts (`IngredientDraft[] | null` while loading), the load-failed flag and its error text. Uses an `alive` ref (as `DishEditPage` does) so a load or save answer after unmount is ignored. All Behavior → Edit mode rules live here.

### `frontend/src/components/plan/DishPanel.tsx`

New props: `editing: boolean`, `onEdit: () => void`, `onEditDone: () => void`, `onSaveIngredients: (list: Ingredient[]) => Promise<void>`. When `editing && dish && entry`: render the `h2` and `<OverrideEditor dishId={dish.id} override={entry.ingredients ?? null} busy={busy} onSave={onSaveIngredients} onDone={onEditDone} />` only. Otherwise the current panel plus the `Hozzávalók ennél az alkalomnál` button (`disabled={busy}`, `onClick={onEdit}`).

### `frontend/src/pages/PlanPage.tsx`

- `SlotSheet`'s panel variant gains `editing?: boolean`. The `Sheet` for slot sheets gets `wide={sheet.kind === "panel" && !!sheet.editing}`. `DishPanel` gets `editing={!!sheet.editing}`, `onEdit={() => setSheet({ ...sheet, editing: true })}`, and `onEditDone` that clears `editing` only if the current sheet is still that panel (functional `setSheet`, matching `date`, `meal.id`, `dish`; otherwise leave the sheet as it is).
- New `saveIngredients(sh, dish, list)`: `mark(key, true)`; `api.putSlot(date, meal, withIngredients(slotsRef.current.get(key), dish, list))`; on success store the response slot exactly as `put` does (factor that store step into a small shared function rather than duplicating it) and `setSaveError(null)`; on failure **rethrow** (do not set `saveError`); `finally mark(key, false)`. Why not reuse `put`: `put` swallows the error into the page-level alert, but the editor must show it and stay open.
- Nothing else changes: `withServings`, `withCook`, `withPlacement`, `withoutPlacement`, `withLeftover`, `withoutLeftover`, `withoutUnknownCooks` already spread entries, and `put` stores the PUT response (which carries `ingredients`), so `slots` holds every placement's override for feature 11.

### `docs/hungarian-ui.md`

In the **Plan dish panel** bullet, add: button `Hozzávalók ennél az alkalomnál` opens, in the same (wider) sheet, the override editor (milestone 2 feature 10): heading `Hozzávalók ennél az alkalomnál`, hint `Csak erre az alkalomra változik, az étel hozzávalói maradnak.`, `Betöltés…`, `Nincs hozzávaló.`, `A hozzávalókat nem sikerült betölteni.`, the ingredient rows and product search as in `DishEditPage`, `Hozzávaló hozzáadása`, buttons `Mentés ennél az alkalomnál` / `Mégse`; validation messages as in `DishEditPage`; save errors via `errorMessage`.

## Test plan

New, already in place (vitest, mocked `fetch`, async releases wrapped in `act`):

- `frontend/src/lib/picker.override.test.ts` (7 tests): `withIngredients` (sets only the matching placement, copies the rest without mutating, `[]` kept, replaces an existing override, nothing added without a placement or slot); regression guards that `withServings`, `withCook`, `withPlacement`, `withoutPlacement`, `withLeftover`, `withoutLeftover`, `withoutUnknownCooks` keep an override and that new entries have no `ingredients` key.
- `frontend/src/pages/PlanPage.override.test.tsx` (18 tests), on an in-memory plan backend plus `GET /api/recipes/:id` and `/api/kifli/*` stubs:
  - panel button, same widened sheet, starts from the dish (one recipe GET, none before), other controls hidden;
  - round trip: amount changed + one left out → exact PUT body (other entries incl. servings and a leftovers entry unchanged), back to the panel; reopening starts from the override without a fetch; the second placement of the same dish shows the dish's list; after a reload (mocked GET) the same; no dish write;
  - every ingredient removed → `ingredients: []`, reloaded as `[]` (no fetch, `Nincs hozzávaló.`);
  - dish without ingredients starts empty; added home ingredient saved with `amount`/`unit` null;
  - unchanged list saved as given;
  - product swap through `Másik termék` → search → pick; PUT carries the new snapshot;
  - Kifli not connected → connect prompt in the editor; Kifli row without product → validation error, no PUT;
  - validation: amount 0, Kifli without amount, blank name → the `ingredientsError` messages, no PUT, one alert;
  - `Mégse` discards; load error shows the message and only `Mégse`;
  - mid-save: controls disabled, a second click sends nothing, release closes the editor;
  - closing the sheet mid-save: the page still stores the override, no sheet reopens;
  - PUT 500 and 422: message in the editor, edits kept, one alert, cached slot unchanged;
  - the button is disabled while another save of the slot is in flight; not offered for leftovers;
  - servings/cook on the overridden placement and on another, removing another placement, and adding a dish through the picker all send the override (and an empty `[]` override) back unchanged; the new entry has no `ingredients` key.

Run now: `cd frontend && npx vitest run` → **19 failed, 441 passed (460 tests in 40 files)**. The 19 are the 4 `withIngredients` tests (not a function) and 15 page tests (no `Hozzávalók ennél az alkalomnál` button). The 6 that pass are regression guards (3 helper guards, leftovers, 2 preservation tests). A throwaway implementation following this spec made all 460 pass and `tsc -b` clean; it was removed.

No existing test is changed.

## Acceptance criteria

- [ ] `cd frontend && npx vitest run` passes: **460 tests in 40 files** (was 435 in 38). No test file edited.
- [ ] `cd frontend && npm run build` passes (includes `tsc -b`).
- [ ] `cd backend && uv run pytest` still passes: 265 tests (no backend change).
- [ ] `git diff --stat` touches only `frontend/src/api/types.ts`, `frontend/src/lib/picker.ts`, `frontend/src/components/plan/Sheet.tsx`, `frontend/src/components/plan/DishPanel.tsx`, `frontend/src/pages/PlanPage.tsx`, `docs/hungarian-ui.md`, and this spec's and the README's `Status:` lines; new file `frontend/src/components/plan/OverrideEditor.tsx` (plus the two test files already added).
- [ ] Manual check below passes at 390px and 1280px.

### Manual check

Run from the repo root. Never touch, move or delete `backend/data/app.db` or `backend/data/kifli_auth.json`. Ports: backend `8793`, Vite `5201`; `lsof -nP -iTCP:8793 -sTCP:LISTEN` and `lsof -nP -iTCP:5201 -sTCP:LISTEN` must print nothing (8000 is held by an unrelated process; if one is busy pick another free port and use it throughout). Dates come from the real today via macOS `date`; don't run this across midnight. If the sandbox stops Chrome reaching `127.0.0.1`, run the script with the sandbox disabled.

1. Fresh scratch DB (the backend creates the tables and the default meals `reggeli`, `tizorai`, `ebed`, `uzsonna`, `vacsora`):
   ```sh
   mkdir -p backend/data/scratch && rm -f backend/data/scratch/override.db
   ```
2. Terminal A: `cd backend && KIFLI_APP_DB=data/scratch/override.db uv run uvicorn app.main:app --host 127.0.0.1 --port 8793`
3. Terminal B: `cd frontend && KIFLI_API_PROXY=http://127.0.0.1:8793 npx vite --host 127.0.0.1 --port 5201 --strictPort`
4. Terminal C, from the repo root — dates and seed:
   ```sh
   export D1=$(date -v+1d +%F) D2=$(date -v+2d +%F) D3=$(date -v+3d +%F) D4=$(date -v+4d +%F)
   B=http://127.0.0.1:8793/api
   MIZO='{"product_id":12345,"name":"Mizo tejföl 20%","price":389,"image_url":null,"description":null,"textual_amount":null,"pack":{"amount":330,"unit":"g"},"in_stock":true}'
   curl -s -X POST $B/recipes -H 'Content-Type: application/json' --data-binary "{\"title\":\"Paprikás csirke\",\"servings\":4,\"steps\":[],\"notes\":\"\",\"meals\":[],\"side\":\"none\",\"ingredients\":[{\"name\":\"Csirkemell\",\"amount\":60,\"unit\":\"dkg\",\"source\":\"home\",\"kifli_product\":null},{\"name\":\"Tejföl\",\"amount\":2,\"unit\":\"dl\",\"source\":\"kifli\",\"kifli_product\":$MIZO},{\"name\":\"Vöröshagyma\",\"amount\":1,\"unit\":\"pcs\",\"source\":\"home\",\"kifli_product\":null}]}"; echo
   curl -s -X POST $B/recipes -H 'Content-Type: application/json' --data-binary '{"title":"Lecsó","servings":4,"steps":[],"notes":"","meals":[],"side":"none","ingredients":[]}'; echo
   put() { curl -s -o /dev/null -w "%{http_code} PUT $1/$2\n" -X PUT "$B/plan/$1/$2" -H 'Content-Type: application/json' --data-binary "$3"; }
   put $D1 ebed    '{"not_cooking":false,"entries":[{"dish":1,"servings":6},{"dish":2}]}'
   put $D2 vacsora '{"not_cooking":false,"entries":[{"dish":1}]}'
   put $D3 ebed    '{"not_cooking":false,"entries":[{"dish":1}]}'
   put $D4 ebed    '{"not_cooking":false,"entries":[{"dish":2}]}'
   curl -s $B/recipes/1 > backend/data/scratch/dish1-before.json
   ```
   The posts must print ids 1 and 2 in this order and every PUT `200`; otherwise stop and start again from step 1.
5. One headless `playwright-core` script (install in the scratchpad: `mkdir -p <scratchpad>/pw && cd <scratchpad>/pw && npm i playwright-core`; write and run the script there with `node`, the date variables exported from step 4). `chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" })`. On every page, before navigating, `page.route("**/api/kifli/**", …)`: `/api/kifli/status` → `{"connected":true}`; `/api/kifli/search?q=tejf%C3%B6l` → `[{"product_id":75111,"name":"Tolle tejföl 20%","price":459,"image_url":null,"description":null,"textual_amount":"330 g","pack":{"amount":330,"unit":"g"},"in_stock":true}]`; `/api/kifli/products/75111` → the same object; anything else under `/api/kifli/` is aborted and logged (a logged abort fails the check). `U = "http://127.0.0.1:5201/?tol=" + D1 + "&ig=" + D4`. `md(iso)` = `new Intl.DateTimeFormat("hu-HU", {month:"short", day:"numeric", timeZone:"UTC"}).format(new Date(iso + "T00:00:00Z"))`. `card(iso)` = the `[data-testid=plan-days] > section` whose `aria-label` ends with `, ${md(iso)}`; `chip(iso, meal, title)` = in that card's `role=group` named `meal`, the `[data-kind=dish]` button containing `title`. `dlg` = `role=dialog`; `ed` = the dialog's `role=region` named `Hozzávalók ennél az alkalomnál`; `names()` = the values of `ed`'s textboxes whose name starts `Hozzávaló neve`. After each sub-step check `document.documentElement.scrollWidth <= innerWidth`, that the dialog's bounding box fits the viewport width, and take a screenshot into the scratchpad.

   **390px** (`{width: 390, height: 844}`), fresh page, open `U`:
   - a. Click `chip(D1, "Ebéd", "Paprikás csirke")`. The dialog shows the button `Hozzávalók ennél az alkalomnál` (bounding box height ≥ 40). Click it: `ed` appears; `names()` = `Csirkemell, Tejföl, Vöröshagyma`; no `Adag` group, no `Eltávolítás innen`. The dialog's width is 390 (bottom sheet). The `Mentés ennél az alkalomnál` button is visible inside the viewport without scrolling the page (sticky footer; scroll the dialog to the top first and check its bounding box bottom ≤ 844).
   - b. Set `Mennyiség: Csirkemell` to `40`, click `Eltávolítás: Vöröshagyma`, click `Mentés ennél az alkalomnál`: `ed` disappears, the panel is back (`Adag` group shows `6`). Close with `Bezárás`.
   - c. `page.reload()`. Open `chip(D1, "Ebéd", "Paprikás csirke")` → `Hozzávalók ennél az alkalomnál`: `names()` = `Csirkemell, Tejföl`, `Mennyiség: Csirkemell` = `40`. Click `Mégse`; close.
   - d. Open `chip(D2, "Vacsora", "Paprikás csirke")` → editor: `names()` = `Csirkemell, Tejföl, Vöröshagyma`, amount `60`. Click `Mégse`; close.
   - e. Open `chip(D1, "Ebéd", "Lecsó")` → editor: `Nincs hozzávaló.`, no rows. Click `Hozzávaló hozzáadása`, click `Mentés ennél az alkalomnál` with the name empty: the alert reads `Minden hozzávalónak kell név.` and `ed` stays. Click `Eltávolítás: 1. hozzávaló`, then `Mentés ennél az alkalomnál`: `ed` disappears (empty override saved). Close.

   **1280px** (`{width: 1280, height: 800}`), fresh page, open `U`:
   - f. Open `chip(D3, "Ebéd", "Paprikás csirke")`: the dialog is narrow (width ≤ 448). Click `Hozzávalók ennél az alkalomnál`: the dialog is wider (448 < width ≤ 672), and within `ed` the `Hozzávaló neve (1.)` box and `Eltávolítás: Csirkemell` have the same bounding-box top (± 4px; one-line rows).
   - g. In the `Kifli termék: Tejföl` group click `Másik termék`, type `tejföl` in `Kifli keresés: Tejföl`, click that row's `Keresés`, click the `Tolle tejföl 20%` result: the `Kifli termék: Tejföl` group shows `Tolle tejföl 20%`. Click `Hozzávaló hozzáadása`, type `Só` into `Hozzávaló neve (4.)`. Click `Mentés ennél az alkalomnál`: `ed` disappears. Close.
   - h. Open `chip(D1, "Ebéd", "Paprikás csirke")`, click `Több` in the `Adag` group (6 → 7); wait until it shows `7`; close. (Checks that a servings save keeps the override.)
6. Final state, terminal C (compare with Python, `python3 -c`, reading the two curls):
   - `curl -s $B/recipes/1` is equal (as parsed JSON, `updated_at` included) to `backend/data/scratch/dish1-before.json`: Csirkemell 60 dkg, Tejföl 2 dl Mizo 12345, Vöröshagyma 1 pcs — the dish is untouched. `curl -s $B/recipes/2` has `"ingredients":[]`.
   - `curl -s "$B/plan?start=$D1&end=$D4"`:
     - `$D1` `ebed`: dish 1 with `servings` 7 and `ingredients` = `[Csirkemell 40 dkg home, Tejföl 2 dl kifli product 12345]`; dish 2 with `ingredients` `[]` (an empty list, not `null`).
     - `$D2` `vacsora`: dish 1, `ingredients` `null`.
     - `$D3` `ebed`: dish 1, `ingredients` = Csirkemell 60 dkg home, Tejföl 2 dl kifli product **75111**, Vöröshagyma 1 pcs home, Só (amount and unit `null`, home).
     - `$D4` `ebed`: dish 2, `ingredients` `null`.
7. Stop Vite and the backend; `rm -r backend/data/scratch`.

## Open questions

- Saving an unchanged list stores an override equal to the dish (backend rule: stored as given). Feature 11's marker would then show "módosított" for it. Whether feature 11 should compare against the dish, or this editor should skip the PUT when nothing changed, is left to feature 11's spec.
