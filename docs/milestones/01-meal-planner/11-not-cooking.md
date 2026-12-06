# 11. Not cooking

Status: done

Milestone 1, feature 11. Feature list: `README.md` in this folder. Builds on feature 3 (`03-meal-plan-api.md`: `PUT /api/plan/{date}/{meal}` replaces a slot), feature 8 (`08-plan-view-and-date-range.md`: the row already shows a not-cooking label) and feature 9 (`09-dish-picker-add-and-remove.md`: `DishPicker`, `Sheet`, `save()` in `PlanPage`). Wording: `docs/plan.md` glossary. UI reference: `prototypes/meal-plan/index.html` (`openPicker`, the `pk-foot` buttons `data-skip` / `data-unskip`).

## Goal

Let the user mark a meal slot as handled without cooking (eating out, skipping) and take that back. Following the prototype, the action lives at the foot of the slot's dish picker: `Nem főzök ekkor (házon kívül, maradék…)` on a slot that is not marked, `Mégis tervezek ide` on one that is. A marked row shows `Nem főzök` (team of one) or `Nem főzünk` (two or more), counts as planned in the day's counter, and keeps its `+` so the picker can be reopened.

## Non-goals

- Any backend change. `PUT /api/plan/{date}/{meal}` with `{"not_cooking": true, "entries": []}` already stores a not-cooking slot; `{"not_cooking": false, "entries": []}` removes the slot.
- A confirmation or undo when marking a slot that holds dishes (see Behavior; open question in the hand-off).
- A note or reason on the mark ("házon kívül", "maradék" are only hint text).
- Any change to the dish panel, the new-dish offer, suggestions or the dish search.
- Leftovers entries (feature 12).

## Behavior

"Today" and fixtures are as in feature 9: tests use `today="2030-03-06"`, meals Reggeli, Tízórai, Ebéd, Uzsonna, Vacsora, dishes 1–7.

### The row

- Every row has its `+` add button, a not-cooking row too (feature 9 hid it there). Same accessible name `<meal>, <monthDay>: étel hozzáadása`, same disabling while the slot is saving. So a range of five days with five meals always has 25 add buttons.
- A not-cooking row shows the label `notCookingLabel(team.length)`: `Nem főzök` for one member, `Nem főzünk` for two or more (feature 8 styling, unchanged), and no chips. The counter counts it as planned (unchanged).

### The picker foot

The picker for slot `{date, meal}` ends, below the `Összes étel` group (outside its scroll area), with exactly one foot button. Which one depends on the cached slot (`cachedSlots.get(<date>|<meal>)?.not_cooking`):

- **Not marked** (no slot, or a slot with entries): `<button type="button" data-not-cooking>` with accessible name exactly `<label> ekkor (házon kívül, maradék…)`, where `<label>` is `Nem főzök` / `Nem főzünk` by team size. Markup: the text `<label> ekkor` then a space then `<span class="text-gray-400">(házon kívül, maradék…)</span>` (the hint is muted, as in the prototype's `.mute`).
- **Marked**: `<button type="button" data-cooking>` with the text `Mégis tervezek ide`.
- Style (prototype `.pk-foot`): full width, left-aligned, `text-sm text-gray-500 hover:text-gray-900`, `mt-1.5 border-t border-gray-200 px-2 pb-1 pt-2.5`, at least 40px tall, wraps on a 390px phone with no horizontal scroll.
- Everything else in the picker stays as in features 9 and 10 (suggestions, search, results, new-dish offer, Enter). Enter never triggers the foot button.

### Marking

Clicking `data-not-cooking`:

1. Close the picker at once.
2. Save the slot with the feature-9 `save()` path: `PUT /api/plan/<date>/<meal>` with exactly `{"not_cooking": true, "entries": []}` (`notCookingSlot(true)`). The slot is marked saving meanwhile (its `+` and chips disabled).
3. On success the cache takes the returned slot: the row shows the label and no chips; the counter counts it.
4. A slot that held dishes and/or leftovers entries loses them: the mark replaces the whole slot (as in the prototype's `setSkip`). No confirmation.
5. On failure: the alert `A változást nem sikerült menteni.` (feature 9), the slot is unchanged, the picker stays closed.

### Unmarking

Clicking `data-cooking`: same as marking but the body is exactly `{"not_cooking": false, "entries": []}` (`notCookingSlot(false)`). The backend removes the slot; the cache drops it (existing `put()` already does this for an empty saved slot); the row is empty again and the counter no longer counts it.

### Choosing a dish on a marked slot

Unchanged code path, now reachable: choosing a dish (or creating one, feature 10) in a not-cooking slot's picker saves `withPlacement(slot, id)`, which is `{ not_cooking: false, entries: [<placement>] }`. The label goes, the chip shows.

### Persistence

Everything goes through the plan API, so a reload shows the same state; no extra request is needed.

## Design

### `frontend/src/lib/picker.ts` (stubs in place; they throw)

```ts
export function notCookingLabel(teamSize: number): string;
// teamSize >= 2 ? "Nem főzünk" : "Nem főzök"

export function notCookingSlot(on: boolean): PlanSlotIn;
// { not_cooking: on, entries: [] } — a new object (and a new array) on every call
```

Replace the stubs' bodies; keep the signatures.

### `frontend/src/pages/PlanPage.tsx`

- `DayCard`: drop the `!slot?.not_cooking &&` guard around the `+` button; use `notCookingLabel(team.length)` for the row label instead of the inline ternary.
- New `setNotCooking = (sh: Sheet, on: boolean) => { setSheet(null); void save(sh.date, sh.meal.id, notCookingSlot(on)); }`.
- Pass to `DishPicker`: `notCookingLabel={notCookingLabel(team.length)}` and `onNotCooking={(on) => setNotCooking(sheet, on)}`.

### `frontend/src/components/plan/DishPicker.tsx`

- New props `notCookingLabel: string` and `onNotCooking: (on: boolean) => void`.
- `const notCooking = !!cachedSlots.get(slotKey(date, meal.id))?.not_cooking;`
- Render the foot button after the `Összes étel` group as specified: `notCooking ? <button data-cooking onClick={() => onNotCooking(false)}>Mégis tervezek ide</button> : <button data-not-cooking onClick={() => onNotCooking(true)}>{`${notCookingLabel} ekkor`} <span …>(házon kívül, maradék…)</span></button>`.

Decision: the foot reads the state from the cache the picker already gets (no new prop for the slot), so it is always the freshest saved state.

### Strings (new in this feature)

`Nem főzök ekkor`, `Nem főzünk ekkor`, `(házon kívül, maradék…)`, `Mégis tervezek ide`. (`Nem főzök`, `Nem főzünk` exist since feature 8.)

## Test plan

- `frontend/src/lib/picker.test.ts` (+2 tests, 14 total): `notCookingLabel` for 1, 2, 5; `notCookingSlot(true|false)` exact bodies and a fresh object each call.
- `frontend/src/pages/PlanPage.notCooking.test.tsx` (new, 7 tests), in-memory plan backend (`team`, `putFails`, `holdPut` options):
  - marking an empty slot (Ma, Vacsora; team of one): no `Mégis tervezek ide`, the foot has `data-not-cooking` and name `Nem főzök ekkor (házon kívül, maradék…)`; after click: dialog closed, label `Nem főzök`, no chips, `1/5`, exact PUT body, `+` still there and enabled; after remount still labelled, one PUT in total;
  - team of two (Holnap, Ebéd): `Nem főzünk ekkor (…)` only, label `Nem főzünk`;
  - marking a slot with dishes and a leftover replaces them (no chips, no leftover chip, `1/5`, body `{not_cooking: true, entries: []}`);
  - `+` disabled while the PUT is pending, enabled again after;
  - PUT failure: alert `A változást nem sikerült menteni.`, no dialog, no label, `0/5`;
  - unmarking: a not-cooking slot's picker has search and `Összes étel`, `Mégis tervezek ide` with `data-cooking` and no mark button; click → body `{not_cooking: false, entries: []}`, `0/5`, no label, still empty after remount;
  - choosing Lecsó (2) in a not-cooking slot (team of two): chip `Lecsó`, no `Nem főzünk`, `1/5`, body `{not_cooking: false, entries: [place(2)]}`.
- `frontend/src/pages/PlanPage.picker.test.tsx` (1 test rewritten, 21 total): "every row … has an add button …, a not-cooking row too": the Vacsora row of a not-cooking slot has `Vacsora, márc. 6.: étel hozzáadása`, 25 add buttons in total (was 24, none on that row).
- `PlanPage.test.tsx` "labels a not-cooking slot by team size" (feature 8) stays as is and must keep passing.
- Current run: **10 tests fail** for the missing implementation (2 in `picker.test.ts` with `not implemented`, 7 in `PlanPage.notCooking.test.tsx` and 1 in `PlanPage.picker.test.tsx`, all unable to find the foot button or the not-cooking row's `+`); 170 pass; 180 in 15 files. `npx tsc -b` is clean.

## Acceptance criteria

- [ ] `cd frontend && npx vitest run` passes: **180 tests in 15 files**, with no test file edited.
- [ ] `cd frontend && npm run build` passes.
- [ ] No backend file changed.
- [ ] Manual, on a copy of the real database (dishes 1 `Bread` and 2 `majom`, default meals, team of one `Én`, no plan slots). Run from the repo root. First check the ports are free: `lsof -nP -iTCP:8771 -sTCP:LISTEN` and `lsof -nP -iTCP:5186 -sTCP:LISTEN` print nothing (8000 is taken by an unrelated process; pick other ports if busy).
  1. `mkdir -p backend/data/scratch && cp backend/data/app.db backend/data/scratch/kifli-notcooking.db`
  2. `cd backend && KIFLI_APP_DB=data/scratch/kifli-notcooking.db uv run uvicorn app.main:app --host 127.0.0.1 --port 8771`
  3. Another terminal: `cd frontend && KIFLI_API_PROXY=http://127.0.0.1:8771 npx vite --host 127.0.0.1 --port 5186 --strictPort`
  4. Open `http://127.0.0.1:5186/` at 390×844. Open today's Vacsora picker (console: `document.querySelector('[aria-label^="Vacsora, "][aria-label$="étel hozzáadása"]').click()`). The foot reads `Nem főzök ekkor (házon kívül, maradék…)`, the hint muted; no horizontal scroll (`document.documentElement.scrollWidth <= 390`).
  5. Click it (console: `document.querySelector('[data-not-cooking]').click()`): the picker closes, today's Vacsora row shows `Nem főzök` and still has its `+`, the counter reads `1/5`. `curl -s 'http://127.0.0.1:8771/api/plan?start=<today>&end=<today>'` shows `"meal":"vacsora","not_cooking":true,"entries":[]`. Reload: unchanged.
  6. Place `Bread` in today's Ebéd (picker, click `Bread`), then open the same Ebéd picker and click the foot (`[data-not-cooking]`): the `Bread` chip is replaced by `Nem főzök`; the counter stays `2/5`.
  7. Open today's Vacsora picker again: the foot reads `Mégis tervezek ide` (`[data-cooking]`). Click it: the Vacsora row is empty, the counter `1/5` (only Ebéd, still marked from step 6, counts), and the GET from step 5 no longer lists `vacsora`. Reload: unchanged.
  8. Open today's Ebéd picker (marked in step 6) and click `majom` (`document.querySelector('[data-result="2"]').click()`): the label goes and the `majom` chip shows.
  9. Add a second member: `curl -s -X PUT -H 'content-type: application/json' -d '[{"id":"me","name":"Én"},{"name":"Anna"}]' http://127.0.0.1:8771/api/settings/team`, then reload and open tomorrow's Reggeli picker: the foot reads `Nem főzünk ekkor (házon kívül, maradék…)`. Click it: the row shows `Nem főzünk`.
  10. At 1280×800, open any picker: the foot sits under the results in the centred modal.
  11. Stop both servers; `rm backend/data/scratch/kifli-notcooking.db`.
