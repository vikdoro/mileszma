# Dish list: search and missing ingredients

Status: done

Milestone 2, feature 7. Feature list: `docs/milestones/02-dishes-and-ingredients/README.md`. Plan: `docs/plan.md` milestone 2 ("Dish list: search by name, and show at a glance which dishes still have no ingredients"). Conventions from feature 5 (`05-responsive-dish-editor-layout.md`: 40px+ controls, 16px input text, Tailwind). Wording: `docs/hungarian-ui.md`.

## Goal

The `Ételek` list (`/etelek`, `DishesPage`) grows with every dish added from the planner, and many of those start with no ingredients (feature 10 of milestone 1 creates them with `ingredients: []`). Make the list usable:

- a name search that narrows the list as you type, ignoring accents and case;
- a `nincs hozzávaló` marker on dishes with `ingredient_count === 0`;
- a checkbox that shows only those dishes, so filling them in is one click away;
- works at 390px and on desktop.

## Non-goals

- Backend changes (backend stays at 265 tests). The page still makes exactly one `GET /api/recipes`; filtering is client side.
- Keeping the search or filter in the URL or across navigation. State is plain component state; it resets when the page is left (e.g. opening a dish and coming back). Simple, and the list is short enough to retype a few letters. See Open questions.
- Sorting changes. Rows keep the API order (the backend sorts by `title.lower()`).
- Searching anything but the title (ingredients, meals).
- `KifliBadge`, the `Új étel` / `Bevásárlás` links, and their sizes: unchanged.
- A second normalisation helper. Reuse `normalizeTitle` from `frontend/src/lib/picker.ts` (already exported).

## Behavior

All on `DishesPage` (`frontend/src/pages/DishesPage.tsx`). Header, `KifliBadge` and the two links stay as they are, above everything below.

### States

| `listRecipes` state | Shown under the links |
|---|---|
| loading | nothing (no controls, no count, no messages; as today) |
| failed | the red `errorMessage(e)` text only (as today); no controls |
| loaded, 0 dishes | `Még nincs étel.` only (as today); no controls, no count |
| loaded, ≥ 1 dish | controls, count, then the list or a no-match message |

### Controls (only when ≥ 1 dish)

- **Search box**: `<input type="search">`, `aria-label="Étel keresése"`, `placeholder="Keresés név szerint…"` (with the `…` character), empty at start. `text-base` (16px) at every width (no `sm:text-sm`), `min-h-10`, full width of its container. Hide the browser's own clear button (`[&::-webkit-search-cancel-button]:hidden` or `appearance-none` equivalent) so there is only one.
- **Clear button**: present only while the box's value is not `""` (a value of only spaces counts as non-empty, so it can be cleared). `type="button"`, `aria-label="Keresés törlése"`, visible `✕` (`aria-hidden` on the glyph is fine), at least 40×40 (`size-10`), placed inside the right end of the box (`relative` wrapper, button `absolute`, input `pr-10`). Click → value `""`, full list, focus back in the search box, the button disappears.
- **Filter**: a checkbox inside a `<label>` with the text `Csak hozzávaló nélküliek`, unchecked at start. The label is `inline-flex min-h-10 items-center gap-2` (whole label is the 40px target); checkbox `size-5`. Shown whenever ≥ 1 dish exists, even if none lacks ingredients.
- Layout: below `sm` the search box takes the full width and the filter sits on its own line under it; from `sm` up both sit on one line (`flex flex-col gap-2 sm:flex-row sm:items-center`, search `flex-1`).

### Filtering

- `q = normalizeTitle(query)` (trims, strips accents via NFD, lowercases with `hu`). A dish matches the search when `normalizeTitle(title).includes(q)`; a blank `q` matches every dish.
- A dish matches the filter when the checkbox is off, or `ingredient_count === 0`.
- Shown = dishes matching **both** (AND), in API order. Recomputed on every keystroke/toggle; no debounce, no new request.

### Count

A line under the controls (`text-sm text-gray-500`, `aria-live="polite"`), exact text in a single element:

- nothing narrowed (blank `q` and filter off): `<total> étel` (e.g. `4 étel`);
- otherwise: `<shown> / <total> étel` (e.g. `1 / 4 étel`, `0 / 4 étel`).

### List and no-match message

- Shown ≥ 1: the `<ul>` as today, one `<li><Link to="/etelek/<id>">` per shown dish.
- Shown = 0: no `<ul>`; one `<p className="text-gray-500">`:
  - `q` not blank → `Nincs ilyen nevű étel.` (also when the filter is on);
  - `q` blank (so the filter is on) → `Minden ételnek van hozzávalója.`
  - never `Még nincs étel.` (that is only for an empty dish list).
- The controls stay visible so the user can change the search.

### Rows

Each row link: title (`font-medium text-gray-900`, wraps, `min-w-0 break-words`) and a meta part (`text-sm text-gray-500`):

- `ingredient_count > 0`: `<servings> adag · <n> hozzávaló` in one element, exactly as today (the existing test pins `4 adag · 2 hozzávaló`).
- `ingredient_count === 0`: `<servings> adag` and then a marker element with exactly the text `nincs hozzávaló`, an amber pill (`rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800`, as the editor's `Jelenleg nem kapható`). No `0 hozzávaló` anywhere in the row. The marker is inside the link (so it is part of the link's accessible name).
- Row layout: `flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-3 min-h-12`, meta `flex items-center gap-2 shrink-0`. At 390px a long title wraps and the meta drops under it if needed; no horizontal scroll.

### Wording (`docs/hungarian-ui.md`)

Add these rows to the `DishesPage` table:

| Where | Text |
|---|---|
| Search box `aria-label` / placeholder | `Étel keresése` / `Keresés név szerint…` |
| Clear button `aria-label` | `Keresés törlése` |
| Filter checkbox | `Csak hozzávaló nélküliek` |
| Count | `<n> étel`, narrowed `<shown> / <total> étel` |
| No search match | `Nincs ilyen nevű étel.` |
| Filter finds none | `Minden ételnek van hozzávalója.` |
| Row marker (`ingredient_count` 0) | `nincs hozzávaló` (replaces `0 hozzávaló` in the row meta) |

## Design

- Files: `frontend/src/pages/DishesPage.tsx`, `docs/hungarian-ui.md`. Nothing else (no change to `lib/picker.ts`: `normalizeTitle` is already exported; no new lib file is needed, but a small pure helper inside `DishesPage.tsx` is fine).
- State: `query: string`, `onlyMissing: boolean`, plus a ref for the search input (focus after clear). Shown list derived during render (`useMemo` optional; the list is small).
- Controls are rendered only after a non-empty load so the loading/error/empty states stay exactly as today and the existing `DishesPage.test.tsx` passes unmodified.
- `KifliBadge` is left untouched.
- Decisions:
  - **AND** of search and filter: "which of the soups still has no ingredients" is the natural question.
  - **No URL state**: keeps the page a few lines of state; noted as an open question.
  - **Count always shown** when there are dishes: cheap, and tells the user at once that a filter is hiding rows (`2 / 12 étel`).
  - **Two no-match messages**: "your search found nothing" and "nothing is missing" are different news.
  - **Filter shown even with nothing missing**: stable layout; ticking it says `Minden ételnek van hozzávalója.`

## Test plan

Vitest + Testing Library, `fetch` stubbed with `vi.stubGlobal` (as `DishesPage.test.tsx`), async releases wrapped in `act`. Already written:

- `frontend/src/pages/DishesPage.search.test.tsx` (17 tests): controls/placeholder/count/API order after load; nothing while loading (deferred response released in `act`); marker on 0-ingredient rows, meta of the others unchanged; live narrowing ignoring accents and case (`gulyas`, `FŐZ`, `o`) with links kept and `n / total` count; middle-of-name match with surrounding spaces; blank query = no search; deleting the text restores; clear button (type, focus back, disappears); no-match message distinct from `Még nincs étel.` with controls kept; filter on/off; label click toggles; search AND filter; filter with nothing missing message; empty list has no controls; error (500 → `A kérés nem sikerült (500).`) has no controls; one `GET /api/recipes` total; class conventions (`type="search"`, `text-base`, no `sm:text-sm`, `min-h-10` on box and label, 40px clear button).

Existing tests that must pass unmodified: `frontend/src/pages/DishesPage.test.tsx` (2) and every other file.

Run before implementation: **15 failed, 372 passed, 387 tests in 33 files** (the 2 existing `DishesPage` tests plus the new empty-list and error tests pass today; the other 15 new tests fail on the missing searchbox / marker / checkbox). After: **387 passed, 33 files** (was 370 in 32; +17). Backend unchanged at 265.

The spec agent checked the tests against a throwaway implementation (19/19 passed) and reverted it.

## Acceptance criteria

- [ ] `cd frontend && npx vitest --run` → 387 passed, 33 files.
- [ ] `cd frontend && npm run build` passes (type check included).
- [ ] `cd backend && uv run pytest -q` → 265 passed (untouched).
- [ ] `git status --short` shows changes only to `frontend/src/pages/DishesPage.tsx`, `docs/hungarian-ui.md`, this spec, the README status line, and the already-present `frontend/src/pages/DishesPage.search.test.tsx`. No existing test file modified.
- [ ] Manual check below prints the expected lines.

### Manual check

Run from the repo root. Every `/api/kifli/**` request is answered by `page.route` (never reaches the backend). Do not touch, move or delete `backend/data/kifli_auth.json` or `backend/data/app.db`. Ports: backend `8781`, Vite `5196`; first `lsof -nP -iTCP:8781 -sTCP:LISTEN` and `lsof -nP -iTCP:5196 -sTCP:LISTEN` must print nothing (8000 is held by an unrelated process; if either port is busy pick other free ports and use them throughout).

1. `mkdir -p backend/data/scratch && rm -f backend/data/scratch/dish-search.db` (a fresh, empty DB; the backend creates the tables).
2. `cd backend && KIFLI_APP_DB=data/scratch/dish-search.db uv run uvicorn app.main:app --host 127.0.0.1 --port 8781`
3. Another terminal: `cd frontend && KIFLI_API_PROXY=http://127.0.0.1:8781 npx vite --host 127.0.0.1 --port 5196 --strictPort`
4. Create five dishes (each prints a JSON dish with an `id`):
   ```sh
   post() { curl -s -X POST http://127.0.0.1:8781/api/recipes -H 'Content-Type: application/json' --data-binary "$1"; echo; }
   post '{"title":"Gulyásleves","servings":4,"steps":[],"notes":"","ingredients":[{"name":"Marhalábszár","amount":50,"unit":"dkg","source":"home","kifli_product":null},{"name":"Burgonya","amount":1,"unit":"kg","source":"home","kifli_product":null}],"meals":[],"side":"none"}'
   post '{"title":"Pörkölt","servings":4,"steps":[],"notes":"","ingredients":[],"meals":[],"side":"none"}'
   post '{"title":"Rántott sajt","servings":2,"steps":[],"notes":"","ingredients":[{"name":"Trappista sajt","amount":40,"unit":"dkg","source":"home","kifli_product":null}],"meals":[],"side":"none"}'
   post '{"title":"Lencsefőzelék","servings":4,"steps":[],"notes":"","ingredients":[],"meals":[],"side":"none"}'
   post '{"title":"Sült csirkecomb párolt rizzsel és házi savanyúsággal","servings":3,"steps":[],"notes":"","ingredients":[],"meals":[],"side":"none"}'
   ```
   `curl -s http://127.0.0.1:8781/api/recipes` must list them in this order with these `ingredient_count`s: Gulyásleves 2, Lencsefőzelék 0, Pörkölt 0, Rántott sajt 1, Sült csirkecomb… 0.
5. One headless `playwright-core` script (install in the scratchpad: `mkdir -p <scratchpad>/pw && cd <scratchpad>/pw && npm i playwright-core`, run with `node` from there), `chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" })`. On each page, before navigating: `page.route("**/api/kifli/**", r => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ connected: true }) }))` for `/api/kifli/status`, and `route.abort()` + log for anything else under `/api/kifli/` (fails the check). Count `GET /api/recipes` with `page.on("request")`.

   For viewport `{width: 390, height: 844}`, then `{width: 1280, height: 800}` (fresh page each, fresh counters). `rows` = the texts of the links inside the dish `ul`, `count` = the text of the count element.
   - a. Open `http://127.0.0.1:5196/etelek`, wait for the link `Gulyásleves`. Expect 5 rows in the order of step 4, `count` `5 étel`, searchbox `Étel keresése` empty with placeholder `Keresés név szerint…`, checkbox `Csak hozzávaló nélküliek` unchecked, no `Keresés törlése` button. `nincs hozzávaló` appears exactly 3 times (Lencsefőzelék, Pörkölt, Sült csirkecomb…); the Gulyásleves row contains `4 adag · 2 hozzávaló`; no row contains `0 hozzávaló`. Text `Kifli csatlakoztatva` present.
   - b. Layout facts: `document.documentElement.scrollWidth <= window.innerWidth`; the searchbox, the filter `label`, and every row link are ≥ 40px tall with right edge ≤ `innerWidth`; the searchbox computed `font-size` ≥ 16px. At 390: the filter label's top is below the searchbox's bottom (own line); at 1280: their vertical centres are within 8px (one line). The long Sült csirkecomb row has no horizontal overflow (`scrollWidth <= clientWidth` on the link). Log offenders (must be none). Screenshot.
   - c. Type `porkolt` into the searchbox (`page.fill`). Expect rows = `[Pörkölt]`, `count` `1 / 5 étel`. Replace with `CSIRKE` → `[Sült csirkecomb…]`. Replace with `főz` → `[Lencsefőzelék]`.
   - d. Click `Keresés törlése` (check it is ≥ 40×40 first). Expect the searchbox empty and focused (`document.activeElement` is it), 5 rows, `count` `5 étel`, no clear button.
   - e. Type `palacsinta`. Expect no `ul`, text `Nincs ilyen nevű étel.`, no `Még nincs étel.`, `count` `0 / 5 étel`, searchbox and checkbox still visible. Clear with `Keresés törlése` → 5 rows.
   - f. Click the text `Csak hozzávaló nélküliek`. Expect the checkbox checked, rows = `[Lencsefőzelék, Pörkölt, Sült csirkecomb…]`, `count` `3 / 5 étel`. Type `lencse` → rows `[Lencsefőzelék]`, `count` `1 / 5 étel`. Replace with `gulyás` → `Nincs ilyen nevű étel.`, `count` `0 / 5 étel`. Click the checkbox off → rows `[Gulyásleves]`. Clear with `Keresés törlése` → 5 rows, `count` `5 étel`. Screenshot after the filtered state at 390.
   - g. Click the `Pörkölt` row → URL `http://127.0.0.1:5196/etelek/<Pörkölt id>`, `h1` `Étel szerkesztése`. `page.goBack()` → the list shows 5 rows, searchbox empty, checkbox unchecked (state is not kept, by design).
   - h. `GET /api/recipes` requests: none while typing or toggling (c–f). The dev build runs React `StrictMode`, which mounts effects twice, so each list load makes 1 or 2 requests; compare the request count right after a with the request count just before clicking the row in g (not after `goBack`, which remounts the page and adds 1–2 more): they must be equal.
   - Expected output: one line per viewport, e.g. `390: 5 rows, 3 markers, no hscroll, 0 small controls, search ok, clear ok, no-match ok, filter ok, AND ok, back resets ok`, the same for `1280`, and no aborted requests.
6. Stop both servers; `rm -r backend/data/scratch`.

## Open questions

- Keep the search and filter in the URL (`?q=…&hozzavalo=nincs`) so coming back from the editor restores them? Useful when filling in several dishes in a row; left out to keep the page simple. Cheap to add later with `useSearchParams`.
- The existing `Új étel` / `Bevásárlás` links are 36px tall (below the 40px convention). Out of scope here; could be bumped in any later list change.
