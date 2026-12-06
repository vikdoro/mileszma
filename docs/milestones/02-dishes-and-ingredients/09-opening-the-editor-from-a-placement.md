# Opening the editor from a placement

Status: done

Milestone 2, feature 9. Feature list: `docs/milestones/02-dishes-and-ingredients/README.md`. Plan: `docs/plan.md`, milestone 2 ("Dish editor rework … reached from the dish list and from a placement in the plan"). Plan view and range bar: `docs/milestones/01-meal-planner/08-plan-view-and-date-range.md`. Editor delete flow: `08-deleting-a-dish-in-the-ui.md`. Wording: `docs/hungarian-ui.md` (already updated for this feature).

## Goal

A placement's dish panel already has an `Étel szerkesztése` link to `/etelek/:id` (added in M1 feature 9), but the editor always goes back to the dish list, and the plan forgets its range on every visit (it starts at five days from today). Make the trip a round trip:

- the plan's date range lives in the URL (`/?tol=YYYY-MM-DD&ig=YYYY-MM-DD`), so leaving and coming back (or reloading) shows the same days;
- the editor, when opened from the dish panel, goes back to that plan URL after saving, deleting, or following its back link;
- opened any other way, the editor still goes back to `/etelek`.

## Non-goals

- Reopening the dish panel (or any sheet) on return. The user lands on the plan with the same range; the panel is closed. Keeping it simple; the chip is one tap away.
- Scroll position on return.
- An unsaved-changes guard in the editor (there is none today; leaving via the back link drops edits, as from the list).
- Keeping an open picker or other sheet: the link navigates away, so `PlanPage` unmounts and any open sheet state is lost. Only the dish panel has the link.
- An editor link in the leftovers panel, the picker, or from the `dish_in_use` message (feature 8 left that to later; not this feature).
- Changing the dish list (`DishesPage`) links or the nav.
- Any backend change.

## Behavior

### Plan range in the URL

1. `PlanPage` reads the range from the query: `tol` = first day, `ig` = last day.
   - Valid when both are present, each is a real calendar date written exactly `YYYY-MM-DD` (e.g. `2030-02-30` is not), `ig >= tol`, and the range is at most `MAX_DAYS` (31) days. Past dates are fine. Other query parameters are ignored.
   - Otherwise (missing, one missing, invalid, reversed, too long): the default range, five days from today, exactly as before. The URL is not rewritten on mount; it stays as it was until the range changes.
2. With no query (`/`), the page behaves exactly as before: same cards, same single `GET /api/plan?start=<today>&end=<today+4>`, URL stays `/`.
3. Every range change (either date input, a preset, `Mától`) writes `?tol=<start>&ig=<end>` with **history replace** (no new history entry per click). The existing range rules (keep length, clamp, empty input ignored) are unchanged; only where the range is stored changes.
4. The URL is the single source of truth: when the location's query changes while the page is mounted (e.g. the nav `Terv` link to `/`), the page shows the range of the new URL (`/` → default range). There is no separate `useState` copy of the range.
5. Reloading `/?tol=…&ig=…` shows that range.

### Dish panel link

6. The panel's `Étel szerkesztése` link stays where it is (under the dish title), keeps `href="/etelek/<id>"` exactly (no query; pinned by `PlanPage.newDish.test.tsx`), and gets a touch target of at least 40px: `inline-flex min-h-10 items-center` (replacing `inline-block py-1`). Text style unchanged (`text-sm text-green-700 underline`).
7. The link passes router location state `{ from: <plan path> }`, where the plan path is `planPath(range)` = `/?tol=<start>&ig=<end>` for the range currently shown — also when that is the default range with no query in the URL (so the trip back lands on the same days even if it is now past midnight).

### Editor return target

8. `DishEditPage` (both `/etelek/:id` and `/etelek/uj`) computes `backTarget(location.state)`:
   - `state.from` is a string that is `/` or starts with `/?` → `{ to: state.from, label: "Vissza a tervhez" }`.
   - Anything else (no state, not an object, `from` missing, not a string, empty, `//host…`, `/\…`, absolute URLs, `javascript:`, any other path such as `/etelek` or `/bevasarlas?…`) → `{ to: "/etelek", label: "Vissza az ételekhez" }`.
   Only the plan path is accepted, which rules out open redirects and keeps the label right.
9. The header link uses it: `<Link to={back.to}>{back.label}</Link>` (same classes as now).
10. After a successful save (create or update): `navigate(back.to)`.
11. Delete (feature 8): on 204 and on 404 (already deleted) → `navigate(back.to)` (still only while mounted, as now). A 409 `dish_in_use` or other error stays in the editor exactly as feature 8 says; the header link still goes back to the plan.
12. Navigation stays a push, as today (the editor entry remains in history; browser back from the plan returns to the editor, as it does from the list).
13. Router state is kept by the browser's history entry, so reloading the editor keeps the way back; opening `/etelek/:id` directly (typed URL, new tab) has no state and goes back to the list.
14. On return the plan remounts and refetches meals, team, dishes and the plan, so a renamed dish shows its new title and a deleted dish's placements are gone (feature 3 behaviour).

## Design

### New `frontend/src/lib/planLink.ts` (stub committed with this spec; replace the bodies)

```ts
export interface BackTarget { to: string; label: string }
export function planPath(range: DateRange): string;                     // `/?tol=${start}&ig=${end}`
export function rangeFromSearch(params: URLSearchParams): DateRange | null; // rules in Behavior 1
export function backTarget(state: unknown): BackTarget;                  // rules in Behavior 8
```

- Real-date check: `/^\d{4}-\d{2}-\d{2}$/` and `addDays(s, 0) === s` (round trip through `dates.ts`), then `end >= start` and `rangeLength <= MAX_DAYS`. Reuse `dates.ts`; don't add parsing elsewhere.
- Keep the header comment pointing at this spec.

### `frontend/src/pages/PlanPage.tsx`

- Replace `const [range, setRange] = useState(...)` with `useSearchParams()`:
  `const range = useMemo(() => rangeFromSearch(params) ?? defaultRange(today), [params, today])` and a `setRange(r)` that calls `setParams({ tol: r.start, ig: r.end }, { replace: true })`. `RangeBar` keeps its `onChange` prop. The plan effect keeps depending on `start`/`end` strings, so an equal range does not refetch.
- Pass `returnTo={planPath(range)}` to `DishPanel`.
- `PlanPage` is always rendered inside a router (all tests already wrap it in `MemoryRouter`).

### `frontend/src/components/plan/DishPanel.tsx`

- New optional prop `returnTo?: string`; the link becomes `<Link to={`/etelek/${dish.id}`} state={returnTo ? { from: returnTo } : undefined} className="mt-1 inline-flex min-h-10 items-center text-sm text-green-700 underline">`.

### `frontend/src/pages/DishEditPage.tsx`

- `const back = backTarget(useLocation().state);` next to `useNavigate()`.
- The three `navigate("/etelek")` calls become `navigate(back.to)`; the header link uses `back.to` / `back.label`.

### Why URL query for the range and router state for the return target

- Range in the URL: survives remounts, reloads and the browser back button, needs no storage, and feature 8's follow-up (a link to dates) can reuse it. Replace-navigation keeps the history clean.
- Return target in router state (not `?vissza=`): the panel link's `href` stays exactly `/etelek/<id>` (pinned by an existing test and the feature's done-when), the editor URL stays clean, and there is no user-controlled string in the URL to validate beyond the simple plan-path check.

### Strings

`Vissza a tervhez` (new), `Étel szerkesztése` (existing). `docs/hungarian-ui.md` is already updated.

## Test plan

All new; existing tests are unchanged and must keep passing (they cover the no-query plan, the editor without state going to `/etelek`, and the panel link `href`).

- `frontend/src/lib/planLink.test.ts` (7 tests): `planPath`; `rangeFromSearch` valid (1 day, 7 days, 31 days across a year end, extra params), missing/empty, malformed/impossible dates, reversed and 32 days; `backTarget` for plan paths and for every rejected shape.
- `frontend/src/pages/PlanPage.returnTrip.test.tsx` (20 tests; `MemoryRouter` with `AppNav`, a location probe and the three routes; mocked `fetch`):
  - range in the URL: no query (5 cards, one plan request, URL `/`); `tol`/`ig` read; six invalid queries fall back to the default; a range change writes the query with replace (one history step back leaves the plan); nav `Terv` resets to the default;
  - panel link: `href="/etelek/1"` and `min-h-10`; editor shows `Vissza a tervhez` with the plan path; save, back link, delete 204, delete 404 (released with `act`) each return to `/?tol=2030-03-10&ig=2030-03-16` with 7 cards, inputs and `7 nap` pressed, no dialog open; save shows the new title; the default range round-trips to `/?tol=<today>&ig=<today+4>`; a 409 stays in the editor and its back link returns to the range;
  - other ways in: from the dish list → `Vissza az ételekhez`, save → `/etelek`; opened directly or with state `from` = `//evil.example/`, `https://evil.example/`, `/bevasarlas` → `/etelek`.

Run now (with the stub): 17 failing (7 in `planLink.test.ts` with "not implemented"; 10 in `PlanPage.returnTrip.test.tsx` for the missing behaviour), 418 passing. A throwaway implementation following this design passed all 435 (then reverted).

## Acceptance criteria

- [ ] `cd frontend && npx vitest run` passes: **435 tests in 38 files** (was 408 in 36). No existing test file edited.
- [ ] `cd frontend && npm run build` passes (includes `tsc`).
- [ ] `cd backend && uv run pytest` still passes: 265 tests (no backend change).
- [ ] `git diff --stat` touches only `frontend/src/lib/planLink.ts`, `frontend/src/pages/PlanPage.tsx`, `frontend/src/components/plan/DishPanel.tsx`, `frontend/src/pages/DishEditPage.tsx`, and this spec's and the README's `Status:` lines (plus the already-added test files).
- [ ] Manual check below passes at 390px and 1280px.

### Manual check

Run from the repo root. Never touch, move or delete `backend/data/app.db` or `backend/data/kifli_auth.json`. Ports: backend `8791`, Vite `5199`; `lsof -nP -iTCP:8791 -sTCP:LISTEN` and `lsof -nP -iTCP:5199 -sTCP:LISTEN` must print nothing (8000 is held by an unrelated process; if one is busy pick another free port and use it throughout). The backend decides "active" days with the real clock, so all dates come from the real today via macOS `date`; don't run this across midnight. If the sandbox stops Chrome reaching `127.0.0.1`, run the script with the sandbox disabled.

1. Fresh scratch DB (the backend creates tables and the default meals `reggeli`, `tizorai`, `ebed`, `uzsonna`, `vacsora`):
   ```sh
   mkdir -p backend/data/scratch && rm -f backend/data/scratch/editor-trip.db
   ```
2. Terminal A: `cd backend && KIFLI_APP_DB=data/scratch/editor-trip.db uv run uvicorn app.main:app --host 127.0.0.1 --port 8791`
3. Terminal B: `cd frontend && KIFLI_API_PROXY=http://127.0.0.1:8791 npx vite --host 127.0.0.1 --port 5199 --strictPort`
4. Terminal C, from the repo root — dates and seed:
   ```sh
   export TODAY=$(date +%F) D3=$(date -v+3d +%F) D4=$(date -v+4d +%F) D9=$(date -v+9d +%F) P1=$(date -v-1d +%F) P2=$(date -v-2d +%F)
   B=http://127.0.0.1:8791/api
   post() { curl -s -X POST $B/recipes -H 'Content-Type: application/json' --data-binary "{\"title\":\"$1\",\"servings\":4,\"steps\":[],\"notes\":\"\",\"ingredients\":[],\"meals\":[],\"side\":\"none\"}"; echo; }
   post 'Gulyásleves'     # id 1: on D4 (renamed through the trip; delete refused)
   post 'Lecsó'           # id 2: list-only trip
   post 'Pörkölt'         # id 3: only on P1 (deleted from the plan at 390px)
   post 'Rakott krumpli'  # id 4: only on P2 (deleted from the plan at 1280px)
   put() { curl -s -o /dev/null -w "%{http_code} PUT $1/$2\n" -X PUT "$B/plan/$1/$2" -H 'Content-Type: application/json' --data-binary "$3"; }
   put $D4 ebed    '{"not_cooking":false,"entries":[{"dish":1}]}'
   put $P1 vacsora '{"not_cooking":false,"entries":[{"dish":3}]}'
   put $P2 vacsora '{"not_cooking":false,"entries":[{"dish":4}]}'
   ```
   The posts must print ids 1–4 in this order and every PUT `200`; otherwise stop and start again from step 1.
5. One headless `playwright-core` script (install in the scratchpad: `mkdir -p <scratchpad>/pw && cd <scratchpad>/pw && npm i playwright-core`; write and run the script there with `node`, the date variables exported from step 4). `chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" })`. On every page, before navigating: `page.route("**/api/kifli/**", …)` answers `/api/kifli/status` with `{"connected":true}` (200 JSON) and aborts and logs anything else under `/api/kifli/` (a logged abort fails the check). `U = "http://127.0.0.1:5199"`. `md(iso)` = `new Intl.DateTimeFormat("hu-HU", {month:"short", day:"numeric", timeZone:"UTC"}).format(new Date(iso + "T00:00:00Z"))`. `days` = `[data-testid=plan-days] > section` (the day cards); `card(iso)` = the one whose `aria-label` ends with `, ${md(iso)}`; `path()` = `new URL(page.url()).pathname + new URL(page.url()).search`. After each sub-step check `document.documentElement.scrollWidth <= innerWidth` and take a screenshot into the scratchpad.

   For `{width: 390, height: 844}` with `NAME="Gulyás 390"`, `X=3` (Pörkölt), past date `P=P1`, then `{width: 1280, height: 800}` with `NAME="Gulyás 1280"`, `X=4` (Rakott krumpli), `P=P2`, each on a fresh page:

   - a. **Range into the URL.** Open `U + "/"`: 5 cards, the first `Ma · …`, URL path `/`. Fill `Első nap` with `D3`, click `7 nap`: `path()` is `/?tol=${D3}&ig=${D9}`, 7 cards, first `card(D3)`. `page.goBack()` once: it leaves the plan (to `about:blank` — no extra entries from the two range changes). `page.goForward()` is not needed; open `U + "/?tol=" + D3 + "&ig=" + D9` again: same 7 cards. `page.reload()`: same 7 cards, inputs `D3` / `D9`.
   - b. **Save returns.** In `card(D4)`'s `Ebéd` group click the dish chip (`Gulyásleves`, or the previous viewport's name at 1280). In the dialog, the link `Étel szerkesztése` has a bounding box height ≥ 40 and `href` `/etelek/1`; click it. `path()` is `/etelek/1`, a link `Vissza a tervhez` is visible, no `Vissza az ételekhez`. Set `Név` to `NAME`, click `Mentés`: `path()` is `/?tol=${D3}&ig=${D9}`, 7 cards, `Első nap` = `D3`, no `role=dialog`, and `card(D4)`'s `Ebéd` chip reads `NAME`.
   - c. **Back link returns.** Open the same chip's panel → `Étel szerkesztése` → type ` próba` at the end of `Név` → click `Vissza a tervhez`: `path()` is `/?tol=${D3}&ig=${D9}`, the chip still reads `NAME` (nothing saved).
   - d. **Refused delete.** Panel → `Étel szerkesztése` → `Törlés` → `Igen, törlöm`: the save bar's `role=alert` starts with `Nem törölhető, mert be van tervezve: ${md(D4)}`; `path()` still `/etelek/1`. Click `Vissza a tervhez`: back on the 7-day range.
   - e. **Delete returns.** Open `U + "/?tol=" + P2 + "&ig=" + TODAY` (3 cards, first `card(P2)`). In `card(P)`'s `Vacsora` group click the dish chip (Pörkölt at 390, Rakott krumpli at 1280) → `Étel szerkesztése` → `Törlés` → `Igen, törlöm`: `path()` is `/?tol=${P2}&ig=${TODAY}`, 3 cards, and `card(P)`'s `Vacsora` group has no `[data-kind=dish]` chip.
   - f. **From the list.** Open `U + "/etelek"`, click `Lecsó`: link `Vissza az ételekhez` (href `/etelek`), no `Vissza a tervhez`. Click `Mentés`: `path()` is `/etelek`.
   - g. **Nav resets.** Open `U + "/?tol=" + D3 + "&ig=" + D9`, click the nav `Terv`: `path()` is `/`, 5 cards, the first `Ma · …`.
6. Final state, terminal C: `curl -s $B/recipes` lists exactly `Gulyás 1280` and `Lecsó`; `curl -s "$B/plan?start=$P2&end=$D9"` has the `$D4` `ebed` slot with dish 1 and no slot on `$P1`/`$P2` with dish 3 or 4.
7. Stop Vite and the backend; `rm -r backend/data/scratch`.
