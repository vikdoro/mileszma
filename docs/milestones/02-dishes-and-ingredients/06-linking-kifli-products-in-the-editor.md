# Linking Kifli products in the editor

Status: done

Milestone 2, feature 6. Feature list: `docs/milestones/02-dishes-and-ingredients/README.md`. Plan: `docs/plan.md` milestone 2 ("Kifli product search inside the editor: search by keyword, pick a product, and store its snapshot (name, price, image, pack size, stock) on the ingredient … Changing or removing the linked product"; "With Kifli not connected, the editor still saves home ingredients and tells the user how to connect"). Builds on feature 4 (`04-kifli-connection-state.md`: `KifliConnectPrompt`, `KifliConnection`, `isKifliNotConnected`) and feature 5 (`05-responsive-dish-editor-layout.md`: `IngredientRow`, `ProductCard`, `ProductPicker`, `lib/ingredientDraft.ts`, 40px / 16px conventions). Backend endpoints: `docs/recipe-cart-app.md` ("Kifli"). Wording: `docs/hungarian-ui.md`.

## Goal

The product part of an ingredient row works today but was built for desktop and has two gaps: `Másik termék` throws the linked product away immediately (no way to back out of a change, and the ingredient is invalid in between), and "not connected" is only learned after a failed search. Rework it for a phone:

- a product card that shows the stored snapshot clearly: image, name, price, pack size, and stock when the product is out of stock;
- **change** (`Másik termék`) opens the search under the card and keeps the old product until a new one is picked or the change is cancelled;
- **remove** (`Termék eltávolítása`) clears the product; the ingredient is then valid only after switching it to `Otthon` (existing validation);
- the search area checks the Kifli status when it appears and shows the connect explanation up front, and notices a connection made in another tab when the window regains focus.

The browser still only talks to our backend (`/api/kifli/status`, `/api/kifli/search`, `/api/kifli/products/:id`); product images keep loading from Kifli's CDN `<img src>` as today.

## Non-goals

- Backend changes. Backend stays at 265 tests.
- `DishEditPage.tsx` changes: validation, save, load and layout stay as in feature 5. The page needs no edit for this feature (if the executor finds one is needed, stop and report).
- Refreshing a stored snapshot (price/stock) in the editor. The card shows what was stored at pick time; fresh prices come at shopping time (milestone 3).
- Prefilling the search box with the ingredient's name, search-as-you-type, more than the backend's 5 results, paging.
- Sharing one status between rows. Each open search area has its own status (see Design).
- Showing `KifliConnection` anywhere new. It only gains the focus re-check through the shared hook.
- `DishesPage`'s `KifliBadge`, `ShoppingPage`, `errorMessage()`.

## Behavior

### `packLabel(p)` (`frontend/src/lib/kifli.ts`)

```ts
export function packLabel(p: Pick<KifliProduct, "textual_amount" | "pack">): string | null
```

`textual_amount` trimmed when non-blank (`"400 g"`, `"3 x 100 g"`, `" 1 l "` → `"1 l"`); else `formatQuantity(pack.amount, pack.unit)` when `pack` is set (`{330,"g"}` → `330 g`, `{1500,"g"}` → `1,5 kg`, `{1000,"ml"}` → `1 l`, `{6,"pcs"}` → `6 db`); else `null`. Replace the stub at the bottom of the file.

### `useKifliStatus()` (`frontend/src/lib/useKifliStatus.ts`)

```ts
export interface KifliStatus {
  connected: boolean | null;              // null = unknown (loading, or the check failed)
  report: (connected: boolean) => void;   // what a search/pick learned
}
export function useKifliStatus(): KifliStatus
```

- On mount: one `api.kifliStatus()` (`GET /api/kifli/status`). `{connected}` → that value. Any failure → stays `null` (unknown is not "not connected"; same rule as feature 4).
- On `window` `focus`: if `connected !== true` and no status request is in flight, check again. While `true`, focus does nothing (a lost connection is learned from a 409).
- `report(c)`: sets `connected = c` at once and makes every status request still in flight stale (its answer is ignored), so a slow initial check can't undo what a search just proved.
- Unmount: answers are ignored, the focus listener is removed.
- No polling, no timers.

`KifliConnection` (`components/KifliConnection.tsx`) switches its inline effect to this hook (it gains the focus re-check; its feature 4 behaviour and tests stay). Replace the stub file.

### `IngredientRow` (`components/ingredients/IngredientRow.tsx`)

Props contract unchanged: `{ draft, index, onChange, onRemove }`. Everything from feature 5 (fields, labels, layout, source toggle DOM order, `onRemove`) stays. The product area under the controls, for `draft.source === "kifli"` only (nothing for `home`, even if the draft still carries a product):

| Draft / row state | Product area |
|---|---|
| product linked, not changing | `ProductCard` with actions `Másik termék`, `Termék eltávolítása` |
| product linked, changing | `ProductCard` without actions, then `ProductPicker` with a cancel button |
| no product | `ProductPicker` without a cancel button |

The row's only own state is `changing: boolean` (UI state, not a copy of the draft), starting `false`.

- `Másik termék` → `changing = true`; **no** `onChange`. The search box gets focus.
- Cancel (`Mégse`, `aria-label` `Mégse: <label>`) → `changing = false`; no `onChange`; focus goes to `Másik termék`.
- Pick while changing → one `onChange({ ...draft, kifli_product: snapshot })`, `changing = false`, focus on the new card's `Másik termék`. A failed pick (error or 409) keeps the old product, the card and the open search, and shows the error/prompt.
- Pick with no product → one `onChange({ ...draft, kifli_product: snapshot })`, focus on the new card's `Másik termék`.
- `Termék eltávolítása` → one `onChange({ ...draft, kifli_product: null })` (source stays `kifli`); the picker (no cancel) appears and its search box gets focus. Saving now fails with the existing `<name>: válassz Kifli terméket.`; switching to `Otthon` makes the row valid and `fromDraft` sends `kifli_product: null`.
- Clicking `Otthon` sets `changing = false` (as well as `onChange({...draft, source: "home"})`), so switching back to `Kifli` shows the card with its actions, not the search.
- Focus is only moved after those user actions; never on load, on adding a row, or on switching the source.
- `snapshot` = `{ ...details, image_url: result.image_url ?? details.image_url }` as today (details from `GET /api/kifli/products/:id`). All eight `KifliProduct` fields are stored, description included.

### `ProductCard` (`components/ingredients/ProductCard.tsx`)

```ts
export function ProductCard(props: {
  product: KifliProduct;
  label: string;                 // draftLabel of the row
  onChange?: () => void;         // shows "Másik termék" when given
  onRemove?: () => void;         // shows "Termék eltávolítása" when given
}): JSX.Element
```

One element `role="group"` `aria-label="Kifli termék: <label>"` containing:

- image: `<img src={image_url} alt="">` (`size-14`, `object-contain`, white background) when `image_url` is set; otherwise an empty `aria-hidden` placeholder box of the same size (no `<img>`). `alt=""` because the name is printed next to it (was `alt={name}`).
- name: own element, exact `product.name`, `font-medium`, wraps (no truncation; long Kifli names must stay readable).
- meta line: price `formatHuf(price)` in its own element (`515 Ft`), then, when `packLabel(product)` is not null, an `aria-hidden` `·` separator and the pack label in its own element (`400 g`).
- stock: when `in_stock === false`, `Jelenleg nem kapható` in its own element, amber (`text-amber-700`, may be a small pill). Nothing when in stock.
- link `Megnézem a Kiflin` → `kifliProductUrl(product_id)`, `target="_blank"`, `rel="noreferrer"`, `inline-flex min-h-10 items-center`.
- actions (only those whose handler is given), in this order: `Másik termék`, `Termék eltávolítása`; `type="button"`, `min-h-10`, outline or link-styled; visible text is the accessible name (no `aria-label`).
- description is no longer shown (still stored).

Layout: image left, text right (`flex gap-3`, text `min-w-0 flex-1`); link and actions in a `flex flex-wrap gap-2` line under the text. At 390px the card must fit the row (≈ 330px content) with no overflow; wrapping is fine.

### `ProductPicker` (`components/ingredients/ProductPicker.tsx`)

```ts
export function ProductPicker(props: {
  label: string;
  onPick: (p: KifliProduct) => void;
  onCancel?: () => void;         // shows "Mégse" when given
  autoFocus?: boolean;           // focus the search box on mount
}): JSX.Element
```

Uses `useKifliStatus()` (so the status GET happens when a search area appears, once per mount). Top to bottom:

1. `KifliConnectPrompt` when `connected === false && !busy`.
2. Search line: searchbox `aria-label` `Kifli keresés: <label>`, placeholder `Keresés a Kiflin, pl. joghurt`, `text-base min-h-10`; button `Keresés` (`min-h-10`, disabled while busy). Enter in the box searches. Both stay enabled when not connected (the user retries after connecting).
3. Red error (`text-red-600`), or `Nincs találat.`, or the results list.
4. When `onCancel`: button `Mégse` with `aria-label` `Mégse: <label>`, `min-h-10`.

- `search()`: blank query → nothing. Start: busy, error cleared. 200 → results, `report(true)`. 409 `kifli_not_connected` → `report(false)`, results cleared, no red error. Other → `errorMessage(e)`.
- `pick(result)`: busy; details fetch; 200 → `report(true)`, `onPick(snapshot)`. 409 → `report(false)` (results kept). Other → `errorMessage(e)`.
- While busy the prompt is hidden and `Keresés` and the result buttons are disabled (feature 4 behaviour).
- Result button (one per result, `w-full`, ≥ 40px, `text-left`): image `size-10` (`alt=""`) or the placeholder box; name (own element, wraps); meta line price element, `·`, `packLabel` element (when not null); `Jelenleg nem kapható` element (amber) when `in_stock === false`. The button's accessible name contains the product name. Out-of-stock results can still be picked.

### Wording (`docs/hungarian-ui.md`)

In the `DishEditPage` "Product search" bullet:

- New: product card group `aria-label` `Kifli termék: <label>`; buttons `Másik termék` (opens the search, keeps the product) and `Termék eltávolítása`; cancel `Mégse` with `aria-label` `Mégse: <label>`.
- Changed: the out-of-stock note is `Jelenleg nem kapható` on its own (card and results; was `· jelenleg nem kapható` in results); the card no longer shows the description; the pack size falls back to the parsed pack (`330 g`).
- The search area shows the `KifliConnection` prompt as soon as the status says not connected, not only after a 409, and re-checks when the window regains focus.

## Design

Files:

- `frontend/src/lib/kifli.ts`: `packLabel` (replace the stub; keep the type import).
- `frontend/src/lib/useKifliStatus.ts`: the hook (replace the stub). A generation counter (incremented by `report` and on unmount) is the simplest way to drop stale answers; an `inFlight` ref guards focus re-checks.
- `frontend/src/components/KifliConnection.tsx`: `KifliConnection` uses the hook. `KifliConnectPrompt` unchanged.
- `frontend/src/components/ingredients/{IngredientRow,ProductCard,ProductPicker}.tsx`: as above. Files under `components/` keep exporting components only, the feature 5 convention for React fast refresh (the hook and `packLabel` live in `lib/` for that reason).
- `docs/hungarian-ui.md`: wording above.

Decisions:

- **Change keeps the old product.** Clearing on `Másik termék` (today) leaves an invalid row if the user abandons the search; keeping it makes change cancellable and makes "change" and "remove" really different actions, as the README asks.
- **Status per search area, not per page.** A search area is open only for a Kifli row without a product or while changing, so usually zero or one at a time. Per-picker status needs no provider, keeps `IngredientRow` self-contained for feature 10, and keeps tests isolated. Cost: two open search areas each make one status GET, and a 409 in one row doesn't update the other until it searches or the window regains focus. Acceptable.
- **No status request for rows that don't search.** Opening a dish whose Kifli rows are all linked makes no `/api/kifli/*` request; the stored snapshot needs no connection.
- **Focus re-check, not polling** (open point from feature 4's check): the connect link opens a new tab; returning to the editor tab fires `focus`. A successful search also clears the prompt. No extra "check again" button.
- **Failed status = unknown, renders no prompt** (feature 4 rule kept). The feature 4 note that the prompt's `role="status"` is announced only on insertion is fine here: the prompt is inserted when the status (or a 409) says not connected, and removed when connected.
- **Only out-of-stock is shown.** In stock is the normal case, and the stored flag is as old as the pick; showing `Kapható` would suggest live stock.

### What feature 10 can rely on

- `IngredientRow` props stay `{ draft: IngredientDraft; index: number; onChange(next); onRemove() }`; it renders one `<li>` and needs no provider or context.
- It fetches nothing for home rows or linked products; `GET /api/kifli/status` only when a search area opens; `/api/kifli/search` and `/api/kifli/products/:id` only on user action. All through `api` in `api/client.ts`.
- Every draft change is exactly one `onChange` with `{ ...draft, … }` (same `key`); changing a product is one `onChange` with the new snapshot, never an intermediate `null`; removing is one `onChange` with `kifli_product: null`.
- Validation and conversion stay in `lib/ingredientDraft.ts` (`ingredientsError`, `fromDraft`), unchanged.

## Test plan

Vitest + Testing Library, `fetch` stubbed with `vi.stubGlobal`, async releases wrapped in `act`. Already written.

New files (38 tests):

- `frontend/src/lib/kifli.pack.test.ts` (4): `packLabel` text, fallback, blank text, null.
- `frontend/src/lib/useKifliStatus.test.tsx` (10): one GET on mount, `true`/`false`/failure; focus re-check while `false` and after a failure, none while `true`, none while one is in flight; `report` sets state and drops a late answer; `report(false)` then focus re-checks; nothing after unmount.
- `frontend/src/components/ingredients/IngredientRow.product.test.tsx` (18): card contents (group name, name, `515 Ft`, `400 g`, image `src`/`alt=""`, link, both actions, no fetch), out of stock + pack fallback + no image, no pack, home row shows nothing; change (focus, kept product, `Mégse` with focus back, pick replaces in one change with focus on `Másik termék`, failed pick keeps old, `Otthon`/`Kifli` round trip closes the search); remove (one change to `null`, search focused, no `Mégse`; then `Otthon`); search area (status GET only when it appears and prompt before searching with enabled controls; none when connected; none on failure; search success hides it; focus re-check hides it; late status answer ignored; results show price/pack/stock and an out-of-stock result can be picked).
- `frontend/src/pages/DishEditPage.product.test.tsx` (6): new dish link + `POST` body + reopen shows the snapshot; stored out-of-stock shown with no Kifli request; change → `PUT` with the new snapshot, others unchanged; remove → validation blocks, `Otthon` → saves `home`/`null`; not connected → prompt in the Kifli row before any search, home ingredients save, the only Kifli request is one status GET; no status request for a dish with only home/linked rows.

Deliberately changed existing test (the only one):

- `frontend/src/components/ingredients/IngredientRow.test.tsx`, test "clears the linked product with 'Másik termék'" is replaced by "opens the product search with 'Másik termék' and keeps the linked product until a new one is picked" (no `onChange`, product still shown, search box shown). Already edited. Every other existing test must pass unmodified, including `DishEditPage.kifli.test.tsx` (feature 4), `DishEditPage.test.tsx`, `DishEditPage.layout.test.tsx`, `KifliConnection.test.tsx`.

Run before the change: **36 failed, 334 passed, 370 tests in 32 files** (35 new tests fail with `not implemented` or a missing `Kifli termék: …` group / `Termék eltávolítása` / prompt; the edited test fails because `Másik termék` still clears the product; 3 new tests pass today: no prompt when connected, late status answer, home row shows nothing). After: **370 passed in 32 files** (was 332 in 28). Backend unchanged at 265.

## Acceptance criteria

- [ ] `cd frontend && npx vitest --run` → 370 passed, 32 files.
- [ ] `cd frontend && npm run build` passes (type check included).
- [ ] `cd backend && uv run pytest -q` → 265 passed (untouched).
- [ ] `grep -n "not implemented" frontend/src/lib/kifli.ts frontend/src/lib/useKifliStatus.ts` prints nothing.
- [ ] `git status --short` shows changes only to `frontend/src/lib/kifli.ts`, `frontend/src/lib/useKifliStatus.ts`, `frontend/src/components/KifliConnection.tsx`, `frontend/src/components/ingredients/{IngredientRow,ProductCard,ProductPicker}.tsx`, `docs/hungarian-ui.md`, this spec and the README status line, plus the test files already present (four new, `IngredientRow.test.tsx` edited). No other test file modified; `DishEditPage.tsx` untouched.
- [ ] Manual check in headless Chrome (below) prints the expected lines and no aborted requests.

### Manual check

All `/api/kifli/**` requests are answered by `page.route` and never reach the backend; images from `https://cdn.kifli.hu/**` are answered by `page.route` too. Do not touch, move or delete `backend/data/kifli_auth.json`. Run from the repo root. First `lsof -nP -iTCP:8779 -sTCP:LISTEN` and `lsof -nP -iTCP:5194 -sTCP:LISTEN` must print nothing (8000 is held by an unrelated process; if either is busy pick other free ports and use them throughout). The dev build runs React `StrictMode`, which mounts effects twice, so status request counts below are "zero" or "at least one", never exact.

1. `mkdir -p backend/data/scratch && cp backend/data/app.db backend/data/scratch/kifli-link.db`
2. `cd backend && KIFLI_APP_DB=data/scratch/kifli-link.db uv run uvicorn app.main:app --host 127.0.0.1 --port 8779`
3. Another terminal: `cd frontend && KIFLI_API_PROXY=http://127.0.0.1:8779 npx vite --host 127.0.0.1 --port 5194 --strictPort`
4. Create two identical fixture dishes, one per viewport; note the returned ids `ID390` and `ID1280` (run the command twice):
   ```sh
   curl -s -X POST http://127.0.0.1:8779/api/recipes -H 'Content-Type: application/json' -d '{"title":"Joghurtos csirke","servings":4,"steps":[],"notes":"","ingredients":[{"name":"Csirkemell","amount":60,"unit":"dkg","source":"home","kifli_product":null},{"name":"Tejföl","amount":2,"unit":"dl","source":"kifli","kifli_product":{"product_id":12345,"name":"Mizo tejföl 20%","price":389,"image_url":null,"description":null,"textual_amount":null,"pack":{"amount":330,"unit":"g"},"in_stock":false}}],"meals":[],"side":"none"}'
   ```
   Expected: a JSON dish with `"id":<n>` and the two ingredients (numbers may come back as `60.0`, `389.0`). The check changes these dishes; to run step 5 again, first `PUT /api/recipes/<ID>` with the same body for both ids.
5. One headless `playwright-core` script (install in the scratchpad: `mkdir -p <scratchpad>/pw && cd <scratchpad>/pw && npm i playwright-core`, run with `node` from there), `chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" })`. Products used by the routes:
   - `YOG` = `{"product_id":75933,"name":"Tarka görög joghurt","price":515,"image_url":"https://cdn.kifli.hu/images/test/75933.jpg","description":null,"textual_amount":"400 g","pack":{"amount":400,"unit":"g"},"in_stock":true}`; details `YOG_D` = `YOG` with `"image_url":null,"description":"Krémes görög joghurt."`
   - `MIZO` = `{"product_id":12345,"name":"Mizo tejföl 20%","price":389,"image_url":null,"description":null,"textual_amount":null,"pack":{"amount":330,"unit":"g"},"in_stock":false}`
   - `TOLLE` = `{"product_id":75111,"name":"Tolle tejföl 20%","price":459,"image_url":"https://cdn.kifli.hu/images/test/75111.jpg","description":null,"textual_amount":"330 g","pack":{"amount":330,"unit":"g"},"in_stock":true}`; details `TOLLE_D` = `TOLLE` with `"image_url":null,"description":"Sűrű tejföl."`

   Before navigating, on each page:
   - `page.route("**/api/kifli/**", …)`, all JSON with `content-type: application/json`: `/api/kifli/status` → `200 {"connected": <flag>}` where `flag` is a script variable starting `false`, counting calls; `/api/kifli/search` with `q` (`new URL(url).searchParams.get("q")`) `joghurt` → `200 [YOG, MIZO]`, `tejföl` → `200 [TOLLE]`; `/api/kifli/products/75933` → `200 YOG_D`; `/api/kifli/products/75111` → `200 TOLLE_D`; anything else under `/api/kifli/` → `route.abort()` and log it (fails the check).
   - `page.route("https://cdn.kifli.hu/**", …)` → `200` with a 1×1 PNG (`content-type: image/png`, body `Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64")`).
   - Count `PUT /api/recipes/<ID>` with `page.on("request")`.

   For viewport `{width: 390, height: 844}` with `ID390`, then `{width: 1280, height: 800}` with `ID1280` (fresh page, `flag = false`, fresh counters):
   - a. Open `http://127.0.0.1:5194/etelek/<ID>`, wait for `h1` `Étel szerkesztése`. In group `Kifli termék: Tejföl`: texts `Mizo tejföl 20%`, `389 Ft`, `330 g`, `Jelenleg nem kapható`; no `img` inside. No text `A Kifli nincs csatlakoztatva.` on the page. Status calls so far: **0**.
   - b. Click `Hozzávaló hozzáadása`. Fill `Hozzávaló neve (3.)` with `Joghurt`, `Mennyiség: Joghurt` with `2`, select `dl` in `Mértékegység: Joghurt`, click `Kifli` in group `Forrás: Joghurt`. Expect inside the Joghurt row (`li`): `A Kifli nincs csatlakoztatva.` and link `Csatlakozás a Kiflihez` (`href="/api/kifli/login"`, `target="_blank"`); searchbox `Kifli keresés: Joghurt` and `Keresés` enabled. Status calls ≥ 1. Layout facts in the page: `document.documentElement.scrollWidth <= window.innerWidth`; every visible `main input:not([type=checkbox]):not([type=radio]), main select, main textarea, main button, main a[href]` is ≥ 40px tall and its right edge ≤ `innerWidth`; every visible text input/select/textarea has computed `font-size` ≥ 16px. Log offenders (must be none). Screenshot.
   - c. Click `Mentés`. Expect `[role=alert]` `Joghurt: válassz Kifli terméket.` and 0 PUTs (the page stays; Joghurt is still a Kifli row without a product).
   - d. "Connect elsewhere": set `flag = true`, then `page.evaluate(() => window.dispatchEvent(new Event("focus")))`. Expect the prompt to disappear from the Joghurt row within 2s.
   - e. Type `joghurt` into `Kifli keresés: Joghurt`, press Enter. Expect two result buttons in the Joghurt row: `Tarka görög joghurt` (contains `515 Ft`, `400 g`, no `Jelenleg nem kapható`) and `Mizo tejföl 20%` (contains `389 Ft`, `330 g`, `Jelenleg nem kapható`). Click `Tarka görög joghurt`. Expect group `Kifli termék: Joghurt` with `Tarka görög joghurt`, `515 Ft`, `400 g`, an `img` whose `naturalWidth > 0` and `src` `https://cdn.kifli.hu/images/test/75933.jpg`, no `Jelenleg nem kapható`; `document.activeElement` is that card's `Másik termék` button; no searchbox in the row. Repeat the layout facts from b (card buttons included). Screenshot.
   - f. Change: in group `Kifli termék: Tejföl` click `Másik termék`. Expect the card still showing `Mizo tejföl 20%`, focus on searchbox `Kifli keresés: Tejföl`, button `Mégse: Tejföl` present. Click `Mégse: Tejföl` → search gone, focus on the Tejföl card's `Másik termék`. Click `Másik termék` again, type `tejföl`, press Enter, click result `Tolle tejföl 20%` → the Tejföl card shows `Tolle tejföl 20%`, `459 Ft`, `330 g`, no `Jelenleg nem kapható`.
   - g. Remove: in group `Kifli termék: Joghurt` click `Termék eltávolítása` → group gone, searchbox `Kifli keresés: Joghurt` focused. Click `Mentés` → alert `Joghurt: válassz Kifli terméket.`, still 0 PUTs. Click `Otthon` in group `Forrás: Joghurt` → no searchbox in the row. Click `Mentés` → URL becomes `http://127.0.0.1:5194/etelek`; exactly 1 PUT, whose JSON body has `ingredients` equal to:
     ```json
     [{"name":"Csirkemell","amount":60,"unit":"dkg","source":"home","kifli_product":null},
      {"name":"Tejföl","amount":2,"unit":"dl","source":"kifli","kifli_product":{"product_id":75111,"name":"Tolle tejföl 20%","price":459,"image_url":"https://cdn.kifli.hu/images/test/75111.jpg","description":"Sűrű tejföl.","textual_amount":"330 g","pack":{"amount":330,"unit":"g"},"in_stock":true}},
      {"name":"Joghurt","amount":2,"unit":"dl","source":"home","kifli_product":null}]
     ```
   - h. First let the dish list settle: it has its own `KifliBadge` status requests (two under `StrictMode`), and `waitForLoadState("networkidle")` does not wait for them after a client-side navigation. Wait for the text `Kifli csatlakoztatva`, then until no new status call arrives for 500 ms, and only then take the status count. Reopen `http://127.0.0.1:5194/etelek/<ID>`: group `Kifli termék: Tejföl` shows `Tolle tejföl 20%`, `459 Ft`, `330 g`, an `img` with `naturalWidth > 0`, no `Jelenleg nem kapható`; group `Forrás: Joghurt` has `Otthon` `aria-pressed="true"`; no searchbox and no prompt on the page; status calls during this load: 0.
   - Expected output: one line per viewport, e.g. `390: snapshot ok, prompt up front, 0 small controls, 0 small fonts, no hscroll, focus re-check ok, pick ok, change/cancel ok, remove+home saved, reopen ok`, the same for `1280`, and no aborted requests.
6. For both ids, `curl -s http://127.0.0.1:8779/api/recipes/<ID>`: parsed `ingredients` deep-equal the list in step g (numbers compared as numbers).
7. Stop both servers; `rm -r backend/data/scratch`.

## Open questions

- Prefill the search box with the ingredient's name when the search opens? Handy on a phone, but it changes what existing tests type (they type the keyword into an empty box). Left out.
- Should the card show `Kapható` for in-stock products? Left out because the stored flag is as old as the pick (see Design).
