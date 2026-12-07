# Shopping page for a range

Status: done

Milestone 3, feature 6. Feature list: `docs/milestones/03-kifli-order/README.md` (terms "contributing placement" and "ordered" are defined there). Plan: `docs/plan.md` (milestone 3; Principles: Hungarian only, responsive at about 390px and on desktop). Wording: `docs/hungarian-ui.md`. Backend endpoint: `02-shopping-plan-from-a-plan-range.md` and `04-leaving-ordered-placements-out-of-the-shopping-plan.md`. Range in the URL: `docs/milestones/02-dishes-and-ingredients/09-opening-the-editor-from-a-placement.md` (`planPath`, `rangeFromSearch` in `frontend/src/lib/planLink.ts`).

## Goal

Rework `/bevasarlas` so it shops for a range of the meal plan instead of hand-picked dishes. The page shows two dates (default: from today to the end of the plan range the user was looking at), loads the shopping plan from `POST /api/shopping/range/plan` whenever a date changes, says how many placements were left out as already ordered and lets the user include them. The nav and the plan link to it with the range. The plan itself is still shown with the existing `ShoppingPlanView` until feature 7 replaces it.

## Non-goals

- The review screen per product (uses with dates, pack-count editing, warnings layout): feature 7. No pack overrides are sent or edited here (`pack_overrides` is always `{}`).
- The list of dishes without ingredients: feature 8. `dishes_without_ingredients` is received and ignored.
- Adding to the Kifli cart and the checkout link: feature 9. The old page's cart button and success message are **removed** in this feature (decided: the old cart code only worked with hand-picked selections and separates cleanly; feature 9 adds a button on the range endpoint). Between features 6 and 9 the app has no cart button.
- The ordered marker in the plan: feature 10.
- Backend changes. `POST /api/shopping/plan` and `POST /api/shopping/cart` stay on the backend (unused by the frontend after this feature).
- Remembering `include_ordered` in the URL.

## Behavior

### Route and URL

- The page stays at `/bevasarlas`. Its query holds **the shopping range itself**, in the same form as the plan: `/bevasarlas?tol=<első nap>&ig=<utolsó nap>`, read with `rangeFromSearch` (so the same validity rules apply: real ISO dates, `ig ≥ tol`, at most 31 days).
- Missing or invalid range in the URL → the default shopping range, `defaultShoppingRange(today)` = today through today + 4 (the default plan range, see below). The URL is not rewritten in that case (same as the plan page).
- Decided: the URL carries the shopping range, not the plan range, so a reload, the nav link and later return trips (feature 8) keep exactly the days the user chose. The conversion from the plan range happens when the link is built.

### Default range from the plan

`shoppingRangeFromPlan(plan, today)`:

- If `plan.start ≤ today ≤ plan.end`: `{ start: today, end: plan.end }` (today to the end of the visible range).
- Otherwise (the whole visible range is in the past or in the future): the plan range unchanged. Decided: starting at today would either give an empty-looking range after the end (past) or add days that are not visible (future).

`defaultShoppingRange(today)` = `shoppingRangeFromPlan(defaultRange(today), today)` = `{ start: today, end: today + 4 }`.

### Links that open the page

- **Plan page**: a link `Bevásárlás tervezése` in the header row, after the `Étkezések` / `Csapat` buttons, `href` = `shoppingPath(shoppingRangeFromPlan(range, today))` where `range` is the plan's current range. It updates when the plan range changes. Styled like the `Étkezések` pill (`min-h-10`, rounded-full, border), as an `inline-flex items-center` link.
- **Nav** (`AppNav`): a third link `Bevásárlás` after `Terv` and `Ételek`. Its `href`, from `navShoppingPath(pathname, search, today)`:
  - on `/` (the plan): `shoppingPath(shoppingRangeFromPlan(rangeFromSearch(search) ?? defaultRange(today), today))`;
  - on `/bevasarlas` with a valid range in the query: `shoppingPath(that range)` (stays on the same days);
  - anywhere else, or on `/bevasarlas` without a valid range: `/bevasarlas`.
  - It is current (`aria-current="page"`) on `/bevasarlas` (NavLink matches the pathname only).
- `AppNav` takes an optional `today?: string` prop (default `todayIso()`), for tests, like `PlanPage`.
- The dish list's existing `Bevásárlás` link (`/bevasarlas`, no range) stays as it is.

### Page content, top to bottom

1. Header: `<h1>` `Bevásárlás` and a link `Vissza a tervhez` → `planPath(range)` (the plan opens on the shopping days). The old `Vissza az ételekhez` link is removed.
2. Range controls: two date inputs, each with a visible label, `Első nap` and `Utolsó nap` (the label text is the accessible name; the plan uses the same names). Values are the range. `Utolsó nap` has `min` = start.
   - Changing `Első nap` to a valid date sets the range to `withFirstDay(range, start)`: the end is kept, except that it becomes `start` when it would be before it, and `start + 30` days when the range would be longer than 31 days. Past dates are allowed.
   - Changing `Utolsó nap` uses the existing `withEnd(range, end)` (clamped to `≥ start` and to 31 days).
   - An empty or partial value (`""`, anything not `YYYY-MM-DD`) is ignored, as on the plan.
   - The new range is written to the URL with `setSearchParams({ tol, ig }, { replace: true })`.
3. The ordered note (only after a successful load, see below).
4. The plan area: loading, error, empty, or the plan.

### Loading the plan

- On mount and whenever `start`, `end` or the include flag changes, the page sends exactly one request:
  `POST /api/shopping/range/plan` with body `{ "start", "end", "pack_overrides": {}, "include_ordered": <flag>, "refresh": true }` (all five keys, in any order). Decided: `refresh: true` as the old page's `Tervezés` did, so prices and stock are fresh; the backend silently uses the stored snapshot when Kifli is not connected.
- No other request is made by the page (no `GET /api/recipes`).
- Only the response to the latest request is shown; a late response for an earlier range or flag is ignored.
- **Loading**: while the latest request runs, the plan area shows `Betöltés…` and nothing else (no previous plan, no note, no error). Decided: hiding the old plan avoids showing products for days the user no longer chose.
- **Error** (any rejection): `role="alert"` text `A bevásárlást nem sikerült betölteni.` and a button `Újrapróbálom` that sends the same request again (same range and flag). No note and no plan.
- **Empty**: when the response has no `lines` and no `home_items`, the plan area shows `Ezekre a napokra nincs mit venni.` and not `ShoppingPlanView` (no `Összesen`). A plan with no lines but some home items is not empty: `ShoppingPlanView` shows it (its own `Nincs mit rendelni.` plus the home list).
- **Plan**: `ShoppingPlanView` with the response as `plan`, without `onPacksChange`, inside the white card the old page used.

### Ordered placements

The include flag is page state, `false` on load.

- Flag `false` and `skipped_ordered.length = n > 0`: the note `<n> étel kimaradt, mert már megrendelted.` and a button `Ezeket is beleszámolom`. Pressing it sets the flag to `true` (one new request with `include_ordered: true`). `n` counts placements (the list's length), so a dish ordered on two days counts 2.
- Flag `true`: the note `A már megrendelt ételek is benne vannak.` and a button `Megrendeltek kihagyása`, which sets the flag back to `false`.
- Flag `false` and `n = 0`: no note.
- The note shows together with the empty message when everything in the range was ordered.
- Changing either date resets the flag to `false`; the request for the new range carries `include_ordered: false`, and there is exactly one request per date change (not one with the old flag and then another). Decided: whether ordered placements exist depends on the range, so the choice applies only to the range it was made for.

### `ShoppingPlanView` (kept)

Kept as the display until feature 7: lines with image, name, amount text, `Szükséges`, leftover, warnings, `Megnézem a Kiflin`, the packs field and cost; the home list; `Összesen`. One change: when `onPacksChange` is not given, the packs `<input>` is `readOnly` (it would otherwise look editable and do nothing). With `onPacksChange` it behaves as today.

### Layout

- Page column: `mx-auto max-w-3xl space-y-5` (as the old page), inside the app's `main` padding (16px gutter at phone width).
- Header: `flex flex-wrap items-center justify-between gap-2`; the back link is `inline-flex min-h-10 items-center`.
- Range controls: a two-column grid (`grid grid-cols-2 gap-3`, `max-w-md`) at every width; each label holds its text above a `w-full min-h-10` date input. At 390px each column is about 170px, enough for a Chrome date input with `text-sm`.
- The note: a rounded box (`flex flex-wrap items-center gap-2`), text then button; the button is `min-h-10`. It wraps under the text at 390px rather than scrolling.
- Every button and link the page adds (`Vissza a tervhez`, both note buttons, `Újrapróbálom`, plan's `Bevásárlás tervezése`) and the two date inputs have `min-h-10` (at least 40px). The nav links already have `min-h-11`.
- No horizontal scroll at 390px and 1280px (`document.documentElement.scrollWidth ≤ window.innerWidth`), including the nav with three links.

### Hungarian strings (new or changed)

| Where | Text |
|---|---|
| Nav link | `Bevásárlás` |
| Plan header link | `Bevásárlás tervezése` |
| Shopping `<h1>` | `Bevásárlás` |
| Back link | `Vissza a tervhez` |
| Date labels | `Első nap`, `Utolsó nap` |
| Loading | `Betöltés…` |
| Error / retry | `A bevásárlást nem sikerült betölteni.` / `Újrapróbálom` |
| Empty | `Ezekre a napokra nincs mit venni.` |
| Ordered left out / button | `<n> étel kimaradt, mert már megrendelted.` / `Ezeket is beleszámolom` |
| Ordered included / button | `A már megrendelt ételek is benne vannak.` / `Megrendeltek kihagyása` |

Removed from the shopping page: `Vissza az ételekhez`, `Még nincs étel.`, `Adag` / `Adag: <title>`, `Tervezés`, `Hozzáadás a Kifli kosárhoz`, `<n> termék a Kifli kosaradba került.`, `Tovább a Kifli pénztárhoz`, `Válassz legalább egy ételt.`, `Az adagszám legalább 1 legyen.` (the last one is still used by the dish editor).

## Design

### `frontend/src/api/types.ts`

```ts
export interface RangeShoppingRequest {
  start: string; // YYYY-MM-DD, inclusive
  end: string;
  pack_overrides: Record<number, number>;
  include_ordered: boolean;
  refresh: boolean;
}
export interface DishWithoutIngredients { dish_id: number; title: string; dates: string[] }
export interface SkippedPlacement { dish_id: number; title: string; date: string; meal: string }
export interface RangeShoppingPlan extends ShoppingPlan {
  dishes_without_ingredients: DishWithoutIngredients[];
  skipped_ordered: SkippedPlacement[];
}
```

`ShoppingLine.uses[]` gets `date?: string | null` (the backend sends it since feature 2; feature 7 reads it; optional so existing fixtures still type-check). `ShoppingRequest` and `CartResult` stay (unused for now; features 7 and 9 decide). These type additions are already in the tree (added by the spec author as test support); keep them.

### `frontend/src/api/client.ts`

- Add `planRange: (req: RangeShoppingRequest) => request<RangeShoppingPlan>("POST", "/shopping/range/plan", req)` (a stub that rejects is in place; replace it).
- Remove `planShopping` and `addToCart` (no caller left).

### `frontend/src/lib/shoppingLink.ts` (stub in place, every function throws)

```ts
export const SHOPPING_PATH = "/bevasarlas";
export function shoppingPath(range: DateRange): string;                 // "/bevasarlas?tol=<start>&ig=<end>"
export function shoppingRangeFromPlan(plan: DateRange, today: string): DateRange;
export function defaultShoppingRange(today: string): DateRange;
export function withFirstDay(range: DateRange, start: string): DateRange;
export function navShoppingPath(pathname: string, search: string, today: string): string;
```

Pure functions, rules as in Behavior. `search` is `location.search` (with or without the leading `?`; `new URLSearchParams` handles both). Reuse `MAX_DAYS`, `addDays`, `diffDays`, `defaultRange` from `dates.ts` and `rangeFromSearch` from `planLink.ts`.

### `frontend/src/pages/ShoppingPage.tsx` (rewritten)

- `export function ShoppingPage({ today }: { today?: string } = {})`, `today` defaulting to `todayIso()`.
- `range = rangeFromSearch(params) ?? defaultShoppingRange(today)`.
- Include flag tied to the range it was set for (e.g. state `includedFor: string | null` holding `"<start>|<end>"`, flag = `includedFor === key`), so a date change gives one request with `false` without an extra effect pass.
- One `useEffect` keyed on `start`, `end`, flag and a retry counter: set loading, call `api.planRange(...)`, store the result or the error unless a newer request has started (a `current` flag in the effect cleanup, as `PlanPage` does).
- Remove `applyPacks`, the recipe list, choices, overrides, cart state and their imports.

### `frontend/src/components/ShoppingPlanView.tsx`

Add `readOnly={!onPacksChange}` to the packs input.

### `frontend/src/components/AppNav.tsx`

Optional `today` prop; `useLocation()`; third `NavLink` `Bevásárlás` with `to={navShoppingPath(location.pathname, location.search, today)}` and the same `linkClass`. Keep the nav on one line at 390px (brand plus three links fit: about 300px of 358px).

### `frontend/src/pages/PlanPage.tsx`

Add the `Bevásárlás tervezése` `Link` in the header's button group (after `Csapat`), always rendered (not waiting for meals/team).

### `docs/hungarian-ui.md`

Replace the `ShoppingPage` bullet list with the strings in the table above (and the plan link `Bevásárlás tervezése`, the nav link `Bevásárlás`).

## Test plan

New tests (all fail before implementation):

- `frontend/src/lib/shoppingLink.test.ts`: `shoppingPath`; `shoppingRangeFromPlan` with today inside, on the first day, on the last day, before and after the range; `defaultShoppingRange`; `withFirstDay` keeping the end, moving the end up to the start, clamping to 31 days, past start; `navShoppingPath` on `/` with and without a range, on `/bevasarlas` with a valid and an invalid range, on `/etelek` and `/etelek/5`.
- `frontend/src/api/client.range.test.ts`: `api.planRange` posts the JSON body to `/api/shopping/range/plan` and returns the parsed response; a 500 rejects with `ApiError`.
- `frontend/src/pages/ShoppingPage.test.tsx`: range from the URL and the request body; default range without or with an invalid range; changing each date (URL, one new request each, past start, end following the start); the plan shown with read-only packs; the ordered note, include and exclude round trip, reset on date change; empty range with and without the note; home items only; loading; error and retry; a late stale response ignored; the old UI gone (no checkbox, no `Tervezés`, no cart button, no `GET /api/recipes`); back link; `min-h-10` on the inputs and buttons; the nav link carrying the shopping range and being current.
- `frontend/src/pages/PlanPage.shopping.test.tsx`: the plan's `Bevásárlás tervezése` link for a URL range containing today, a future range, the default range, and after changing the plan range; following it opens the shopping page on those days; the nav's `Bevásárlás` link on the plan carries the same range; `min-h-10`.
- `frontend/src/components/ShoppingPlanView.test.tsx` (one test added): the packs input is read-only without `onPacksChange` and editable with it.

Existing tests deliberately changed (by the spec author, already in the tree):

- `frontend/src/App.test.tsx`:
  - `has exactly the two navigation links, always rendered (no menu button)` → `has exactly the three navigation links, …`, expecting `["Terv", "Ételek", "Bevásárlás"]`.
  - `serves the shopping page at /bevasarlas with dish wording` → **rewritten** as `serves the range shopping page at /bevasarlas`: heading, `Vissza a tervhez`, the range request, the empty message, `Bevásárlás` nav link current and the other two not. The old assertions on the dish list, `Tervezés` and `Válassz legalább egy ételt.` are deleted (that UI is gone).
  - `shows no 'recept' text at %s`: for `/bevasarlas` it now waits for `Ezekre a napokra nincs mit venni.` instead of the dish `Gulyásleves`; the fetch stub answers `POST /api/shopping/range/plan` with an empty plan.
- No separate test file existed for the old shopping page, so nothing else is deleted. Every other existing test stays unchanged (`DishesPage.test.tsx` still pins its own `Bevásárlás` link to `/bevasarlas`).

## Acceptance criteria

- [ ] `cd frontend && npx vitest run` passes: 528 tests in 46 files, none edited by the executor. Before implementation (spec author's run, 2026-12-07): 52 failed, 476 passed. The 52 are every test in `shoppingLink.test.ts` (15), `client.range.test.ts` (2), `ShoppingPage.test.tsx` (24), `PlanPage.shopping.test.tsx` (7), the added `ShoppingPlanView` test (1) and the three changed `App.test.tsx` tests (3); they fail on the stubs (`not implemented`), the missing nav and plan links, the missing `readonly`, and the old page's content. The spec author checked the tests against a throwaway implementation (528 passed, `tsc` clean) and reverted it.
- [ ] `cd frontend && npm run build` passes (type check included).
- [ ] `cd backend && uv run pytest` still passes (no backend change).
- [ ] `grep -rn "planShopping\|addToCart\|Tervezés\|Hozzáadás a Kifli kosárhoz" frontend/src --exclude='*.test.*'` finds nothing (test files are excluded because `ShoppingPage.test.tsx` asserts these buttons are absent by name).
- [ ] Opening the page from the plan with a range in the URL shows that range (from today when today is in it), and changing either date reloads the plan.
- [ ] A note says how many placements are left out as already ordered, with a button to include them.
- [ ] At 390px the range controls and the note fit without sideways scrolling; an empty range says `Ezekre a napokra nincs mit venni.`
- [ ] Manual check (below) done at 390×844 and 1280×800 with screenshots looked at.

### Manual check

Headless `playwright-core` (it's not a project dependency: install it in a scratch folder, e.g. `npm i playwright-core` under `/private/tmp/...`, never in `frontend/`), launching `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome` via `executablePath`. Run the Playwright script with the sandbox disabled so it can reach local servers. Port 8000 is held by an unrelated process: do not use it.

1. Start the frontend only, as a production build: `cd frontend && npm run build && npx vite preview --port 5181 --strictPort` (no backend needed; `/api/` is mocked). Stop it at the end. Use the production build because the exact request counts below only hold there: in dev (`vite`), `main.tsx`'s StrictMode runs the mount effect twice, so the first load sends the range request twice. Vite listens on IPv6 only, so use `http://localhost:5181`, not `127.0.0.1`.
2. In the script compute `TODAY` from the real clock (local date, `YYYY-MM-DD`) and `D(n)` = TODAY + n days. Mock with a `page.route` handler that handles only requests whose URL pathname starts with `/api/` and calls `route.continue()` for everything else (a bare `"**/api/**"` pattern also catches Vite's own `/src/api/client.ts` module in dev and blanks the app), counting requests per URL:
   - `GET /api/settings/meals` → `[{"id":"ebed","name":"Ebéd"}]`; `GET /api/settings/team` → `[{"id":"me","name":"Én"}]`; `GET /api/recipes` → `[{"id":1,"title":"Gulyásleves","servings":4,"ingredient_count":1,"updated_at":"2026-01-01T00:00:00Z","meals":[],"side":"none"}]`; `GET /api/plan?…` → `[]`; `GET /api/kifli/status` → `{"connected":false}`.
   - `POST /api/shopping/range/plan`: record the body. If `include_ordered` is false, answer one line (product 75933 "Tarka görög joghurt", 2 packs, 1 030 Ft, `uses: []`), no home items, `total_cost: 1030`, `dishes_without_ingredients: []`, `skipped_ordered` with two items (dish 1 "Gulyásleves", dates `D(1)` and `D(2)`, meal `ebed`). If true, the same line with 3 packs, cost 1 545, `skipped_ordered: []`. If `start` is `D(20)` or later, answer an empty plan with `skipped_ordered: []`.
   - Reset step: the mock state lives in the script; each run starts from a fresh browser context, so nothing persists between runs.
3. At each viewport (390×844, then 1280×800):
   1. Open `http://localhost:5181/?tol=${D(-2)}&ig=${D(4)}`. The plan's `Bevásárlás tervezése` link and the nav's `Bevásárlás` link both have `href` `/bevasarlas?tol=${TODAY}&ig=${D(4)}`.
   2. Click `Bevásárlás tervezése`. Wait until the range request count is stable (no new request for 500 ms). Expect: URL `/bevasarlas?tol=${TODAY}&ig=${D(4)}`, inputs `Első nap` = TODAY and `Utolsó nap` = D(4), exactly one range request with `include_ordered: false`, `refresh: true`, `pack_overrides: {}`; text `2 étel kimaradt, mert már megrendelted.`; the line "Tarka görög joghurt"; `Összesen` `1 030 Ft`. Screenshot.
   3. Check no sideways scroll: `document.documentElement.scrollWidth <= window.innerWidth`. Check the bounding box height of both date inputs, `Ezeket is beleszámolom` and `Vissza a tervhez` is at least 40.
   4. Click `Ezeket is beleszámolom`; wait for the count to settle. Expect exactly one more request with `include_ordered: true`, the note `A már megrendelt ételek is benne vannak.`, `1 545 Ft`.
   5. Fill `Első nap` with `D(-1)` (a past day); settle. Expect one more request with `start` D(-1), `end` D(4), `include_ordered: false`, URL updated, the skipped note back.
   6. Fill `Utolsó nap` with `D(21)` and then `Első nap` with `D(20)`; settle. Expect the request for `D(20)`…`D(21)` and the text `Ezekre a napokra nincs mit venni.` with no note. Screenshot; no sideways scroll.
   7. Click `Vissza a tervhez`: URL `/?tol=${D(20)}&ig=${D(21)}`.
4. Look at the screenshots: at 390px the two date inputs sit side by side without clipping, the note's button wraps below the text if needed, the nav shows `Terv`, `Ételek`, `Bevásárlás` on one line.
