# 16. Progress summary

Status: done

## Goal

Show on the plan page how far the plan for the visible range is: how many slots (day × meal) are planned out of all slots, and how many different dishes the planned slots use. The prototype (`prototypes/meal-plan/index.html`, `renderChrome` and the `.sum` footer) shows `<b>3 / 25</b> étkezés megtervezve · 2 különböző étel` with a thin progress meter. The summary updates live when a slot changes or the range changes.

## Non-goals

- The prototype's fixed footer with `Terv törlése` and `Bevásárlás tervezése →`. Neither button exists in this milestone, so there is no footer; the summary is an inline line on the page (see Placement).
- Any backend change or new request. Everything is computed from the slot cache `PlanPage` already holds.
- Changing the per-day `n/m` counter in `DayCard` (feature 8). It may reuse `isPlanned`, but its output must not change.
- Counting servings, cooks or shopping amounts.

## Behavior

### Definitions

- **Slots of the range**: every `(date, meal)` with `date` in `rangeDays(range)` and `meal` in the current meals setting. `total = days × meals.length` (25 for five days and five meals). Cached slots of other dates, and of meal ids no longer in the setting, are ignored.
- **Planned slot**: the cached slot exists and is `not_cooking`, or has at least one entry (a placement or a leftovers entry, with or without a dish). Same rule as the day counter of feature 8 and the prototype's `handled`.
- **Different dishes**: the number of distinct dish **ids** among the **placements** (`leftover: false`, `dish !== null`) of the planned slots of the range.
  - Leftovers entries never add a dish, even with a dish id: they reuse food that was cooked for an earlier placement and need no cooking or shopping. A slot holding only leftovers still counts as planned.
  - Entries of a `not_cooking` slot are ignored (the API never sends any, but be safe).
  - Ids are counted as they are, even an id missing from the dish list (shown as `Ismeretlen étel`).

### Display

- Shown only when the page is ready (meals, team and dishes loaded), i.e. not during `Betöltés…`. While the plan request for a new range is in flight it shows the numbers from the cache (same as the cards).
- Element: `<p data-testid="plan-summary">` (or a `div`) whose exact `textContent` is
  `<planned> / <total> étkezés megtervezve · <dishes> különböző étel`, for example `3 / 25 étkezés megtervezve · 2 különböző étel`, and `0 / 25 étkezés megtervezve · 0 különböző étel` for an empty plan. The `<planned> / <total>` part is wrapped in a `<b>` whose text is exactly `3 / 25`. Use the same wording for 1 (`1 különböző étel`; Hungarian keeps the singular after numbers).
- An optional meter (prototype `.meter`): a 120×6px rounded bar, gray track (`bg-gray-200`), accent fill (`bg-green-700`) with width `planned / total × 100%` (0 when `total` is 0). It is decorative: `aria-hidden="true"`, no text, so it does not change the `textContent`. Hidden below `sm` (`hidden sm:block`), like the prototype hides it on a phone.
- The text wraps rather than overflowing at 390px (`text-sm`, no `whitespace-nowrap` on the whole line). The muted part (`étkezés megtervezve · … különböző étel`) is `text-gray-500`; the `<b>` is `text-gray-900`.
- Not interactive: no new buttons or inputs.

### Placement

- Its own line directly under the header block (the `<h1>` + range bar + `Étkezések`/`Csapat` row) and before the alerts and the `plan-days` grid, so in DOM order: header block → summary → alerts → `Betöltés…`/cards. It is **not** inside the header flex row and not inside `plan-days`, so it never crowds the header at 390px.
- Layout: `flex items-center gap-3` with the meter first, then the text, as in the prototype footer. Keep a single `ml-auto` at most (none is needed).

### Updates

The summary is derived on every render from `slots`, `range` and `meals` (no extra state), so it changes:
- after a slot save (add, remove, servings/cook changes do not change the numbers, not cooking, leftovers, new dish from the picker),
- after a range change (presets, `Első nap`, `Utolsó nap`, `Mától`), immediately from the cache and again when the plan response arrives,
- after the meals setting changes (`total` follows `meals.length`; a removed meal's slots stop counting),
- after a team change that strips cooks (numbers unchanged).

## Design

### `frontend/src/lib/progress.ts` (new; a stub that throws `not implemented` is in place)

```ts
import type { PlanSlot, SettingItem } from "../api/types";

export interface PlanProgress { planned: number; total: number; dishes: number }

// not_cooking, or at least one entry. undefined → false.
export function isPlanned(slot: PlanSlot | undefined): boolean;

// slots: PlanPage's cache keyed `${date}|${meal}`; days: rangeDays(range); meals: the meals setting.
export function planProgress(slots: Map<string, PlanSlot>, days: string[], meals: SettingItem[]): PlanProgress;

// "3 / 25 étkezés megtervezve · 2 különböző étel"
export function progressLabel(p: PlanProgress): string;
```

Reason: a pure function is testable without React and keeps `PlanPage` small. Iterate `days × meals` and look up the cache (do not iterate the cache), so out-of-range and unknown-meal slots are ignored for free. `progressLabel` is the plain sentence (used as the reference wording; the page renders the same text with a `<b>` around the count, e.g. `<b>{`${p.planned} / ${p.total}`}</b>{` étkezés megtervezve · ${p.dishes} különböző étel`}`).

### `frontend/src/pages/PlanPage.tsx`

- `const progress = useMemo(() => meals ? planProgress(slots, rangeDays(range), meals) : null, [slots, range, meals])` (or compute inline).
- Render a small `ProgressSummary` component (same file is fine) after the header `div` when `ready`.
- `DayCard` may switch its `planned` filter to `isPlanned(slots.get(...))`; behavior unchanged.

### Strings

New: `étkezés megtervezve`, `különböző étel` (in the sentence above). Nothing else visible.

## Test plan

- `frontend/src/lib/progress.test.ts` (new, 9 tests): `isPlanned` (missing, empty, not cooking, placement, leftovers); `planProgress` with an empty cache (0/6/0), three planned slots with dishes 1, 2, 1 → `{3, 6, 2}`, leftovers-only slot planned but its dish not counted, out-of-range dates and an unknown meal ignored, not cooking slot's entries and `dish: null` placements ignored, unknown dish id counted once, zero days / zero meals → total 0; `progressLabel` wording.
- `frontend/src/pages/PlanPage.progress.test.tsx` (new, 6 tests), in-memory backend stub, `today="2030-03-06"`, default five days and five meals. Fixture: `03-06 Ebéd` placements 1 (Gulyásleves) and 2 (Lecsó), `03-07 Vacsora` not cooking, `03-09 Reggeli` leftovers of 6, `03-16 Ebéd` placement 4 (outside the default range):
  - shows `3 / 25 étkezés megtervezve · 2 különböző étel`, `<b>3 / 25</b>`;
  - placement: after the `Mától` button, before and outside `plan-days`, not in the `<h1>`;
  - absent while loading; `0 / 25 … · 0 …` for an empty plan;
  - `3 nap` → `2 / 15 … · 2 …`; `14 nap` → `4 / 70 … · 3 …`;
  - adding Palacsinta to Holnap Reggeli via the picker → `4 / 25 … · 3 …`;
  - removing Lecsó from Ma Ebéd → `3 / 25 … · 1 …`; then marking Holnap Ebéd not cooking → `4 / 25 … · 1 …`.

Both files fail now (stub throws / no `plan-summary` element). They were checked to pass against a throwaway implementation, then reverted.

## Acceptance criteria

- [ ] `cd frontend && npx vitest run` passes: **273 tests in 23 files** (258 before + 15 new), with no test file edited.
- [ ] `cd frontend && npx tsc -b && npm run build` passes.
- [ ] No backend file changed; no new request in the network log of the plan page.
- [ ] Manual, on a copy of the real database (dishes 1 `Bread` and 2 `majom`, default five meals, team of one `Én`, no plan slots). Run from the repo root. Check the ports are free first: `lsof -nP -iTCP:8776 -sTCP:LISTEN` and `lsof -nP -iTCP:5191 -sTCP:LISTEN` print nothing (8000 is taken by an unrelated process; pick others if busy). `<today>` = today's ISO date, `<day1>` = today + 1, `<day6>` = today + 6.
  1. `mkdir -p backend/data/scratch && cp backend/data/app.db backend/data/scratch/kifli-progress.db`
  2. `cd backend && KIFLI_APP_DB=data/scratch/kifli-progress.db uv run uvicorn app.main:app --host 127.0.0.1 --port 8776`
  3. Another terminal: `cd frontend && KIFLI_API_PROXY=http://127.0.0.1:8776 npx vite --host 127.0.0.1 --port 5191 --strictPort`
  4. Seed three planned slots using two dishes, plus one outside the default range:
     `curl -s -X PUT -H 'content-type: application/json' -d '{"not_cooking":false,"entries":[{"dish":1},{"dish":2}]}' http://127.0.0.1:8776/api/plan/<today>/ebed`
     `curl -s -X PUT -H 'content-type: application/json' -d '{"not_cooking":true,"entries":[]}' http://127.0.0.1:8776/api/plan/<today>/vacsora`
     `curl -s -X PUT -H 'content-type: application/json' -d '{"not_cooking":false,"entries":[{"leftover":true,"dish":2}]}' http://127.0.0.1:8776/api/plan/<day1>/ebed`
     `curl -s -X PUT -H 'content-type: application/json' -d '{"not_cooking":false,"entries":[{"dish":2}]}' http://127.0.0.1:8776/api/plan/<day6>/reggeli`
  5. Open `http://127.0.0.1:5191/`: under the header, `3 / 25 étkezés megtervezve · 2 különböző étel`.
  6. Click `7 nap`: `4 / 35 étkezés megtervezve · 2 különböző étel` (majom again, so still 2). Click `3 nap`: `3 / 15 … · 2 …`. Click `5 nap`: back to `3 / 25 … · 2 …`.
  7. Click the `majom` chip in today's Ebéd, `Eltávolítás innen`: `3 / 25 … · 1 különböző étel` (the leftovers of majom do not count as a dish). Add `Bread` to tomorrow's Vacsora via `+`: `4 / 25 … · 1 …`.
  8. Open `Étkezések`, click `Törlés: Tízórai` (the delete button's accessible name), then `Mentés`: `4 / 20 … · 1 …`. Reload: unchanged.
  9. Layout at both widths, in ONE headless script with `playwright-core` (installed at `/private/tmp/claude-501/-Users-viktordorozsmai-dev-kifli/4b5208c0-3871-4346-bdd5-9c3699883759/scratchpad/pw`; run it with `node` from that folder; launch with `chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" })`): for `setViewportSize({width: 390, height: 844})` and `{width: 1280, height: 800}`, load the page, wait for `[data-testid=plan-summary]`, then check `document.documentElement.scrollWidth <= innerWidth`; that the summary's top is below the bottom of the `Csapat` button and above the first day card; that the `<h1>`, `Étkezések` and `Csapat` buttons are visible; that the meter is hidden at 390 and visible at 1280. Save a screenshot at each width.
  10. Stop both servers; `rm -r backend/data/scratch`.
