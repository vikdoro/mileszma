# Ingredients without Kifli

Status: done

Milestone 4, feature 4 (the milestone's last feature). Feature list and milestone decisions: `docs/milestones/04-kifli-switch/README.md` (decisions 3 and 4 apply here). Plan: `docs/plan.md` (Milestone 4). Builds on feature 2 (`02-navigation-and-dish-list-without-kifli.md`, done): components read the switch with `useKifliEnabled()` from `frontend/src/lib/kifliSwitch.tsx`, which is `true` (on) without a provider. Ingredient rows as they are today: `docs/milestones/02-dishes-and-ingredients/05-…`, `06-linking-kifli-products-in-the-editor.md`; override editor: `10-ingredient-override-for-one-occasion.md`, `11-override-indicator-and-reset.md`. Wording: `docs/hungarian-ui.md`.

## Goal

With Kifli off, an ingredient row, in the dish editor (`/etelek/uj`, `/etelek/:id`) and in the plan's one-occasion override editor, is a name, an amount, a unit and the remove button. No `Otthon` / `Kifli` choice, no product card, no product search, no connect prompt, and no request to `/api/kifli/…`. Linked ingredients (`source: "kifli"` with a product) keep their source and product, hidden, through every edit and save, so they show again when Kifli is turned on. No validation message shown with Kifli off mentions Kifli. With it on, both editors are as they are today.

## Non-goals

- Any backend change. The backend's ingredient validation (`backend/app/models.py`, `Ingredient._consistent`) is unchanged: a `kifli` ingredient still needs a product and an amount, with Kifli on or off.
- Unlinking or converting linked ingredients while off. They stay `kifli` in the data (milestone "Nothing is lost while it is off").
- `IngredientDraft`, `toDraft`, `fromDraft`, `emptyDraft`, `sameIngredients`: no change. They already keep the source and product (pinned by a test).
- The back link `Vissza a bevásárláshoz` (see "Route audit" below): reported, not changed.
- The menu, dish list, shopping route and plan page (features 2 and 3, done).

## Behavior

"Off" means the component reads `useKifliEnabled() === false`.

### Ingredient row (`IngredientRow`), off

- Renders: name input, amount input, unit select, `Eltávolítás` button, with the same labels as today (`Hozzávaló neve (<n>.)`, `Mennyiség: <label>`, `Mértékegység: <label>`, `Eltávolítás: <label>`). The remove button is the row's only button.
- Doesn't render: the `Forrás: <label>` group with `Otthon` / `Kifli`, the `ProductCard` (`Kifli termék: <label>`, `Megnézem a Kiflin` link), the `ProductPicker` (search box, `Keresés`, connect prompt). The same for every row, whatever its `source` and whether it has a product (a `kifli` draft without a product can't come from the backend, but the row must not open the search for it either).
- Mounts nothing that calls `useKifliStatus`, so no `/api/kifli/status` (or other Kifli) request is made.
- Editing the name, amount or unit calls `onChange` with the draft spread, so `source` and `kifli_product` are unchanged (decision 3). This is already how the row works.
- Layout: the phone's second line holds amount and unit only; the grid is otherwise unchanged.

### Ingredient row, on

Unchanged (source choice, product card, search, connect prompt as today).

### Validation (`lib/ingredientDraft.ts`)

`ingredientError(d, kifli = true)` and `ingredientsError(list, kifli = true)`. Rules in order, unchanged except the last two:

1. no name → `Minden hozzávalónak kell név.`
2. amount ≤ 0 → `<name>: a mennyiség legyen 0-nál nagyobb.`
3. amount without unit → `<name>: válassz mértékegységet.`
4. `source === "kifli"` and no amount:
   - on: `<name>: a Kifliről rendelt hozzávalóhoz mennyiség kell.` (as today)
   - off: `<name>: adj meg mennyiséget.` (decision 4)
5. `source === "kifli"` and no product:
   - on: `<name>: válassz Kifli terméket.` (as today)
   - off: the rule is skipped. Such a draft can't be built with Kifli off (the backend never stores one, and the row offers no way to remove a product). If it ever reached the backend, the 422 shows the neutral `errorMessage` text.

So with `kifli === false` no returned message contains "Kifli". `ingredientsError` passes the flag to each row. Calls without the flag behave as today.

### Dish editor (`DishEditPage`), off

- Opening a dish shows its rows as plain rows, and makes no Kifli request.
- `Hozzávaló hozzáadása` adds `emptyDraft()`, i.e. `source: "home"`, so a new ingredient is saved as `home` (also for a new dish).
- Saving sends every ingredient through `fromDraft`: a linked ingredient goes back with `source: "kifli"` and its product unchanged, also after its name, amount or unit was edited.
- Clearing a linked ingredient's amount and pressing `Mentés` shows `<name>: adj meg mennyiséget.` in the bar's alert and sends nothing. Entering an amount again saves it, still linked.

### Override editor (`OverrideEditor`), off

- Starts from the override, or from the dish's list, as plain rows; no Kifli request.
- **"Differs from the dish" logic is unchanged:** `sameIngredients(drafts.map(fromDraft), start)` still compares source and, for `kifli`, the product. Since nothing in the editor can change either with Kifli off, the hidden link never makes a list count as changed: saving an unchanged list (including after adding a row and removing it again) sends nothing and closes the editor, as today.
- A changed amount on a linked ingredient saves the override with that ingredient's source and product.
- An existing override that holds a linked ingredient keeps it through a save; a row added there is saved as `home`.
- Clearing a linked ingredient's amount shows `<name>: adj meg mennyiséget.` in the editor's alert and sends nothing.
- Save errors from the API still go through `errorMessage` (see audit: none of the reachable ones mention Kifli).

### Route audit with Kifli off (done for this spec)

Every route and the strings it can show with Kifli off:

- `/` (plan): header, chips, dish panel — feature 3. Override editor rows and messages — this feature. Picker, leftovers, meals and team sheets: no Kifli wording (feature 3's test pins picker/leftovers; meals/team have none in source).
- `/etelek` (dish list), nav — feature 2.
- `/etelek/uj`, `/etelek/:id` (dish editor) — this feature.
- `/bevasarlas` — redirects to the plan (feature 2); `ShoppingPage`, `CartBar`, `CartDone`, `ShoppingPlanView`, `DishesWithoutIngredients`, `KifliConnection` are only mounted from it (or, for `KifliConnectPrompt`, from `ProductPicker`, which this feature stops mounting).
- `errorMessage` (`api/client.ts`): `kifli_not_connected` only comes from the Kifli routes (409 from the gateway error handler), which aren't registered with Kifli off (they answer 404 → `Nem található.`); `nothing_to_order` only from the cart routes, also not registered. 422 and other statuses are neutral. So no reachable error mentions Kifli. No change.
- `frontend/index.html` has no Kifli wording.
- **Reported, not covered:** the dish editor's back link reads `Vissza a bevásárláshoz` (to `/bevasarlas`) when `location.state.from` is a shopping path (`lib/planLink.ts` `backTarget`). Only the shopping page sets that state, so with Kifli off it's reachable only through a browser history entry made while Kifli was on; clicking it then lands on the plan through the redirect. Shopping wording, not Kifli wording; left as is.

## Design

Every component reads the switch itself with `useKifliEnabled()` (feature 2's rule). No new props.

### `frontend/src/lib/ingredientDraft.ts`

- `export function ingredientError(d: IngredientDraft, kifli = true): string | null` — rule 4 returns the on or off text; rule 5 runs only when `kifli`.
- `export function ingredientsError(list: IngredientDraft[], kifli = true): string | null` — passes `kifli` to each `ingredientError`.
- Add a spec reference comment for this feature. Nothing else changes.

### `frontend/src/components/ingredients/IngredientRow.tsx`

- `import { useKifliEnabled } from "../../lib/kifliSwitch";`, `const kifli = useKifliEnabled();` at the top of the component (before any other hook is fine; it must run on every render).
- Render the `Forrás` group only when `kifli`; the `ProductCard` block only when `kifli && draft.source === "kifli" && draft.kifli_product`; the `ProductPicker` block only when `kifli && draft.source === "kifli" && (!draft.kifli_product || changing)`.
- `pick`, `changing`, focus handling: unchanged.

### `frontend/src/pages/DishEditPage.tsx`

- `const kifli = useKifliEnabled();` in `DishEditPage` (with the other hooks, before the `loading` early return); `validate()` returns `ingredientsError(ingredients, kifli)`.

### `frontend/src/components/plan/OverrideEditor.tsx`

- `const kifli = useKifliEnabled();` with the other hooks; `save()` uses `ingredientsError(drafts, kifli)`. `sameIngredients` and the unchanged-save path stay as they are.

### `docs/hungarian-ui.md` (DishEditPage section)

- Ingredient row labels line: after `Forrás: <label>` add "(only with Kifli on, milestone 4 feature 4)".
- Ingredient row buttons line: after the source buttons `Otthon` / `Kifli` add "(only with Kifli on)".
- Product search paragraph: start it with "Only with Kifli on (milestone 4 feature 4):".
- Validation messages: mark `<name>: a Kifliről rendelt hozzávalóhoz mennyiség kell.` and `<name>: válassz Kifli terméket.` "(Kifli on)", and add after them `<name>: adj meg mennyiséget.` "(Kifli off: a linked ingredient whose amount was cleared, milestone 4 decision 4)".
- The Plan dish panel bullet says the override editor has "the ingredient rows and product search as in `DishEditPage`"; that remains true (it follows the same rule). No change needed there.

## Test plan

New files (existing tests are not edited; they render without a provider, so they stay on and keep passing):

- `frontend/src/lib/ingredientDraft.kifliOff.test.ts` (6 tests): off message for a cleared linked amount (trimmed name); no Kifli wording for any draft with the flag off; other rules and order unchanged off; no flag and `true` give today's messages; `ingredientsError` passes the flag; `fromDraft` keeps source and product after a rename and new amount.
- `frontend/src/components/ingredients/IngredientRow.kifliOff.test.tsx` (6 tests): with a `KifliSwitchContext.Provider`: off — a linked row, a home row and a `kifli` row without a product show only name/amount/unit/remove, no Kifli text, no fetch; edits keep `source` and `kifli_product`. On — source group and product card shown; a `kifli` row without a product shows the search.
- `frontend/src/pages/DishEditPage.kifliOff.test.tsx` (6 tests): off — opening a dish with a linked ingredient shows plain rows and no Kifli request; unchanged save sends the ingredients exactly as loaded; rename + new amount keeps the link and a new row goes out as `home`; clearing the linked amount shows `Tejföl: adj meg mennyiséget.`, sends nothing, then saves once an amount is typed; a new dish's ingredient is `home`. On — source group, product card and today's Kifli amount message.
- `frontend/src/pages/PlanPage.overrideKifliOff.test.tsx` (6 tests): `PlanPage` with an in-memory backend: off — the editor starts from the dish as plain rows, no Kifli request; unchanged save sends nothing; changed linked amount saves source + product; cleared linked amount shows the neutral message and sends nothing; an existing override with a linked ingredient: add+remove a row sends nothing, adding `Bors` saves `[SOUR_CREAM, SALT, Bors home]`. On — source group and product card.

Run now: `cd frontend && npx vitest run` → **13 failed, 686 passed (699 tests in 63 files)**, all 13 in the four new files (Kifli controls still rendered with the switch off, or the old Kifli message). The 11 new tests that pass already pin behaviour that must not change (data preservation, unchanged-save logic, on view). A throwaway implementation following this spec made all 699 pass and `npx tsc -b` clean; it was reverted.

## Acceptance criteria

- [ ] `cd frontend && npx vitest run` passes: 699 tests in 63 files, no test file edited. Known intermittent test, not part of this feature: `PlanPage.newDish.test.tsx` › "saving from the editor places the new dish in the slot it was started from". If only that one fails and it passes on rerun, report it as such and leave it alone.
- [ ] `cd frontend && npm run build` passes (includes `tsc -b`).
- [ ] `cd backend && uv run pytest` still passes (464 tests; no backend change).
- [ ] `git diff --stat` touches only `frontend/src/lib/ingredientDraft.ts`, `frontend/src/components/ingredients/IngredientRow.tsx`, `frontend/src/pages/DishEditPage.tsx`, `frontend/src/components/plan/OverrideEditor.tsx`, `docs/hungarian-ui.md`, and the `Status:` lines of this spec and the README.
- [ ] `grep -n "useKifliEnabled" frontend/src/components/ingredients/IngredientRow.tsx frontend/src/pages/DishEditPage.tsx frontend/src/components/plan/OverrideEditor.tsx` shows an import and one call in each.

### Manual check

Don't use port 8000 or the real database (the user's own backend may be on 8000). `KIFLI_APP_DB` gives a throwaway database, but a backend started with `KIFLI_ENABLED=1` still uses the real `backend/data/kifli_auth.json`, so in step 8 only look: don't search for products, connect, open the shopping page or press anything that fills the cart. Use the fixed folder `/tmp/kifli-m4-f4` (literal path; don't build it from a variable or `$(…)`), and leave it in place afterwards (nothing needs deleting). If `/tmp/kifli-m4-f4/app.db` already exists from an earlier run, use `/tmp/kifli-m4-f4/app2.db` (and so on) everywhere below instead.

1. `lsof -nP -iTCP:8765 -iTCP:5199 -sTCP:LISTEN` prints nothing. `mkdir -p /tmp/kifli-m4-f4`.
2. Off: `cd backend && KIFLI_APP_DB=/tmp/kifli-m4-f4/app.db uv run uvicorn app.main:app --port 8765`; in another shell `cd frontend && KIFLI_API_PROXY=http://localhost:8765 npx vite --port 5199 --strictPort`. `curl -s localhost:8765/api/config` shows `"kifli_enabled":false`.
3. Seed a dish with a linked product (the backend accepts it with Kifli off; nothing contacts Kifli):
   `curl -s -X POST localhost:8765/api/recipes -H 'Content-Type: application/json' -d '{"title":"Paprikás csirke","servings":4,"ingredients":[{"name":"Csirkemell","amount":60,"unit":"dkg","source":"home"},{"name":"Tejföl","amount":2,"unit":"dl","source":"kifli","kifli_product":{"product_id":12345,"name":"Mizo tejföl 20%","price":389,"pack":{"amount":330,"unit":"g"}}}]}'` → note the returned `id` (1 in a fresh DB). Then place it: `curl -s -X PUT localhost:8765/api/plan/2030-03-06/ebed -H 'Content-Type: application/json' -d '{"not_cooking":false,"entries":[{"leftover":false,"dish":1,"servings":null,"cook":null}]}'`.
4. Open `http://localhost:5199/etelek/1` at 375 px and at 1280 px: two rows with name, amount, unit and `Eltávolítás` only; no `Otthon`/`Kifli`, no product card, no search, no Kifli wording on the page; the Network tab has no `/api/kifli/…` request. Change Tejföl's amount to `3`, press `Hozzávaló hozzáadása`, type `Só`, press `Mentés`. `curl -s localhost:8765/api/recipes/1`: Tejföl is `"amount":3.0`, `"source":"kifli"` with product 12345; Só is `"source":"home"`.
5. Open it again, clear Tejföl's amount, press `Mentés`: the bar shows `Tejföl: adj meg mennyiséget.` and nothing is saved (`curl` still shows amount 3). Leave without saving.
6. Open `http://localhost:5199/?tol=2030-03-04&ig=2030-03-10`, click the 2030-03-06 Ebéd `Paprikás csirke` chip, then `Hozzávalók ennél az alkalomnál`: plain rows, no Kifli wording. Press `Mentés ennél az alkalomnál` without changes: the editor closes and the chip has no `módosított hozzávalók`. Open it again, change Tejföl to `1`, save: the chip shows `módosított hozzávalók`, and `curl -s 'localhost:8765/api/plan?start=2030-03-06&end=2030-03-06'` shows the entry's `ingredients` with Tejföl `"source":"kifli"`, product 12345, amount 1.
7. Stop the backend only.
8. On: `cd backend && KIFLI_ENABLED=1 KIFLI_APP_DB=/tmp/kifli-m4-f4/app.db uv run uvicorn app.main:app --port 8765`, reload `http://localhost:5199/etelek/1`: Tejföl shows `Kifli` pressed and the `Mizo tejföl 20%` card; Só shows `Otthon` pressed. Only look; don't press anything.
9. Stop both servers. Leave `/tmp/kifli-m4-f4` in place.
