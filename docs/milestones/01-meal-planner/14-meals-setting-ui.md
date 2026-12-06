# Meals setting UI

Status: done

Milestone 1, feature 14. Plan: `docs/plan.md` (Meals setting). Feature list: `docs/milestones/01-meal-planner/README.md`. Builds on feature 1 (`01-meals-and-team-settings-api.md`: `PUT /api/settings/meals`), feature 4 (`04-removing-meals-and-team-members-safely.md`: the 409 `meal_in_use`) and feature 8 (`08-plan-view-and-date-range.md`: the plan view). UI reference: the `Étkezések` sheet in `prototypes/meal-plan/index.html` (`openEditor('meals')`).

## Goal

From the plan page, open a sheet that edits the meals list: rename, add, remove and reorder. Saving sends the whole list to `PUT /api/settings/meals` and the plan view's rows follow at once. When a removed meal is still planned on today or a later day, the sheet says so, names the dates, and puts the meal back.

## Non-goals

- Team setting UI (feature 15). Don't build a generic list editor for both lists now; feature 15 may extract one later.
- The prototype's "Alapértelmezett (5)" reset button.
- Drag-and-drop reordering. Reordering is by buttons only, which works the same with touch, mouse and keyboard.
- Checking in the client whether a meal is in use. The server decides (409); the client only shows the result.
- Saving on every keystroke, as the prototype does. The sheet edits a draft and saves it with one PUT (see Design).
- Any backend change.

## Behavior

### Entry point

- The plan page header shows a button **`Étkezések (<n>)`**, `n` = number of meals, once the meals have loaded (not rendered before). It sits right after the range bar, in the same wrapping row as the prototype's `#mealsBtn`. At least 40px high (`min-h-10`).
- Clicking it opens the meals sheet. The button's count follows the saved list.

### The sheet

- A dialog (the existing `Sheet`: bottom sheet on a phone, centred modal from `sm` up) with accessible name **`Étkezések`**, a visible heading (`<h2>`) `Étkezések`, a `Bezárás` (×) button and, under the heading, the muted line `Hányszor eszel egy nap, és hogy hívod őket.`
- It starts from a **draft**: a copy of the current meals, in order. Nothing is saved until `Mentés`.
- One row per draft meal, in order. Each row (n = 1-based position, `<label>` = the trimmed name, or `<n>. étkezés` when that's empty):
  - a text input, `aria-label` `Étkezés neve (<n>.)`, placeholder `Új étkezés`, `maxLength={100}`, value = the name as typed;
  - `↑` button, `aria-label` `Feljebb: <label>`, disabled on the first row; swaps with the row above;
  - `↓` button, `aria-label` `Lejjebb: <label>`, disabled on the last row; swaps with the row below;
  - `×` button, `aria-label` `Törlés: <label>`, disabled when the draft has only one meal; removes the row from the draft.
  - Every button is at least 40×40px; the input is at least 40px high and takes the rest of the row (`min-w-0 flex-1`). At 390px the row fits without horizontal scroll.
  - Under a row restored after a 409 (below), its reason as small text (not `role="alert"`): `blockedText(dates)`. It stays until the next save attempt or until the row is removed again.
- Under the rows, a button **`+ Új étkezés`**: appends an empty row (new meal, no id) and focuses its input.
- Footer: **`Mégse`** (closes, drops the draft) and the primary **`Mentés`**. While a save is in flight, `Mentés` is disabled and reads `Mentés…`. All at least 40px high. Avoid two `ml-auto` elements in a row (one spacer before the two buttons is enough).
- `Bezárás`, `Escape` and a click on the backdrop close the sheet like `Mégse`. Reopening starts a fresh draft from the current meals.
- Messages appear in one `role="alert"` paragraph inside the sheet (above the footer), one at a time; a new save attempt clears the previous one.

### Saving (`Mentés`)

1. If any name is empty after trimming: show `Minden étkezésnek kell név.` and send nothing.
2. Otherwise `PUT /api/settings/meals` with `toBody(draft)`: the draft order, `{ id, name }` per meal, `id` = the existing id for a kept meal and `null` for a new one, names trimmed. Meals left out of the body are the removed ones (feature 1 semantics).
3. **200**: set the page's meals to the response, close the sheet. The plan view re-renders at once: renamed and reordered rows, a new row on every day for an added meal, a removed meal's row gone from every day (its cached slots stay in memory but aren't shown, since rows come from `meals`). If the save removed at least one meal, also reload the dishes (`api.listRecipes()`): the server has dropped the removed meal from every dish's `meals` (feature 4), and the picker's filtering uses those lists. A failed reload is ignored (the old map stays).
4. **409 with `detail.code === "meal_in_use"`**: nothing was saved. The sheet stays open with the alert `Nem mentettem: a tervben használt étkezést nem lehet törölni.` Each blocked meal is put back in the draft (`restoreBlocked`) with its stored name and the reason under its row. The rest of the draft (renames, moves, other removals, additions) stays as the user left it, so a second `Mentés` saves everything else.
5. **Any other error** (other status, other 409 code, network): the sheet stays open with the draft unchanged and the alert `Az étkezéseket nem sikerült menteni.` The plan doesn't change.

Closing the sheet while a save is in flight is allowed; the result still updates the meals (and dishes) when it arrives, but no message is shown.

### Unchanged

- Slot sheets (picker, dish panel, leftover panel) behave as before. The plan rows and `x/n` counters use the meals list, which is now replaceable.

## Design

### `frontend/src/api/types.ts` (done, part of the stubs)

```ts
export interface SettingItemIn { id: string | null; name: string }
```

### `frontend/src/api/client.ts`

```ts
saveMeals: (items: SettingItemIn[]) => request<SettingItem[]>("PUT", "/settings/meals", items),
```

`request` already throws `ApiError(status, detail)`; for a 409, `detail` is the object `{ code, items }`.

### `frontend/src/lib/mealsDraft.ts` (stub exists; every function throws)

Pure functions, unit-tested; none mutates its input.

```ts
interface DraftMeal { key: string; id: string | null; name: string }
interface BlockedMeal { id: string; name: string; dates: string[] }
const NAME_REQUIRED = "Minden étkezésnek kell név.";

draftFrom(meals: SettingItem[]): DraftMeal[]            // key = id
addMeal(draft): DraftMeal[]                              // appends { key: "new-<n>", id: null, name: "" }; key unique (module counter)
removeMeal(draft, index): DraftMeal[]
moveMeal(draft, index, delta: -1 | 1): DraftMeal[]       // swap with neighbour; no-op past an end
toBody(draft): SettingItemIn[]                           // { id, name: name.trim() }
draftError(draft): string | null                         // NAME_REQUIRED if any trimmed name is empty
blockedMeals(err: unknown): BlockedMeal[] | null         // err instanceof ApiError && status 409 && detail.code === "meal_in_use" → detail.items; else null
restoreBlocked(draft, original: SettingItem[], blocked): DraftMeal[]
blockedText(dates: string[]): string
```

- `restoreBlocked`: for each blocked meal, in `original` order, skip it if its id is already in the draft; otherwise insert `{ key: id, id, name: blocked.name }` at `min(its index in original, current draft length)`. Example: original `[reggeli, tizorai, ebed, uzsonna, vacsora]`, draft `[ebed, uzsonna, reggeli]`, blocked `tizorai`, `vacsora` → `[ebed, tizorai, uzsonna, reggeli, vacsora]`. Simple and deterministic; the user can move it afterwards.
- `blockedText`: dates formatted with `dayInfo(date, date).monthDay` from `lib/dates.ts` (e.g. `márc. 6.`), joined with `, `: `Nem törölhető, mert be van tervezve: márc. 6., márc. 9.` At most three dates; with more, `… márc. 8. és még <k> napon.` (k = the rest).

Why a draft and one PUT, not live saving like the prototype: the API replaces the whole list, a removal can be refused (409) for the whole request, and a half-typed name shouldn't rename every day's row on each keystroke.

### `frontend/src/components/plan/Sheet.tsx`

Add an optional `title?: string`. When given, the dialog's `aria-label` is `title` and the header shows `<h2 className="… text-[17px] font-bold text-gray-900">{title}</h2>` instead of the weekday line. `weekday` and `rest` become optional; existing call sites don't change.

### `frontend/src/components/plan/MealsEditor.tsx` (new)

```ts
export function MealsEditor(props: {
  meals: SettingItem[];
  onSaved: (saved: SettingItem[], removedAny: boolean) => void; // PlanPage closes the sheet in here
  onCancel: () => void;
}): JSX.Element
```

Holds the draft, the message, the per-row reasons (`Map<id, string>`) and the saving flag. Calls `api.saveMeals` itself and uses the `mealsDraft` helpers. `removedAny` = some id of `meals` is absent from the saved list. Rendered as the child of `<Sheet title="Étkezések" onClose={…}>`.

### `frontend/src/pages/PlanPage.tsx`

- Extend the local `Sheet` union with `{ kind: "meals" }`. The existing `ready && sheet` block renders `<Sheet title="Étkezések">` + `MealsEditor` for it and the day/meal header for the other kinds (their `dayInfo(sheet.date…)` calls move inside the non-meals branch).
- Header: wrap `RangeBar` and the new `Étkezések (<n>)` button in one `flex flex-wrap items-center gap-2` container (or put the button inside `RangeBar`'s row via a prop); render the button only when `meals !== null`. Style like the `Mától` pill but `min-h-10`.
- `onSaved`: `setMeals(saved)`, `setSheet(null)`, and if `removedAny`, `api.listRecipes().then(d => setDishes(new Map(d.map(r => [r.id, r]))), () => {})`.

## Test plan

All in `frontend/` (vitest + Testing Library), `TODAY = 2030-03-06`, fixed far dates.

- `src/lib/mealsDraft.test.ts` (new, 14 tests): `draftFrom`; `addMeal` (empty, unique keys, no mutation); `removeMeal`; `moveMeal` (both directions, no-op at ends, no mutation); `toBody` (ids, null, trimming); `draftError` (valid, empty, spaces, exact message); `blockedMeals` (409 meal_in_use → items; 409 cook_in_use, 422, 500, TypeError → null); `restoreBlocked` (the example above; already present → unchanged); `blockedText` (two dates, one date in December, five dates → three + `és még 2 napon.`).
- `src/pages/PlanPage.meals.test.tsx` (new, 7 tests) with an in-memory backend that applies feature 1/4 rules (assigns `m_<n>` ids, 409 `meal_in_use` when a removed meal has a slot on `TODAY` or later, `GET /api/plan` hides slots of unknown meals):
  1. Header button `Étkezések (5)` opens dialog `Étkezések` with a heading, five inputs in order, first `Feljebb` and last `Lejjebb` disabled; `Mégse` drops an edited draft; `Escape` closes; no PUT.
  2. Rename + move up → exact PUT body, sheet closes, every one of the five day cards shows the new rows, dishes not reloaded; after unmount + new render the order is kept.
  3. `+ Új étkezés` → empty focused input `Étkezés neve (6.)`; saved as `{id: null, name: "Éjféli nasi"}` (trimmed); every card has 6 rows, counter `0/6`, button `Étkezések (6)`.
  4. Remove `Tízórai` (used only on a past day) → rows gone from every card, `Étkezések (4)`, `GET /api/recipes` called a second time.
  5. Remove `Ebéd` (planned today and 2030-03-09) + rename `Reggeli` → alert `Nem mentettem: …`, sheet open, `Ebéd` back at position 3 with `Nem törölhető, mert be van tervezve: márc. 6., márc. 9.`, rename kept in the draft, plan unchanged (`1/5` today); second `Mentés` sends the full list with `ebed` and the plan shows `Reggel`.
  6. A whitespace-only name → `Minden étkezésnek kell név.`, no PUT; after removing four meals the last `Törlés` is disabled.
  7. PUT 500 → `Az étkezéseket nem sikerült menteni.`, draft kept, `Mentés` enabled, plan unchanged.

Run before implementation: `npx vitest run` → 21 failed (14 `not implemented` in `mealsDraft.test.ts`, 7 `Unable to find … button "Étkezések (5)"` in `PlanPage.meals.test.tsx`), 220 passed; 241 tests in 19 files. `npx tsc -b` passes.

## Acceptance criteria

- [ ] `cd frontend && npx vitest run` passes: **241 tests in 19 files**, with no test file edited.
- [ ] `cd frontend && npx tsc -b && npm run build` passes.
- [ ] No backend file changed.
- [ ] Manual, on a copy of the real database (dishes 1 `Bread` and 2 `majom`, default meals `reggeli … vacsora`, team of one `Én`, no plan slots). Run from the repo root. Check the ports are free first: `lsof -nP -iTCP:8774 -sTCP:LISTEN` and `lsof -nP -iTCP:5189 -sTCP:LISTEN` print nothing (8000 is taken by an unrelated process; pick others if busy). `<today>` = today's ISO date.
  1. `mkdir -p backend/data/scratch && cp backend/data/app.db backend/data/scratch/kifli-meals.db`
  2. `cd backend && KIFLI_APP_DB=data/scratch/kifli-meals.db uv run uvicorn app.main:app --host 127.0.0.1 --port 8774`
  3. Another terminal: `cd frontend && KIFLI_API_PROXY=http://127.0.0.1:8774 npx vite --host 127.0.0.1 --port 5189 --strictPort`
  4. Plan a dish today in Ebéd: `curl -s -X PUT -H 'content-type: application/json' -d '{"entries":[{"dish":1}]}' http://127.0.0.1:8774/api/plan/<today>/ebed`
  5. Open `http://127.0.0.1:5189/`. The header shows `Étkezések (5)`. Open it: five rows in order. Rename `Tízórai` to `Délelőtti`, move `Vacsora` up once, add `Éjféli nasi`, `Mentés`: the sheet closes, every day card shows `Reggeli, Délelőtti, Ebéd, Vacsora, Uzsonna, Éjféli nasi`, the button reads `Étkezések (6)`. Reload: unchanged. `curl -s http://127.0.0.1:8774/api/settings/meals` shows the same order with `tizorai` renamed and a new `m_…` id.
  6. Open the sheet, remove `Ebéd`, `Mentés`: the alert `Nem mentettem: a tervben használt étkezést nem lehet törölni.` shows, `Ebéd` is back in its place with `Nem törölhető, mert be van tervezve: <today's month-day>`. `Mégse`. Remove `Éjféli nasi` instead and save: its row is gone from every card, `Étkezések (5)`.
  7. Layout at both widths, in ONE headless script with `playwright-core` (installed at `/private/tmp/claude-501/-Users-viktordorozsmai-dev-kifli/4b5208c0-3871-4346-bdd5-9c3699883759/scratchpad/pw`; run it with `node` from that folder; the preview browser can't resize): for `setViewportSize({width: 390, height: 844})` and `{width: 1280, height: 800}`, load the page, click `Étkezések (5)`, then check `document.documentElement.scrollWidth <= innerWidth`, that every button and input inside `[role=dialog]` has `getBoundingClientRect().height >= 40`, that the dialog is a bottom sheet at 390 and a centred modal at 1280, and that clicking `Lejjebb: Reggeli` moves the row (input values reorder). Save a screenshot at each width.
  8. Stop both servers; `rm -r backend/data/scratch`.
