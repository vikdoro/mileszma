# Settings sheet fixes from milestone 1

Status: done

Milestone 2, feature 1. Feature list: `docs/milestones/02-dishes-and-ingredients/README.md`. Builds on milestone 1 features 14 (`docs/milestones/01-meal-planner/14-meals-setting-ui.md`) and 15 (`15-team-setting-ui.md`). Wording: `docs/hungarian-ui.md` (no new strings).

## Goal

Two open issues from milestone 1's meals (`Étkezések`) and team (`Csapat`) sheets:

1. **A late save closes the wrong sheet.** Open a sheet, `Mentés`, close it while the PUT is still running, reopen the same sheet: when the first PUT answers 200, `PlanPage` closes "whatever meals/team sheet is open" (`setSheet(cur => cur?.kind === "meals" ? null : cur)`), so the reopened sheet vanishes. The reopened sheet also started from the old list and is editable, so saving it would overwrite the earlier save (e.g. drop the meal just added).
2. **The meals sheet must lock its rows while a save runs.** Feature 15 already moved both sheets onto the shared `SettingsListEditor`, which locks rows while *its own* save runs, so this already works for the meals sheet. Only the team sheet has a test for it; this feature adds the meals test. What is still missing for both sheets is the lock on a *reopened* sheet while the earlier save is still running (point 1).

## Non-goals

- Any backend change.
- Any change to the dish (slot) sheets: picker, dish panel, leftovers.
- New wording. All strings already exist.
- Queueing saves or merging a reopened draft with an earlier save. A reopened sheet simply waits (locked) for the earlier save.
- The small cleanups in `docs/backlog.md` (close button size, etc.).

## Behavior

"Settings sheet" means the meals sheet or the team sheet. Each opening of a settings sheet is a separate **instance**: closing it (`Mégse`, `Bezárás`, `Escape`, backdrop) ends that instance; opening it again starts a new one. Only one settings save per list (meals, team) can be in flight at a time, because a sheet can't save while a save of its list is running (below).

### A save from an open sheet (unchanged)

All of features 14 and 15 stay as they are: draft, `Mentés`, 200 closes the sheet and updates the page, 409 puts blocked items back with reasons, other errors show the save error, `Mentés…` while saving.

### While a save of a list is in flight

Applies to the sheet instance that started the save, and to any later instance of the **same** list's sheet opened before the save ends:

- `Mentés` reads `Mentés…` and is disabled; clicking it does nothing (no second PUT).
- Every name input is `readOnly` (typing does not change its value); every `Feljebb: …`, `Lejjebb: …`, `Törlés: …` button and the add button (`+ Új étkezés` / `+ Új ember`) are disabled.
- `Mégse`, `Bezárás`, `Escape` and the backdrop still close the sheet.
- A reopened instance shows the page's current list (the list as it was before the save), since nothing new has been saved yet.

The other list's sheet is not affected: with a meals save in flight, the team sheet opens unlocked and can save, and vice versa. Slot sheets are not affected either.

### When the save ends

The page-level effects of the result are the same as today, whether or not any sheet is open:

- **200**: the page's list becomes the response (meals: plan rows follow, dishes reloaded if a meal was removed; team: labels follow, unknown cooks cleared from cached slots if a person was removed). The header count follows.
- **409 / other error**: nothing changes on the page.

What happens to sheets:

| Open sheet when the save ends | 200 | 409 (`meal_in_use` / `cook_in_use`) | other error |
|---|---|---|---|
| The instance that started the save | closes (as today) | stays open, blocked items restored with reasons + alert (as today) | stays open, save-error alert (as today) |
| A later instance of the same list's sheet | **stays open**, unlocks, its rows become the saved list (e.g. with the new meal and its new id), no alert | **stays open**, unlocks, rows stay the unchanged current list, no alert, no reasons | **stays open**, unlocks, rows unchanged, no alert |
| The other list's sheet, or a slot sheet | untouched (stays open, not reset) | untouched | untouched |
| No sheet | — (nothing reopens) | — (result dropped silently) | — (dropped silently) |

Saving the reopened instance afterwards works normally: after a 200 in the table, its PUT includes the earlier save's items with their server ids (e.g. `{ "id": "m_00000001", "name": "Éjféli nasi" }`), and its own 200 closes it.

## Design

### `frontend/src/pages/PlanPage.tsx`

- Settings sheets carry an instance number:
  ```ts
  type Sheet = SlotSheet | { kind: "meals"; open: number } | { kind: "team"; open: number };
  const opens = useRef(0);
  // header buttons: onClick={() => setSheet({ kind: "meals", open: ++opens.current })}  (same for "team")
  ```
- Which instance's save is in flight, per list:
  ```ts
  const [settingsSave, setSettingsSave] = useState<{ meals: number | null; team: number | null }>({ meals: null, team: null });
  ```
- The page owns the PUT and applies its result, in one function per list, created for a given instance (`open`):
  ```ts
  const saveMeals = (open: number) => async (body: SettingItemIn[]): Promise<SettingItem[]> => {
    const before = meals!;
    setSettingsSave((s) => ({ ...s, meals: open }));
    try {
      const saved = await api.saveMeals(body);
      setMeals(saved);
      setSheet((cur) => (cur?.kind === "meals" && cur.open === open ? null : cur));
      if (removedAny(before, saved)) api.listRecipes().then((d) => setDishes(new Map(d.map((r) => [r.id, r]))), () => {});
      return saved;
    } finally {
      setSettingsSave((s) => ({ ...s, meals: null }));
    }
  };
  ```
  `saveTeam(open)` is the same with `api.saveTeam`, `setTeam`, `kind === "team"`, and `if (removedAny(before, saved)) setSlots((prev) => withoutUnknownCooks(prev, saved))`. Errors propagate to the editor unchanged (it shows 409/other errors itself, or drops them if unmounted).
  - Why close by instance number: the sheet that started the save is the only one that should close; comparing `kind` alone also closes a reopened instance (the bug).
  - Why `setMeals` and the `finally` in one function: both state updates happen in the same continuation, so the render where the reopened sheet unlocks already has the saved list. Doing the reset from two separate callbacks would risk one render with the old list.
  - `onMealsSaved` / `onTeamSaved` go away (their work moves into these functions).
- Rendering (only for the instance in `sheet`):
  ```tsx
  <MealsEditor meals={meals} save={saveMeals(sheet.open)} waiting={settingsSave.meals !== null && settingsSave.meals !== sheet.open} onCancel={closeSheet} />
  <TeamEditor team={team} save={saveTeam(sheet.open)} waiting={settingsSave.team !== null && settingsSave.team !== sheet.open} onCancel={closeSheet} />
  ```
  `waiting` is true only for a later instance; the instance that started the save uses its own `saving` state, as today.

### `frontend/src/components/plan/SettingsListEditor.tsx`

- Props: `items`, `text`, `save`, `waiting: boolean` (new: an earlier instance's save of this list is still running), `onCancel`. Remove `onSaved`.
- `const locked = saving || waiting;` replaces `saving` in every `readOnly` / `disabled` of the rows, the add button and `Mentés`; the `Mentés…` label shows when `locked`. `save()` returns early when `locked`.
- On success the editor does nothing more (the page applies the result and closes this instance). The `catch` keeps its `if (!alive.current) return` and the 409 / error handling. Keep `finally { if (alive.current) setSaving(false); }`. Drop the `removedAny` import if unused.
- When `waiting` turns from `true` to `false`, reset: `setDraft(draftFrom(items))`, `setReasons(new Map())`, `setMessage(null)`. Track the previous value with a ref and do it in an effect on `[waiting, items]`. A waiting instance can't have edits or messages, so nothing is lost. (The instance that started a save never sees `waiting === true`, so its 409 restore is not reset.)

### `MealsEditor.tsx`, `TeamEditor.tsx`

Same names, new props: `{ meals | team, save, waiting, onCancel }`; pass them through to `SettingsListEditor` (no `api` import any more). `TEXT` unchanged.

### Unchanged

`lib/listDraft.ts`, `lib/mealsDraft.ts`, `Sheet.tsx`, all wording.

## Test plan

Frontend, Vitest + Testing Library, in-memory `fetch` stubs. The PUT can be held with `stubBackend({ hold: true })` and released with `release()`.

`frontend/src/pages/PlanPage.meals.test.tsx` (+4 tests, 7 → 11; `stubBackend` gains `hold`):
1. *locks the rows while saving, so no edit is lost, and can be closed mid-save*: held PUT; locked state (see Behavior); typing into row 1 leaves `Reggeli`; clicking `Mentés…` sends no second PUT; `Mégse` closes; on release `Étkezések (6)`, every card has 6 rows, no dialog, no alert. (Passes already: pins the meals lock from feature 15.)
2. *a save that ends after the sheet was closed and reopened…*: add `Éjféli nasi`, `Mentés`, `Mégse`, reopen: 5 original rows, locked. Release: `Étkezések (6)`, same dialog still open with 6 rows, unlocked, no alert, one PUT. Then `Lejjebb: Reggeli` + `Mentés` sends the 6 items with `m_00000001`, and the sheet closes.
3. *a refused save that ends after the sheet was reopened…*: today's Ebéd is planned; remove `Ebéd`, `Mentés`, `Bezárás`, reopen: locked. Release (409): same dialog open, unlocked, 5 original rows, no alert, no `Nem törölhető` text, `Étkezések (5)`.
4. *a meals save that ends while the team sheet is open neither locks nor closes it*: held meals save, `Mégse`, open `Csapat (1)`: `Mentés` enabled, input not readonly; release: `Étkezések (6)`, the same `Csapat` dialog still open, no alert. (Passes already: a regression guard for the new instance logic.)

`frontend/src/pages/PlanPage.team.test.tsx` (+1 test, 7 → 8):
5. *a save that ends after the sheet was closed and reopened…*: add `Anna`, `Mentés`, `Escape`, reopen `Csapat (1)`: `Én` only, `Mentés…` disabled, input readonly, `+ Új ember` disabled, `Mégse` enabled. Release: `Csapat (2)`, same dialog open with `Én, Anna`, unlocked, no alert, one PUT.

Before implementation: tests 2, 3, 5 fail (`Unable to find … "Mentés…"`, the reopened sheet isn't locked); 1 and 4 pass. Full suite: 278 tests, 3 failing. All existing tests (including `listDraft.test.ts`, `mealsDraft.test.ts` and the other `PlanPage.*` files) must pass unchanged.

## Acceptance criteria

- [ ] `cd frontend && npx vitest run` passes: 23 files, 278 tests.
- [ ] `cd frontend && npx tsc -b` passes.
- [ ] No test file edited except to fix a real spec mismatch (report it).
- [ ] `PlanPage.tsx` no longer closes a settings sheet by `kind` alone; `SettingsListEditor` has no `onSaved` prop.
- [ ] Manual, on a copy of the real database (default meals, team of one `Én`). Run from the repo root. Check the ports are free first: `lsof -nP -iTCP:8776 -sTCP:LISTEN` and `lsof -nP -iTCP:5191 -sTCP:LISTEN` print nothing (8000 is taken by an unrelated process; pick other ports if busy). `<today>` = today's ISO date.
  1. `mkdir -p backend/data/scratch && cp backend/data/app.db backend/data/scratch/kifli-fixes.db`
  2. `cd backend && KIFLI_APP_DB=data/scratch/kifli-fixes.db uv run uvicorn app.main:app --host 127.0.0.1 --port 8776`
  3. Another terminal: `cd frontend && KIFLI_API_PROXY=http://127.0.0.1:8776 npx vite --host 127.0.0.1 --port 5191 --strictPort`
  4. Plan something today so a meal is in use: `curl -s -X PUT -H 'content-type: application/json' -d '{"entries":[{"dish":1}]}' http://127.0.0.1:8776/api/plan/<today>/ebed` (if dish 1 doesn't exist in the copy, use an id from `curl -s http://127.0.0.1:8776/api/recipes`).
  5. In ONE headless script with `playwright-core` (install it in your scratchpad: `mkdir -p <scratchpad>/pw && cd <scratchpad>/pw && npm i playwright-core`, run the script with `node` from that folder), launched with `chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" })`. Hold the settings PUTs with `page.route("**/api/settings/*", …)`: for `PUT` requests, keep the `route` object and call `route.continue()` only when the script says "release"; let GETs through. For each width `{width: 390, height: 844}` and `{width: 1280, height: 800}`:
     - a. Load `http://127.0.0.1:5191/`. Click `Étkezések (5)`, `+ Új étkezés`, type `Éjféli nasi`, `Mentés`. Check `Mentés…` is disabled and every input in `[role=dialog]` has `readOnly === true`; type into the first input and check its value is still `Reggeli`. Click `Mégse`. Click `Étkezések (5)` again: the dialog shows 5 rows and is locked the same way. Release the PUT. Wait for `Étkezések (6)`; check the dialog is still open, shows 6 rows ending in `Éjféli nasi`, `Mentés` is enabled, inputs are not read-only. Take a screenshot. Click `Mégse`.
     - b. Click `Étkezések (6)`, `Törlés: Éjféli nasi`, `Mentés`, release: the sheet closes, `Étkezések (5)` (back to the start for the next width).
     - c. Click `Étkezések (5)`, `Törlés: Ebéd`, `Mentés`, `Bezárás`, reopen `Étkezések (5)` (locked), release (the server answers 409): the dialog stays open, unlocked, 5 rows including `Ebéd`, no `[role=alert]`. Close it.
     - d. Click `Csapat (1)`, `+ Új ember`, type `Anna`, `Mentés`, press `Escape`, click `Csapat (1)` (locked: `Mentés…` disabled), release: `Csapat (2)` appears, the dialog stays open with `Én, Anna`, unlocked. Remove `Anna`, `Mentés`, release: the sheet closes, `Csapat (1)`.
     - At both widths also check `document.documentElement.scrollWidth <= innerWidth` while a sheet is open.
  6. `curl -s http://127.0.0.1:8776/api/settings/meals` lists the 5 default meals; `curl -s http://127.0.0.1:8776/api/settings/team` lists only `me`.
  7. Stop both servers; `rm -r backend/data/scratch`.
