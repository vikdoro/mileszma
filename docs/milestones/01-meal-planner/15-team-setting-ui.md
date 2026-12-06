# Team setting UI

Status: done

Milestone 1, feature 15. Plan: `docs/plan.md` (Team setting, Team setting and cook). Feature list: `docs/milestones/01-meal-planner/README.md`. Builds on feature 1 (`01-meals-and-team-settings-api.md`: `PUT /api/settings/team`), feature 4 (`04-removing-meals-and-team-members-safely.md`: the 409 `cook_in_use`), feature 11 (`11-not-cooking.md`: `notCookingLabel`), feature 13 (`13-servings-and-cook-per-placement.md`: the cook choice) and feature 14 (`14-meals-setting-ui.md`: the meals sheet, whose editor this feature generalises). UI reference: the `Csapat` sheet in `prototypes/meal-plan/index.html` (`openEditor('team')`, `#teamBtn`).

## Goal

From the plan page, open a sheet that edits the team: add, rename, remove and reorder people. The first person is the main user. Saving sends the whole list to `PUT /api/settings/team`; the page's team follows at once, so with two or more people the labels switch to the plural (`Nem főzünk`, `Maradékot eszünk`) and dish panels show the cook choice. A person who cooks on today or a later day can't be removed: the sheet says why and puts them back.

The meals sheet (feature 14) and the team sheet are the same editor with different words. This feature extracts that editor and its draft helpers so both sheets share one implementation, and adds a rule both now follow: while a save is in flight, the rows are locked.

## Non-goals

- Any backend change. The API already validates, blocks (409) and cleans up past cooks (feature 4).
- Drag-and-drop reordering. Buttons only, as in feature 14.
- Accounts, avatars, colours or any per-person setting besides the name.
- Checking in the client whether a person cooks on an active day. The server decides (409); the client shows the result.
- Changing how the cook is stored or shown (feature 13). Only the team list changes.
- Reloading the plan from the server after a team save (see "Removed cooks in the cache").

## Behavior

### Entry point

- The plan page header shows a button **`Csapat (<n>)`**, `n` = team size, right after the `Étkezések (<n>)` button, in the same wrapping row, same style (`min-h-10` pill). Rendered only once the team has loaded (`team !== null`). The count follows the saved list.
- Clicking it opens the team sheet.

### The sheet

Same structure and rules as the meals sheet (feature 14, "The sheet"), with these words:

| Part | Meals (unchanged) | Team |
|---|---|---|
| Dialog name and `<h2>` | `Étkezések` | `Csapat` |
| Muted line under the heading | `Hányszor eszel egy nap, és hogy hívod őket.` | `Kik főznek nálatok. Az első te vagy: ha mást nem választasz, minden ételt te főzöl. Fiók nem kell, elég egy név.` |
| Input `aria-label` | `Étkezés neve (<n>.)` | `Név (<n>.)` |
| Input placeholder | `Új étkezés` | `Új ember` |
| Row label fallback (empty name) | `<n>. étkezés` | `<n>. ember` |
| Add button | `+ Új étkezés` | `+ Új ember` |
| Empty name message | `Minden étkezésnek kell név.` | `Mindenkinek kell név.` |
| 409 message | `Nem mentettem: a tervben használt étkezést nem lehet törölni.` | `Nem mentettem: aki a tervben főz, azt nem lehet törölni.` |
| Reason under a restored row | `Nem törölhető, mert be van tervezve: <dates>` | `Nem törölhető, mert ő főz: <dates>` |
| Other save error | `Az étkezéseket nem sikerült menteni.` | `A csapatot nem sikerült menteni.` |
| 409 code read | `meal_in_use` | `cook_in_use` |
| Note under the first row | none | `Ez te vagy: alapból te főzöl.` |

So, for the team:

- One row per draft person: name input (`maxLength={100}`), `Feljebb: <label>` (disabled on the first row), `Lejjebb: <label>` (disabled on the last), `Törlés: <label>` (disabled when the draft has one person). Every button at least 40×40px, input at least 40px high, `min-w-0 flex-1`; the row fits at 390px.
- Under the **first** row (whoever is first in the draft right now), the small muted note `Ez te vagy: alapból te főzöl.` (plain text, not `role="alert"`). It moves with the order: after `Feljebb` on row 2, it sits under the new first row.
- `+ Új ember` appends an empty row and focuses its input.
- Footer: `Mégse` and primary `Mentés` (`Mentés…` and disabled while saving), at least 40px high, a single flex spacer before them (no two `ml-auto` elements in a row).
- `Bezárás` (×, 40×40px), `Escape` and a backdrop click close like `Mégse`. Reopening starts a fresh draft from the current team.
- One `role="alert"` paragraph for messages, above the footer; each save attempt clears it and the per-row reasons first.

### Saving (`Mentés`)

1. Any name empty after trimming: alert `Mindenkinek kell név.`, nothing sent.
2. Otherwise `PUT /api/settings/team` with the draft order, `{ id, name }` per person, `id: null` for a new one, names trimmed.
3. **200**: the page's team becomes the response and the sheet closes. At once:
   - The header reads `Csapat (<n>)`.
   - `notCookingLabel(team.length)` / `leftoversLabel(team.length)` follow: a `not_cooking` slot reads `Nem főzünk` with 2+ people and `Nem főzök` with one; the picker's buttons switch likewise.
   - Dish panels show `Ki főzi?` only with 2+ people, listing the team in the new order (feature 13 rules unchanged).
   - Chips' cook note follows `placementNote` with the new team: the main user is now `team[0]`. A placement whose cook is the new first person loses its note; a placement whose cook is `null` now means the new first person. This is the plan's rule ("the first one is the main user") and is accepted.
   - If someone was removed, the cached slots are cleaned (next section).
4. **409 `cook_in_use`**: nothing saved, sheet stays open, alert `Nem mentettem: aki a tervben főz, azt nem lehet törölni.` Each blocked person goes back into the draft at their original index (clamped), with their stored name and the reason `Nem törölhető, mert ő főz: márc. 6., márc. 9.` under the row (same date format and three-date limit as feature 14: `… márc. 8. és még <k> napon.`). Everything else in the draft stays, so a second `Mentés` saves the rest.
5. **Any other error** (other status including 422, other 409 code, network): alert `A csapatot nem sikerült menteni.`, draft unchanged, `Mentés` enabled again, page team unchanged.

### While a save is in flight (both sheets)

This applies to the meals sheet too (feature 14 did not specify it).

- `Mentés` is disabled and reads `Mentés…`; a second click does nothing.
- Every name input is `readOnly`; every `Feljebb`, `Lejjebb`, `Törlés` button and the add button (`+ Új ember` / `+ Új étkezés`) are disabled. This keeps the draft equal to what was sent, so a 409's restore applies to the draft the server judged.
- `Mégse`, `Bezárás`, `Escape` and the backdrop still close the sheet.
- If the sheet was closed before the response: a 200 still applies in full (team or meals updated, cache cleaned, dishes reloaded for meals as before), and the page doesn't reopen or change any other open sheet. A 409 or an error is dropped silently (no alert on the page).
- When the response arrives with the sheet still open, the rows unlock (except on 200, where the sheet closes).

### Removed cooks in the cache

After a 200 that removed at least one person, the server has set `cook = null` on that person's (past-day) placements (feature 4). The client does the same to its cached slots: every entry whose `cook` is not an id in the saved team gets `cook: null` (`withoutUnknownCooks`). Without it, changing servings or the cook on another dish in such a past slot would PUT the stale cook id. No refetch is needed.

### Unchanged

- The meals sheet keeps every feature 14 behaviour and string; its tests pass unedited.
- Slot sheets, picker, panels and labels otherwise behave as before.

## Design

### `frontend/src/api/client.ts`

```ts
saveTeam: (items: SettingItemIn[]) => request<SettingItem[]>("PUT", "/settings/team", items),
```

### `frontend/src/lib/listDraft.ts` (stub exists; every function throws)

The generic draft helpers, moved from `mealsDraft.ts`. Pure; none mutates its input.

```ts
interface DraftItem { key: string; id: string | null; name: string }
interface BlockedItem { id: string; name: string; dates: string[] }
type InUseCode = "meal_in_use" | "cook_in_use";

draftFrom(items: SettingItem[]): DraftItem[]                 // key = id
addItem(draft): DraftItem[]                                   // appends { key: "new-<n>", id: null, name: "" }, key unique (module counter)
removeItem(draft, index): DraftItem[]
moveItem(draft, index, delta: -1 | 1): DraftItem[]            // swap; no-op past an end
toBody(draft): SettingItemIn[]                                // { id, name: name.trim() }
hasEmptyName(draft): boolean                                  // some trimmed name is ""
blockedItems(err: unknown, code: InUseCode): BlockedItem[] | null  // ApiError 409 with detail.code === code and an items array → items; else null
restoreBlocked(draft, original: SettingItem[], blocked): DraftItem[] // as feature 14
blockedText(prefix: string, dates: string[]): string          // `${prefix}: ${dates…}`, monthDay via dayInfo, max 3 + " és még <k> napon."
removedAny(before: SettingItem[], after: SettingItem[]): boolean   // some id of before is missing from after
```

### `frontend/src/lib/mealsDraft.ts`

Keep every export and its behaviour (its tests are not edited), but implement them by delegating to `listDraft.ts`: `type DraftMeal = DraftItem`, `type BlockedMeal = BlockedItem`, `addMeal = addItem`, `removeMeal = removeItem`, `moveMeal = moveItem`, `draftFrom`/`toBody`/`restoreBlocked` re-exported, `draftError = d => hasEmptyName(d) ? NAME_REQUIRED : null`, `blockedMeals = err => blockedItems(err, "meal_in_use")`, `blockedText = dates => listBlockedText("Nem törölhető, mert be van tervezve", dates)`. No duplicated logic remains in it. (Deleting it and editing its tests is not allowed.)

### `frontend/src/lib/picker.ts` (stub exists)

```ts
withoutUnknownCooks(slots: Map<string, PlanSlot>, team: SettingItem[]): Map<string, PlanSlot>
```

Returns a new map with the same keys in the same order; in each slot, every entry whose `cook` is non-null and not a team id gets `cook: null`. Slots with nothing to change may be returned as the same objects. The input map and its slots are not mutated.

### `frontend/src/components/plan/SettingsListEditor.tsx` (new)

The body of `MealsEditor.tsx`, parameterised:

```ts
export interface ListEditorText {
  description: string;
  inputLabel: (n: number) => string;    // aria-label, n 1-based
  placeholder: string;
  fallbackLabel: (n: number) => string;
  addLabel: string;
  nameRequired: string;
  inUseError: string;
  saveError: string;
  inUseCode: InUseCode;
  blockedPrefix: string;
  firstNote?: string;                   // small note under the first row
}

export function SettingsListEditor(props: {
  items: SettingItem[];
  text: ListEditorText;
  save: (body: SettingItemIn[]) => Promise<SettingItem[]>;
  onSaved: (saved: SettingItem[], removedAny: boolean) => void;
  onCancel: () => void;
}): JSX.Element
```

Holds the draft, message, reasons (`Map<id, string>`), saving flag; implements "Saving" and "While a save is in flight". `onSaved` is called even if the component has unmounted (the sheet was closed); everything else after the await checks the existing `alive` ref. Keep the feature 14 markup and classes (40px controls, `min-w-0 flex-1` input, one spacer in the footer).

### `frontend/src/components/plan/MealsEditor.tsx`

Becomes a thin wrapper: same exported name and props (`meals`, `onSaved`, `onCancel`), renders `SettingsListEditor` with `items={meals}`, `save={api.saveMeals}` and the meals column of the table.

### `frontend/src/components/plan/TeamEditor.tsx` (new)

```ts
export function TeamEditor(props: {
  team: SettingItem[];
  onSaved: (saved: SettingItem[], removedAny: boolean) => void;
  onCancel: () => void;
}): JSX.Element
```

Renders `SettingsListEditor` with `items={team}`, `save={api.saveTeam}` and the team column.

### `frontend/src/pages/PlanPage.tsx`

- `type Sheet = SlotSheet | { kind: "meals" } | { kind: "team" }`.
- Header: after the `Étkezések` button, `{team !== null && <button … onClick={() => setSheet({ kind: "team" })}>{`Csapat (${team.length})`}</button>}`, same classes as the `Étkezések` button.
- Render `{ready && sheet?.kind === "team" && <Sheet title="Csapat" onClose={closeSheet}><TeamEditor team={team} onSaved={onTeamSaved} onCancel={closeSheet} /></Sheet>}`; the slot-sheet branch excludes both `"meals"` and `"team"`.
- ```ts
  const onTeamSaved = (saved: SettingItem[], removed: boolean) => {
    setTeam(saved);
    setSheet((cur) => (cur?.kind === "team" ? null : cur));
    if (removed) setSlots((prev) => withoutUnknownCooks(prev, saved));
  };
  ```
  Everything else (labels, `Ki főzi?`, chip notes, `withCook`'s `team![0].id`) already reads `team`, so it follows.

## Test plan

All in `frontend/` (vitest + Testing Library), `TODAY = 2030-03-06` injected via `<PlanPage today>`, fixed far dates.

- `src/lib/listDraft.test.ts` (new, 8 tests): `draftFrom` + `addItem` (keys, unique, no mutation); `removeItem` + `moveItem` (both directions, ends, no mutation); `toBody` + `hasEmptyName`; `blockedItems` (right code → items, other code → null; plain 409, 422, 500, `TypeError` → null); `restoreBlocked` (removed Anna back at index 1 with stored name, rename kept); `blockedText` (team prefix, two dates; four dates → three + `és még 1 napon.`); `removedAny`.
- `src/lib/picker.test.ts` (2 tests added): `withoutUnknownCooks` (unknown cook → null, known and null kept, keys and order kept, input not mutated; all known → equal map).
- `src/pages/PlanPage.team.test.tsx` (new, 7 tests) with an in-memory backend that applies feature 1/4 rules (`p_<n>` ids for new people, 422 on an empty list, 409 `cook_in_use` when a removed person cooks a non-leftover entry in a non-`not_cooking` slot on `TODAY` or later):
  1. `Csapat (1)` (next to `Étkezések (5)`) opens dialog `Csapat` with heading, description, one input `Én` with placeholder `Új ember`, the first-row note; its `Feljebb`/`Lejjebb`/`Törlés` disabled; `Mégse` drops an edit; `Escape` closes; no PUT.
  2. `+ Új ember` → empty focused `Név (2.)`; ` Anna ` saved as `{id: null, name: "Anna"}` after `{id: "me", name: "Én"}`; sheet closes; `Csapat (2)`; today's not-cooking Vacsora reads `Nem főzünk`; the Ebéd dish panel's `Ki főzi?` lists `Én, Anna`; the picker offers `Nem főzünk ekkor (házon kívül, maradék…)`; after unmount + render still `Csapat (2)` and `Nem főzünk`.
  3. Team `Én, Anna`, today's Ebéd cooked by Anna (chip note `Anna`): rename to `Anna néni`, move up → PUT `[p_anna "Anna néni", me "Én"]`; chip note becomes `""`; `Ki főzi?` lists `Anna néni, Én`; reload keeps the order.
  4. Remove Anna (cooks only on a past day): `Törlés: Én` then disabled; PUT `[me]`; `Csapat (1)`; Vacsora back to `Nem főzök`; no `Ki főzi?` in the panel.
  5. Anna cooks today and 2030-03-09 (and on a past day): rename `Én` → `Én magam`, remove Anna → alert, dialog stays, Anna back at row 2 with `Nem törölhető, mert ő főz: márc. 6., márc. 9.`, rename kept, `Csapat (2)` and chip note `Anna` unchanged; second `Mentés` sends both and closes.
  6. Empty new name → `Mindenkinek kell név.`, no PUT; PUT 500 → `A csapatot nem sikerült menteni.` (one alert), draft kept, `Mentés` enabled, `Csapat (1)`.
  7. PUT held: `Mentés…` disabled, every input `readonly`, every move/remove button and `+ Új ember` disabled, `Mégse` and `Bezárás` enabled; `Mégse` closes; on release `Csapat (2)` appears, no dialog, no alert.
- The meals tests (`mealsDraft.test.ts`, `PlanPage.meals.test.tsx`) are not edited and must keep passing on the refactored code.

Run before implementation (stubs in place): `npx vitest run` → **17 failed** (8 `not implemented` in `listDraft.test.ts`, 2 `not implemented` in `picker.test.ts`, 7 `Unable to find … button "Csapat (…)"` in `PlanPage.team.test.tsx`), 241 passed; **258 tests in 21 files**. `npx tsc -b` passes. A throwaway implementation (since removed) made all 258 pass, so the tests are consistent with this spec.

## Acceptance criteria

- [ ] `cd frontend && npx vitest run` passes: **258 tests in 21 files**, with no test file edited.
- [ ] `cd frontend && npx tsc -b && npm run build` passes.
- [ ] No backend file changed. `lib/mealsDraft.ts` holds no draft logic of its own (delegates to `lib/listDraft.ts`); `MealsEditor.tsx` and `TeamEditor.tsx` are thin wrappers over `SettingsListEditor.tsx`.
- [ ] Manual, on a copy of the real database (dishes 1 `Bread` and 2 `majom`, default meals, team of one `{"id":"me","name":"Én"}`, no plan slots). Run from the repo root. Check the ports are free first: `lsof -nP -iTCP:8775 -sTCP:LISTEN` and `lsof -nP -iTCP:5190 -sTCP:LISTEN` print nothing (8000 is taken by an unrelated process; pick others if busy). `<today>` = today's ISO date, `<day3>` = today + 3 days.
  1. `mkdir -p backend/data/scratch && cp backend/data/app.db backend/data/scratch/kifli-team.db`
  2. `cd backend && KIFLI_APP_DB=data/scratch/kifli-team.db uv run uvicorn app.main:app --host 127.0.0.1 --port 8775`
  3. Another terminal: `cd frontend && KIFLI_API_PROXY=http://127.0.0.1:8775 npx vite --host 127.0.0.1 --port 5190 --strictPort`
  4. Mark today's Vacsora not cooking and plan Bread today in Ebéd:
     `curl -s -X PUT -H 'content-type: application/json' -d '{"not_cooking":true,"entries":[]}' http://127.0.0.1:8775/api/plan/<today>/vacsora`
     `curl -s -X PUT -H 'content-type: application/json' -d '{"entries":[{"dish":1}]}' http://127.0.0.1:8775/api/plan/<today>/ebed`
  5. Open `http://127.0.0.1:5190/`. The header shows `Étkezések (5)` then `Csapat (1)`; today's Vacsora reads `Nem főzök`. Open `Csapat`: one row `Én` with `Ez te vagy: alapból te főzöl.` under it, its three buttons disabled. `+ Új ember`, type `Anna`, `Mentés`: the sheet closes, `Csapat (2)`, Vacsora reads `Nem főzünk`. Click the `Bread` chip: `Ki főzi?` shows `Én` (pressed) and `Anna`; pick `Anna`: the chip shows `Anna`. Reload: all unchanged. `curl -s http://127.0.0.1:8775/api/settings/team` lists `me` then a `p_…` id for Anna.
  6. Open `Csapat`, remove `Anna`, `Mentés`: alert `Nem mentettem: aki a tervben főz, azt nem lehet törölni.`, Anna is back in row 2 with `Nem törölhető, mert ő főz: <today's month-day>`. Click `Feljebb: Anna`: the note `Ez te vagy: alapból te főzöl.` moves under Anna's row. `Mentés`: the sheet closes, the `Bread` chip loses its `Anna` note (she is the main user now), and its panel's `Ki főzi?` lists `Anna, Én`. Reload: unchanged.
  7. Open `Csapat`, `+ Új ember`, type `Béla`, `Mentés`: `Csapat (3)`. Open it again, remove `Béla`, `Mentés`: the sheet closes, `Csapat (2)`. Open it again, move `Én` back up, `Mentés`: the `Bread` chip shows `Anna` again.
  8. Layout at both widths, in ONE headless script with `playwright-core` (installed at `/private/tmp/claude-501/-Users-viktordorozsmai-dev-kifli/4b5208c0-3871-4346-bdd5-9c3699883759/scratchpad/pw`; run it with `node` from that folder; launch with `chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" })`; the preview browser can't resize): for `setViewportSize({width: 390, height: 844})` and `{width: 1280, height: 800}`, load the page, click `Csapat (2)`, then check `document.documentElement.scrollWidth <= innerWidth`; that every button and input inside `[role=dialog]` (including `Bezárás`) has `getBoundingClientRect().height >= 40`; that the dialog is a bottom sheet at 390 (its bottom equals the viewport height) and a centred modal at 1280; that the header's `Étkezések` and `Csapat` buttons are both visible and at least 40px high; and that clicking `Lejjebb: <first name>` swaps the two input values. Close with `Mégse` (nothing saved). Save a screenshot at each width.
  9. Stop both servers; `rm -r backend/data/scratch`.
