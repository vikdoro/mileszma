# 12. Leftovers

Status: done

Milestone 1, feature 12. Feature list: `README.md` in this folder. Builds on feature 3 (`03-meal-plan-api.md`: a leftovers entry is `{leftover: true, dish: <id>|null, servings: null, cook: null}`; `PUT /api/plan/{date}/{meal}` replaces the slot), feature 8 (`08-plan-view-and-date-range.md`: the row already renders leftovers chips `Maradék: <dish>` / `Maradék`, dashed and italic), feature 9 (`09-dish-picker-add-and-remove.md`: `DishPicker`, `DishPanel`, `Sheet`, `save()`), feature 11 (`11-not-cooking.md`: the picker foot). Wording: `docs/plan.md` glossary (Leftovers = maradék). UI reference: `prototypes/meal-plan/index.html` (the picker and its `pk-foot` buttons; the prototype has no leftovers UI, so this feature extends the picker in the same style).

## Goal

Let the user say a meal is eaten from leftovers: a leftovers entry with no dish, or naming the dish. The dish choice offers the dishes planned in the previous 7 days first (most recent first), and search reaches every other dish. A leftovers entry can sit next to fresh dishes in the same slot. Leftovers chips are shown differently from cooked dishes (already true since feature 8) and can be removed.

## Non-goals

- Any backend change. The API already stores leftovers entries.
- Servings, cook or ingredients on a leftovers entry (always `null`, never shopped).
- Linking a leftovers entry to the specific placement it came from.
- Creating a new dish from the leftovers search (no `Új étel` offer there).
- Changing the not-cooking foot text `… ekkor (házon kívül, maradék…)` (see open question in the hand-off).
- Changing suggestions: `suggest()` already counts a leftovers entry naming a dish as an appearance.

## Behavior

Tests use `today="2030-03-06"` (a Wednesday), meals Reggeli, Tízórai, Ebéd, Uzsonna, Vacsora (in that order), dishes 1 Gulyásleves, 2 Lecsó, 3 Rizs (is_side), 4 Pörkölt, 5 Palacsinta, 6 Rakott krumpli, 7 Tükörtojás, as in features 9 and 11.

### Opening the leftovers view

- The dish picker's foot gets a second button, **above** the not-cooking one, always shown (also on a not-cooking slot): `<button type="button" data-leftovers>` with accessible name exactly `leftoversLabel(team.length)`: `Maradékot eszem` (team of one) or `Maradékot eszünk` (two or more). Same `footClass` as the not-cooking button (both keep `border-t`, both ≥40px tall).
- Clicking it switches the **same dialog** (same `Sheet`, same header `<weekday>, <monthDay> · <meal>`) to the leftovers view. Nothing is saved.
- The leftovers view replaces the picker's content entirely: no `Javaslatok` group, no `Étel keresése` search, no `Összes étel` group, no foot buttons. It contains, in order:
  1. A row with `<button type="button" aria-label="Vissza">←</button>` (≥32px, `rounded-full`, gray, like `Bezárás`) and `<h2>Maradék</h2>` (`text-base font-bold`).
  2. `<button type="button" data-leftover-none>` with text exactly `Maradék, étel nélkül` (item style as picker results, `itemClass`).
  3. A search `<input type="search" aria-label="Maradék keresése" placeholder="Melyik étel maradéka?">` (same classes as the picker search).
  4. A list area (`mt-1 max-h-[40vh] overflow-y-auto`) holding the groups below.
- `Vissza` returns to the normal picker view (suggestions, search, results, foot). The picker's state (its query, suggestion page, pool) is kept; nothing is refetched. The leftovers query is not kept.
- On `sm` and up the leftovers search gets focus when the view opens (as the picker search does); not on a phone.

### The recent list

- Source: the plan around the slot that the picker already loads on opening (`GET /api/plan?start=<date-60>&end=<date+60>`, with cached slots swapped in; on failure the cached slots), i.e. the same `PlanSlot[]` the suggestions are computed from. No extra request.
- `recentDishes(plan, {date, meal}, mealIds)` (see Design) gives the dishes **placed** (`leftover: false`, `dish !== null`) in non-not-cooking slots either on the previous 7 days (`date-7 … date-1`, both ends inclusive) or on the same date in a meal that comes **before** the target meal in the meal order. Leftovers entries never count. The target slot, later meals the same day and future dates never count. Same-day slots whose meal is not in the meal order are skipped.
- Order: most recent first: date descending, then meal order descending (a meal not in the order ranks below all known meals of that day), then entry order within the slot. Each dish appears once, at its most recent appearance. Dishes not in the dish list are dropped (component filters them).
- Rendered as `<div role="group" aria-label="Az elmúlt 7 nap">` with a heading row (`headClass`) `Az elmúlt 7 nap`, then one button per dish: `<button type="button" data-leftover="<id>">` containing exactly `<span>title</span><span>reason</span>` where reason = `leftoverReason(days)`: `aznap` (0), `előző nap` (1), `<n> napja` (≥2), styled as the suggestion reason (`ml-auto pl-2 text-xs text-gray-500`). So a button's `textContent` is e.g. `Lecsóelőző nap`.
- While the plan is loading: `Betöltés…` in place of the buttons (group still shown).
- Loaded and empty, with no query: the group is replaced by `<p>` `Az elmúlt 7 napban nem volt tervezett étel.` (`px-2 py-2.5 text-sm text-gray-500`).
- Example (the tests' `HISTORY`, target Ma · Vacsora): placements 03-03 vacsora Gulyásleves, 02-27 ebed Palacsinta, 02-26 vacsora Pörkölt, 03-05 reggeli Gulyásleves, 03-05 ebed Lecsó, 03-06 ebed Rakott krumpli, 03-07 reggeli Rizs, and a leftovers entry of Tükörtojás on 03-04 → recent `[6 aznap, 2 előző nap, 1 előző nap, 5 7 napja]`; Pörkölt (8 days), Rizs (future), Tükörtojás (leftovers only) are not listed.

### Search

- Empty query (after trim): only the recent group (or its empty text). No other dishes are listed.
- Non-empty query, matched with `normalizeTitle` substring (as `matchDishes`):
  - the recent group shows only its matching dishes, in recency order; omitted entirely if none match;
  - `<div role="group" aria-label="Minden más">` with heading `Minden más` lists every other matching dish (not in the recent list), in Hungarian title order (`localeCompare(…, "hu")`, then id), same `data-leftover` buttons without a reason; omitted if none;
  - no matches at all: `Nincs ilyen mentett étel.` (same `<p>` style). No new-dish offer.
- Meal fit (`dish.meals`) and side type are ignored here: any dish can be leftovers.
- Enter in the leftovers search adds the first enabled `data-leftover` button in display order (recent, then other); if none, nothing. Enter never adds the no-dish entry.

### Disabled entries

A choice the slot already holds as a leftovers entry (cached slot): `Maradék, étel nélkül` disabled when the slot has `leftover(null)`; a `data-leftover=<id>` button disabled with a trailing `<span className="ml-auto text-green-700">✓</span>` (after the reason, if any) when the slot has `leftover(<id>)`. A placement of the same dish does not disable its leftovers.

### Adding

Clicking `Maradék, étel nélkül` or an enabled `data-leftover` button:

1. Closes the dialog at once.
2. Saves via `save()`: `PUT /api/plan/<date>/<meal>` with `withLeftover(cachedSlot, dish|null)`: existing entries kept (copied, with overrides), the new `{leftover: true, dish, servings: null, cook: null}` appended at the end, `not_cooking: false` (so it replaces a not-cooking mark).
3. On success the row shows the leftovers chip after the existing chips (`Maradék` / `Maradék: <title>`), the counter counts the slot.
4. On failure: alert `A változást nem sikerült menteni.`, the slot unchanged.
5. Everything goes through the plan API, so a reload shows the same state.

### Leftovers chips and removal

- A leftovers chip becomes `<button type="button" data-kind="leftover">` with the same look as now (dashed border, gray background, italic, gray text) plus `enabled:hover:border-gray-400 disabled:opacity-60`; disabled while the slot is saving. Text unchanged: `Maradék` / `Maradék: <title>` (`Ismeretlen étel` for an unknown id). Its `textContent` must stay exactly that text (feature 8 test).
- Clicking it opens the `Sheet` (same header) with a leftovers panel: `<h2>` (`text-lg font-bold`, as `DishPanel`) with the chip text (`Maradék` or `Maradék: <title>`), and the `Eltávolítás innen` button styled as in `DishPanel`. No `Étel szerkesztése` link.
- `Eltávolítás innen` closes the dialog and saves `withoutLeftover(cachedSlot, dish|null)`: only the leftovers entry with that dish value is removed (`null` matches only `null`); placements and other leftovers entries stay. An empty result removes the slot (existing `put()` behaviour).

### Layout

Works from 390px (bottom sheet) to desktop (centred modal, `sm:max-w-md`), no horizontal scroll; long titles wrap (`Title` component). Both foot buttons ≥40px tall.

## Design

### `frontend/src/lib/picker.ts` (stubs in place; they throw)

```ts
export const LEFTOVER_DAYS = 7;
export interface RecentDish { dish: number; days: number } // days before the target date; 0 = earlier meal same day

export function leftoversLabel(teamSize: number): string;
// teamSize >= 2 ? "Maradékot eszünk" : "Maradékot eszem"

export function withLeftover(slot: PlanSlot | undefined, dish: number | null): PlanSlotIn;
// copies entries; appends {leftover:true, dish, servings:null, cook:null} unless an identical leftovers entry
// (leftover && e.dish === dish) exists; not_cooking: false. Never mutates the input.

export function withoutLeftover(slot: PlanSlot | undefined, dish: number | null): PlanSlotIn;
// copies entries minus those with leftover && e.dish === dish; not_cooking: false.

export function recentDishes(plan: PlanSlot[], target: { date: string; meal: string }, mealOrder: string[], days = LEFTOVER_DAYS): RecentDish[];
// as in Behavior › The recent list. Use diffDays from lib/dates.

export function leftoverReason(days: number): string;
// 0 → "aznap", 1 → "előző nap", n → `${n} napja`
```

### `frontend/src/components/plan/DishPicker.tsx`

- New props: `mealOrder: string[]` (meal ids in order), `leftoversLabel: string`, `onLeftover: (dish: number | null) => void`.
- Keep the loaded plan in state (`const [plan, setPlan] = useState<PlanSlot[] | null>(null)`: `withCache(history, cache)` on success, `[...cache.values()]` on failure) and derive `pool` from it once (it must stay fixed while the picker is open: compute it in the same effect, or `useMemo` on `plan` only).
- `const [view, setView] = useState<"dishes" | "leftovers">("dishes")`. In `"leftovers"` render `<LeftoverPicker …/>` instead of everything else.
- Add the `data-leftovers` foot button above the not-cooking one.

Decision: a view inside the same picker rather than a separate entry point on the row, so the row keeps a single `+` (as in the prototype) and the foot holds the "not a fresh dish" actions together.

### `frontend/src/components/plan/LeftoverPicker.tsx` (new)

```ts
export function LeftoverPicker(props: {
  date: string; meal: SettingItem; mealOrder: string[];
  dishes: RecipeSummary[]; plan: PlanSlot[] | null; slot: PlanSlot | undefined;
  onChoose: (dish: number | null) => void; onBack: () => void;
}): JSX.Element
```

Pure rendering of the view described above; `recentDishes` memoised on `plan`.

### `frontend/src/components/plan/DishPanel.tsx`

Add `export function LeftoverPanel({ title, onRemove }: { title: string; onRemove: () => void })`: the `<h2>` and the `Eltávolítás innen` button (share the button markup with `DishPanel`).

### `frontend/src/pages/PlanPage.tsx`

- `Sheet` union gains `{ kind: "leftover"; date: string; meal: SettingItem; dish: number | null }`.
- `EntryChip` gets `onOpenLeftover: (dish: number | null) => void` and renders the leftovers chip as the button above; `DayCard` gets `onOpenLeftover(date, meal, dish)` → `setSheet({ kind: "leftover", … })`.
- `addLeftover = (sh, dish) => { setSheet(null); void save(sh.date, sh.meal.id, withLeftover(slots.get(key), dish)); }`, `removeLeftover` likewise with `withoutLeftover`.
- Pass `mealOrder={meals.map((m) => m.id)}`, `leftoversLabel={leftoversLabel(team.length)}`, `onLeftover={(d) => addLeftover(sheet, d)}` to `DishPicker`; render `LeftoverPanel` with the chip text for `kind: "leftover"`. Extract the chip text into one helper (`leftoverText(dish, dishes)`) used by both chip and panel.

### Strings (new)

`Maradékot eszem`, `Maradékot eszünk`, `Maradék` (heading), `Vissza`, `Maradék, étel nélkül`, `Maradék keresése`, `Melyik étel maradéka?`, `Az elmúlt 7 nap`, `Az elmúlt 7 napban nem volt tervezett étel.`, `aznap`, `előző nap`, `<n> napja`. Reused: `Minden más`, `Nincs ilyen mentett étel.`, `Eltávolítás innen`, `Betöltés…`.

## Test plan

- `frontend/src/lib/picker.test.ts` (+11 tests, 25 total): `leftoversLabel` (1, 2, 5); `withLeftover` (empty/missing slot, append keeping overrides without mutating, no duplicate but allowed next to a placement and next to a different leftovers entry, clears not cooking); `withoutLeftover` (removes only that dish value, `null` distinct; empties; no-op); `recentDishes` (ordering over days and same-day earlier meals, 7-day edge in / 8 out, dedupe, entry order; exclusions: target slot, later same-day meals, future, leftovers entries, not-cooking slots, breakfast target; unknown same-day meal skipped; custom window); `leftoverReason`.
- `frontend/src/pages/PlanPage.leftovers.test.tsx` (new, 12 tests), in-memory backend as in feature 11:
  - opening: foot button `Maradékot eszem` with `data-leftovers` next to the not-cooking one; the view has heading `Maradék`, `Maradék, étel nélkül` (`data-leftover-none`), searchbox `Maradék keresése`, none of the picker parts; `Vissza` returns; no PUT. Team of two: `Maradékot eszünk`.
  - adding without a dish: body `{not_cooking:false, entries:[leftover(null)]}`, chip `Maradék`, `1/5`, survives remount.
  - recent list with `HISTORY`: ids `[6,2,1,5]`, texts `Rakott krumpliaznap`, `Lecsóelőző nap`, `Gulyásleveselőző nap`, `Palacsinta7 napja`; no `Minden más` group without a query; choosing Lecsó → body `[leftover(2)]`, chip `Maradék: Lecsó`, survives remount.
  - search: `a` → recent `[6,1,5]`, other `[7]`; `PÖRK` → no recent group, other `[4]`; `zzz` → `Nincs ilyen mentett étel.`, no `[data-new-dish]`; `pörk` + Enter → body `[leftover(4)]`, chip `Maradék: Pörkölt`.
  - nothing recent (only a placement 14 days back): `Az elmúlt 7 napban nem volt tervezett étel.`; `lecs` finds 2 under `Minden más`.
  - next to a fresh dish: slot `[place(1,{servings:6})]` + no-dish leftovers → body keeps the placement first; chips `Gulyásleves` and `Maradék`, `1/5`, survive remount.
  - disabled: slot holding `leftover(null)`, `leftover(2)`, `place(6)` → `Maradék, étel nélkül` and `data-leftover=2` disabled (with `✓`), 6 and 1 enabled.
  - not-cooking slot: adding leftovers sends `{not_cooking:false, entries:[leftover(null)]}`, label gone.
  - PUT failure: alert, no chip, `0/5`.
  - removing: chip `Maradék: Lecsó` is a button, opens dialog `szerda, márc. 6. · Ebéd` with heading `Maradék: Lecsó`; `Eltávolítás innen` → body `[place(1), leftover(null)]`, survives remount. Removing the only `Maradék` → body `{entries: []}`, `0/5`.
- `frontend/src/pages/PlanPage.picker.test.tsx` (1 test rewritten, 21 total): "closes with Bezárás without saving; a leftovers chip does not open the dish panel": clicking `Maradék: Lecsó` opens a dialog without `Étel szerkesztése`, closing it and the dish panel saves nothing.
- Feature 8 test "shows leftovers differently from cooked dishes" and feature 11 tests stay unchanged and must pass.
- Current run: **24 tests fail** for the missing implementation (11 in `picker.test.ts` with `not implemented`; 12 in `PlanPage.leftovers.test.tsx` unable to find `Maradékot eszem`/`Maradékot eszünk` or, for the two removal tests, a `BUTTON`/dialog; 1 in `PlanPage.picker.test.tsx` unable to find the dialog); 179 pass; **203 tests in 16 files**. `npx tsc -b` is clean.

## Acceptance criteria

- [ ] `cd frontend && npx vitest run` passes: **203 tests in 16 files**, with no test file edited.
- [ ] `cd frontend && npx tsc -b` and `npm run build` pass.
- [ ] No backend file changed.
- [ ] Manual, on a copy of the real database (dishes 1 `Bread` and 2 `majom`, default meals, team of one `Én`, no plan slots). Run from the repo root. First check the ports are free: `lsof -nP -iTCP:8772 -sTCP:LISTEN` and `lsof -nP -iTCP:5187 -sTCP:LISTEN` print nothing (8000 is held by an unrelated process; pick others if busy).
  1. `mkdir -p backend/data/scratch && cp backend/data/app.db backend/data/scratch/kifli-leftovers.db`
  2. `cd backend && KIFLI_APP_DB=data/scratch/kifli-leftovers.db uv run uvicorn app.main:app --host 127.0.0.1 --port 8772`
  3. Another terminal: `cd frontend && KIFLI_API_PROXY=http://127.0.0.1:8772 npx vite --host 127.0.0.1 --port 5187 --strictPort`
  4. Seed history (macOS `date`): `Y=$(date -v-1d +%F); O=$(date -v-10d +%F); curl -s -X PUT -H 'content-type: application/json' -d '{"not_cooking":false,"entries":[{"leftover":false,"dish":1,"servings":null,"cook":null}]}' http://127.0.0.1:8772/api/plan/$Y/ebed; curl -s -X PUT -H 'content-type: application/json' -d '{"not_cooking":false,"entries":[{"leftover":false,"dish":2,"servings":null,"cook":null}]}' http://127.0.0.1:8772/api/plan/$O/vacsora` (Bread yesterday, majom 10 days ago).
  5. Open `http://127.0.0.1:5187/` at 390×844. Open today's Vacsora picker (console: `document.querySelector('[aria-label^="Vacsora, "][aria-label$="étel hozzáadása"]').click()`). The foot shows `Maradékot eszem` above `Nem főzök ekkor (házon kívül, maradék…)`. Click it (`document.querySelector('[data-leftovers]').click()`): heading `Maradék`, `Maradék, étel nélkül`, the `Az elmúlt 7 nap` group lists only `Bread` with `előző nap`; `document.documentElement.scrollWidth <= 390`.
  6. Type `maj` in `Maradék keresése`: `Minden más` lists `majom`; the recent group is gone. Clear it, click `Bread` (`document.querySelector('[data-leftover="1"]').click()`): the dialog closes, today's Vacsora shows the dashed `Maradék: Bread` chip, counter `1/5`.
  7. Open today's Vacsora picker again and click `majom` in `Összes étel` (`document.querySelector('[data-result="2"]').click()`): the row shows `Maradék: Bread` and the `majom` chip side by side. `curl -s "http://127.0.0.1:8772/api/plan?start=$(date +%F)&end=$(date +%F)"` shows vacsora entries `[{leftover:true,dish:1,…},{leftover:false,dish:2,…}]`.
  8. Today's Reggeli: picker → `Maradékot eszem` → `Maradék, étel nélkül`: the row shows `Maradék`. Reload: steps 6–8 state unchanged.
  9. Click the `Maradék: Bread` chip: a sheet with heading `Maradék: Bread` and `Eltávolítás innen`; click it: only the `majom` chip remains. Reload: unchanged.
  10. Desktop: with the headless playwright-core script at `/private/tmp/claude-501/-Users-viktordorozsmai-dev-kifli/4b5208c0-3871-4346-bdd5-9c3699883759/scratchpad/pw` (`page.setViewportSize({width: 1280, height: 800})`), open a picker, click `[data-leftovers]` and screenshot: the leftovers view sits in the centred modal, search focused.
  11. Stop both servers; `rm backend/data/scratch/kifli-leftovers.db`.
