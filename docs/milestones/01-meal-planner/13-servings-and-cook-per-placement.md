# 13. Servings and cook per placement

Status: done

Milestone 1, feature 13. Feature list: `README.md` in this folder. Builds on feature 1 (`01-meals-and-team-settings-api.md`: `GET /api/settings/team`, the first person is the main user), feature 3 (`03-meal-plan-api.md`: a placement carries `servings` (int ≥ 1 or `null` = the dish default) and `cook` (team id or `null` = the main user); the backend stores `null` when the value equals the dish default or the main user), feature 8 (`08-plan-view-and-date-range.md`: the chip already renders `<small>` with `N adag · <cook>`), feature 9 (`09-dish-picker-add-and-remove.md`: `DishPanel`, `Sheet`, `save()`). Wording: `docs/plan.md`, `docs/hungarian-ui.md`. UI reference: `prototypes/meal-plan/index.html`, `openEntry()` (the `Adag` stepper, the note with `Visszaállítás`, `Ki főzi?` chips).

## Goal

In the dish panel (opened from a placement chip), let the user change the servings for this one occasion, reset them to the dish's saved default, and, when the team has two or more people, choose who cooks. Changes save at once through the plan API and stay in the panel. The chip shows only values that differ from the default: `N adag` and/or a non-main cook.

## Non-goals

- Any backend change. The API already stores, normalises and validates both overrides.
- Changing the dish's own default servings (that's the dish editor).
- Per-occasion ingredient changes (the prototype's `Hozzávalók módosítása erre az alkalomra…` button is not built).
- Servings or cook on leftovers entries (always `null`; `LeftoverPanel` is unchanged).
- Shopping or scaling quantities by servings (later milestone).

## Behavior

Tests use `today="2030-03-06"` (a Wednesday), the five default meals, dishes 1 Gulyásleves, 2 Lecsó, … all with `servings: 4` (as in features 9–12), team `ONE = [{me, Én}]` or `TWO = [{me, Én}, {p_anna, Anna}]`.

### Panel layout (top to bottom)

1. Unchanged: `<h2>` dish title, `Étel szerkesztése` link.
2. **Servings row** (only when the dish is in the dish list *and* the slot holds a placement of it): `<div className="mt-3 flex items-center gap-2">` with `<span className="text-sm text-gray-800">Adag</span>` and, pushed right, the stepper `<div role="group" aria-label="Adag" className="ml-auto inline-flex items-center overflow-hidden rounded-lg border border-gray-300">` containing, in order:
   - `<button type="button" aria-label="Kevesebb">−</button>`
   - `<span data-servings className="min-w-8 text-center font-semibold">{n}</span>` where `n = entry.servings ?? dish.servings`
   - `<button type="button" aria-label="Több">+</button>`
   Both buttons `h-10 w-10 text-lg hover:bg-green-50 disabled:opacity-40`.
3. **Note** `<p className="mt-1 text-xs text-gray-500">` (same condition as 2):
   - override (`entry.servings !== null && entry.servings !== dish.servings`): `Csak erre az alkalomra. Az ételnél mentett adag: <dish.servings>. ` followed by `<button type="button" className="text-green-700 underline disabled:opacity-40">Visszaállítás</button>` inside the same `<p>`;
   - otherwise: `Az ételnél mentett alapértelmezett adag.` and no `Visszaállítás` button.
4. **Cook choice**, only when `team.length >= 2` (and same condition as 2): `<p className="mt-3 text-sm text-gray-800">Ki főzi?</p>` then `<div role="group" aria-label="Ki főzi?" className="mt-1 flex flex-wrap gap-1.5">` with one `<button type="button" data-cook={person.id} aria-pressed={selected}>{person.name}</button>` per team member in team order, styled like the range presets: `min-h-10 rounded-full border px-3 py-1.5 text-sm font-medium`, selected `border-green-700 bg-green-700 text-white`, otherwise `border-gray-300 bg-white text-gray-800 hover:bg-gray-50`, plus `disabled:opacity-60`. The selected person is the one whose id equals `entry.cook`, or the main user (`team[0]`) when `entry.cook` is `null`, equals the main user, or names someone no longer in the team. With a team of one, neither the label nor the group is rendered.
5. Unchanged: `Eltávolítás innen`.

The panel reads the entry live from the cached slot (`slots.get(key).entries.find(e => !e.leftover && e.dish === dishId)`), so after each save it shows the server's answer.

### Changing servings

- `Több` / `Kevesebb` → `n' = stepServings(n, ±1)` (clamped to `1 … SERVINGS_MAX = 99`); `Kevesebb` is disabled at 1 and `Több` at 99.
- Saves at once, **without closing the panel**: `save(date, meal, withServings(slot, dishId, n', dish.servings))`. `n'` equal to the dish default is sent as `null`. Every other entry and field is copied unchanged; `not_cooking: false`.
- `Visszaállítás` → `withServings(slot, dishId, null, dish.servings)`.
- Example: slot `[place(1), leftover(null)]`, `Több` → PUT body `{not_cooking: false, entries: [place(1, {servings: 5}), leftover(null)]}`; the chip shows `5 adag`; reload keeps it. From `place(1, {servings: 5})`, `Kevesebb` → `place(1)`, the chip shows no note.

### Choosing the cook

- Clicking an unselected person → `save(…, withCook(slot, dishId, person.id, team[0].id))`, panel stays open. Choosing the main user sends `cook: null`.
- Clicking the selected person does nothing (no PUT).

### While saving / on failure

- While the slot is saving (`saving.has(key)`), the stepper buttons, `Visszaállítás` and the cook buttons are disabled (a second click sends nothing). `Eltávolítás innen` is unchanged (not disabled).
- On failure: the existing alert `A változást nem sikerült menteni.`; the slot (and so the panel and chip) keeps its old values.

### The chip

`EntryChip`'s `<small>` text becomes `placementNote(entry, dish?.servings, team)`, rendered only when non-empty:
- `N adag` when `entry.servings !== null` and differs from the dish's current default (shown whenever `servings !== null` if the dish is unknown);
- the cook's name when `entry.cook` is not `null`, is not the main user (`team[0].id`) and is in the team;
- both joined with ` · ` (`6 adag · Anna`); otherwise `""`.
This keeps feature 8's chip tests passing and covers data written before the dish default or the team order changed.

### Layout

390px phone (bottom sheet) to desktop (centred modal, `sm:max-w-md`): no horizontal scroll; the cook chips wrap; every control ≥ 40px tall (stepper `h-10 w-10`, cook `min-h-10`).

## Design

### `frontend/src/lib/picker.ts` (stubs in place; they throw)

```ts
export const SERVINGS_MAX = 99;

export function stepServings(current: number, delta: number): number;
// Math.min(SERVINGS_MAX, Math.max(1, current + delta))

export function withServings(slot: PlanSlot | undefined, dish: number, servings: number | null, dishDefault: number): PlanSlotIn;
// copies every entry; on the placement (!leftover) of `dish` sets servings = servings === dishDefault ? null : servings.
// No such placement → entries copied unchanged. not_cooking: false. Never mutates the input.

export function withCook(slot: PlanSlot | undefined, dish: number, cook: string, mainUser: string): PlanSlotIn;
// same, setting cook = cook === mainUser ? null : cook.

export function placementNote(entry: PlanEntry, dishServings: number | undefined, team: SettingItem[]): string;
// as in Behavior › The chip.
```

### `frontend/src/components/plan/DishPanel.tsx`

`DishPanel` gets new props:

```ts
entry: PlanEntry | undefined;   // the placement in the cached slot
team: SettingItem[];
busy: boolean;                  // the slot is saving
onServings: (servings: number | null) => void;  // the new value (null = reset); the page normalises via withServings
onCook: (cook: string) => void;
```

The stepper and cook group are local to this file (small components `ServingsStepper`, `CookChoice` are fine). `LeftoverPanel` and `RemoveButton` are unchanged.

### `frontend/src/pages/PlanPage.tsx`

- `EntryChip`: replace the inline `small` computation with `placementNote(entry, entry.dish === null ? undefined : dishes.get(entry.dish)?.servings, team)`.
- New handlers next to `remove`, which do **not** close the sheet:
  ```ts
  const setServings = (sh, dish: number, n: number | null) => {
    const d = dishes.get(dish); if (!d) return;
    void save(sh.date, sh.meal.id, withServings(slots.get(key), dish, n, d.servings));
  };
  const setCook = (sh, dish: number, cook: string) =>
    void save(sh.date, sh.meal.id, withCook(slots.get(key), dish, cook, team[0].id));
  ```
- Render `DishPanel` with `entry`, `team`, `busy={saving.has(slotKey(sheet.date, sheet.meal.id))}`, `onServings`, `onCook`.

Decisions:
- Save on every click (no `Mentés`): matches the prototype and the rest of the plan view, where every change saves at once.
- The panel shows server state, not optimistic state, and is disabled while saving. That avoids races between quick clicks with the existing `save()`, and the default-to-`null` rule stays in one place.
- The default and main-user checks also live in `placementNote`, so the chip never shows `4 adag` for a dish whose default is 4, or the main user's name, whatever is stored.
- Upper bound 99: the API has none, and the prototype's 20 is too low for a party.

### Strings (new)

`Adag`, `Kevesebb`, `Több`, `Csak erre az alkalomra. Az ételnél mentett adag: <n>.`, `Visszaállítás`, `Az ételnél mentett alapértelmezett adag.`, `Ki főzi?`.

## Test plan

- `frontend/src/lib/picker.test.ts` (+6 tests, 31 total): `stepServings` (step, clamp at 1 and 99); `withServings` (sets only that placement, keeps cook/other entries, no mutation; default or `null` → `null`; no placement → unchanged; missing slot); `withCook` (sets; main → `null`; no placement → unchanged; no mutation); `placementNote` (each combination; hides the default, the main user, an unknown cook; unknown dish shows servings).
- `frontend/src/pages/PlanPage.servings.test.tsx` (new, 11 tests), in-memory backend as in feature 12:
  - servings: default view (`4`, default note, no `Visszaállítás`, no cook choice for one person, feature 9 parts kept, no PUT); `Több` saves `place(1,{servings:5})` keeping the leftovers entry, panel stays, chip `5 adag` then `6 adag`, the same dish on another day unaffected, survives remount; `Visszaállítás` on `place(2,{servings:6,cook:"p_anna"})` → `place(2,{cook:"p_anna"})`, chip `Anna`; stepping back to 4 → `place(1)`; bounds 1 and 99 disable the buttons; controls disabled while the PUT is held, a second click sends nothing, then `7`; PUT failure → alert, value `4`, no chip note.
  - cook: `Ki főzi?` with `Én` pressed; choosing `Anna` → `place(1,{servings:6,cook:"p_anna"})`, chip `6 adag · Anna`, survives remount; choosing `Én` → `cook: null`, chip `6 adag`; clicking the selected person sends nothing; team `[Anna, Én]` with stored `cook: "p_anna", servings: 4` and `cook: "p_gone"`: chips show no note, `Anna` pressed for both, choosing `Én` sends `cook: "me"` and the chip shows `Én`; touch sizes (`h-10 w-10`, `min-h-10`, `data-cook`).
- Feature 8 test "shows placements … with overrides on the chip" and the feature 9 panel tests stay unchanged and must pass.
- Current run: **17 tests fail** for the missing implementation (6 in `picker.test.ts` with `not implemented`; 11 in `PlanPage.servings.test.tsx`, mostly unable to find the group `Adag` / `Ki főzi?`, one on the chip note `4 adag · Anna`); 203 pass; **220 tests in 17 files**. `npx tsc -b` is clean.

## Acceptance criteria

- [ ] `cd frontend && npx vitest run` passes: **220 tests in 17 files**, with no test file edited.
- [ ] `cd frontend && npx tsc -b` and `npm run build` pass.
- [ ] No backend file changed.
- [ ] Manual, on a copy of the real database (dishes 1 `Bread` and 2 `majom`, both 4 servings; default meals; team of one, `me` / `Én`; no plan slots). From the repo root. Check the ports are free first: `lsof -nP -iTCP:8773 -sTCP:LISTEN` and `lsof -nP -iTCP:5188 -sTCP:LISTEN` print nothing (8000 is held by an unrelated process; pick others if busy).
  1. `mkdir -p backend/data/scratch && cp backend/data/app.db backend/data/scratch/kifli-servings.db`
  2. `cd backend && KIFLI_APP_DB=data/scratch/kifli-servings.db uv run uvicorn app.main:app --host 127.0.0.1 --port 8773`
  3. Another terminal: `cd frontend && KIFLI_API_PROXY=http://127.0.0.1:8773 npx vite --host 127.0.0.1 --port 5188 --strictPort`
  4. Seed: `T=$(date +%F); curl -s -X PUT -H 'content-type: application/json' -d '{"not_cooking":false,"entries":[{"leftover":false,"dish":1,"servings":null,"cook":null}]}' http://127.0.0.1:8773/api/plan/$T/ebed` (Bread at today's Ebéd).
  5. Write one headless playwright-core script under `/private/tmp/claude-501/-Users-viktordorozsmai-dev-kifli/4b5208c0-3871-4346-bdd5-9c3699883759/scratchpad/pw` (run it from that folder, where `playwright-core` is installed) that does steps a–f at `page.setViewportSize({width: 390, height: 844})`, then g at 1280×800, taking a screenshot after b, e and g:
     a. Open `http://127.0.0.1:5188/`, click today's Ebéd `Bread` chip: the panel shows `Adag`, `4`, `Az ételnél mentett alapértelmezett adag.`, no `Ki főzi?`; `document.documentElement.scrollWidth <= 390`.
     b. Click `Több` twice: the value shows `6`, the note `Csak erre az alkalomra. Az ételnél mentett adag: 4.` with `Visszaállítás`, the chip `Bread 6 adag`; the panel stays open.
     c. Reload: the chip still shows `6 adag`; `curl -s "http://127.0.0.1:8773/api/plan?start=$T&end=$T"` (from the script via `fetch` or by hand) shows `servings: 6`.
     d. Open the panel, click `Visszaállítás`: the value is `4`, the chip shows just `Bread`; the API shows `servings: null`.
     e. Add a second person via the API: `curl -s -X PUT -H 'content-type: application/json' -d '[{"id":"me","name":"Én"},{"name":"Anna"}]' http://127.0.0.1:8773/api/settings/team`, reload, open the panel: `Ki főzi?` with `Én` pressed and `Anna`; click `Anna`: the chip shows `Anna`, the API shows Anna's `p_…` id as `cook`.
     f. Click `Én`: the chip shows just `Bread`; the API shows `cook: null`. `scrollWidth <= 390` with the panel open.
     g. At 1280×800, open the panel: a centred modal with the stepper on the right of the `Adag` row and the cook chips in one row.
  6. Stop both servers; `rm backend/data/scratch/kifli-servings.db`.
