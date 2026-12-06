# 9. Dish picker: add and remove

Status: done

Milestone 1, feature 9. Feature list: `README.md` in this folder. UI reference: `openPicker()` and `openEntry()` in `prototypes/meal-plan/index.html` ("Napló" variant). Builds on feature 8 (`08-plan-view-and-date-range.md`, the read-only `PlanPage`), feature 5 (`05-suggestion-function.md`, `suggest()` / `suggestionPage()`) and feature 3 (`03-meal-plan-api.md`, `PUT /api/plan/{date}/{meal}`). Wording: `docs/hungarian-ui.md`.

## Goal

Make the plan editable for the first time. Every meal row gets a "+" button that opens a picker (a bottom sheet on a phone, a centred modal from `sm` up) with ranked suggestions, a shuffle button and a search over all saved dishes. Choosing a dish adds it to the slot as a placement and saves the slot. Clicking a placed dish opens its panel, which can remove it from the slot. Every change is saved through `PUT /api/plan/{date}/{meal}`, so it survives a reload.

## Non-goals

- Creating a new dish from the search (feature 10). With no match the picker just says so.
- Marking a slot not cooking, or unmarking it (feature 11). A not-cooking row has no "+" button in this feature.
- Adding, choosing or removing leftovers entries (feature 12). Leftovers chips stay non-interactive spans; existing leftovers entries are kept untouched when a slot is saved.
- Servings and cook in the dish panel (feature 13). The panel only shows the dish, a link to the editor, and removal.
- Reordering entries, drag and drop, undo, optimistic updates, keyboard navigation inside the result list beyond Enter.
- Backend changes. `PUT /api/plan/{date}/{meal}` and `GET /api/plan` already exist.
- A focus trap. Escape, the close button and the backdrop close the sheet; that's enough here.

## Behavior

"Today" and the range work exactly as in feature 8. Tests use `today="2030-03-06"` (a Wednesday).

### Row controls

- Every meal row (`role="group"`, `aria-label` = meal name) gets an add button at its right end, `+` as its visible text, `aria-label` = `"<meal name>, <monthDay>: étel hozzáadása"` (e.g. `Ebéd, márc. 6.: étel hozzáadása`; `monthDay` as in feature 8). Past days have it too.
- A row whose slot is **not cooking** has no add button (feature 11 adds the way back).
- Look (prototype `.add`): 28–32px round, no border, faint `+`; on hover/focus accent colour on accent-soft. At phone width (`< sm`) always accent coloured, since there is no hover. The tap target is at least 32px.
- **Placement chips become `<button type="button">`** with the same `data-kind="dish"`, classes and content as in feature 8 (title element first, then the optional overrides `<small>`). Clicking one opens the dish panel. **Leftovers chips stay `<span data-kind="leftover">`.**
- While a save for a slot is in flight, that row's add button and chips are `disabled` (no double submits on a slow network).

### The sheet (shared by picker and panel)

- One open at a time. Rendered outside `data-testid="plan-days"` (a sibling at the end of the page), so the plan's regions and groups are unaffected.
- Backdrop: `fixed inset-0 z-30`, `bg-black/35` (prototype `.veil`), flex, `items-end` on a phone, `sm:items-center sm:p-4`, `justify-center`. Clicking the backdrop itself (not the sheet) closes.
- The sheet element is the dialog: `role="dialog"`, `aria-modal="true"`, `aria-label` = `"<weekday>, <monthDay> · <meal name>"` (lowercase weekday as `dayInfo` gives it, e.g. `szerda, márc. 6. · Ebéd`; no Ma/Holnap prefix). Its `className` contains `w-full`, `rounded-t-2xl`, `sm:max-w-md`, `sm:rounded-2xl`; plus `bg-white`, `max-h-[85vh] overflow-y-auto`, padding with `pb-[max(12px,env(safe-area-inset-bottom))]`.
- Header: the same text as the `aria-label`, weekday in bold with CSS `capitalize` (prototype `.pk-head`), and a close button with `aria-label="Bezárás"` (visible `×`), at least 32px.
- Escape (a `keydown` listener on `document` while the sheet is open) closes it. Closing never saves anything.
- No horizontal scroll at 390px; long dish titles wrap.

### Picker

Opened by a row's add button for slot `{date, meal}`. Contents, top to bottom:

1. **Suggestions** (`role="group"`, `aria-label="Javaslatok"`, accent-soft background as prototype `.sugg`), shown only while the search box is empty (trimmed). Not rendered at all while there is search text.
   - Heading row: visible text `Javaslat · rég nem volt`, and, only when the pool has more than `SUGGEST_PAGE_SIZE` (3) suggestions, a shuffle button with visible `↻ Keverés` and `aria-label="Keverés"`.
   - **History.** On opening, the picker requests `GET /api/plan?start=<date − 60>&end=<date + 60>` (`HISTORY_DAYS = 60`; for 2030-03-06 that is `start=2030-01-05&end=2030-05-05`). The plan passed to `suggest()` is the history response with every slot whose `date|meal` key is in the page's slot cache replaced by the cached slot (cached = freshest, it includes saves). The history response is **not** merged into the page cache (a slow history response must not overwrite a save made meanwhile).
   - While the history request is pending the group shows `Betöltés…` instead of suggestions. If it fails, suggestions are computed from the cache alone, silently (no alert).
   - The pool is `suggest(dishes, plan, {date, meal})` (default limit `SUGGEST_POOL` = 9), computed once when the history arrives and fixed while the picker stays open. The visible page is `suggestionPage(pool, page)`, `page` starts at 0; each shuffle click does `page + 1` (`suggestionPage` wraps).
   - Each suggestion is a `<button type="button" data-suggestion="<dish id>">` containing the dish title element and a muted reason element with `suggestionReason(s.offset)`.
   - An empty pool shows the heading and no buttons.
2. **Search box**: `<input type="search">` (role `searchbox`), `aria-label="Étel keresése"`, `placeholder="Keresés a mentett ételek között…"`. Autofocused only on wide screens: when `window.matchMedia?.("(min-width: 640px)").matches` is true (on a phone the keyboard would cover the suggestions; jsdom has no `matchMedia`, so guard it).
3. **Results** (`role="group"`, `aria-label="Összes étel"`), always rendered, scrollable (`max-h` ~ 40vh on phone is fine): `matchDishes(dishes, query, meal)`.
   - When both `fit` and `rest` are non-empty, a heading `Ide illik` before the `fit` items and `Minden más` before the `rest` items (prototype `.pk-h`). With only one non-empty group, no headings.
   - Each item is `<button type="button" data-result="<dish id>">` whose text is exactly the dish title, plus ` ✓` (in its own element, accent colour) when the dish is already **placed** in the slot; such a button is `disabled`. A leftovers entry of a dish does not count as placed.
   - No match at all: the text `Nincs ilyen mentett étel.` (feature 10 replaces this with "new dish").
   - Enter in the search box chooses the first enabled result (in display order: `fit` then `rest`); nothing when there is none.
4. Choosing a dish (a suggestion, a result, or Enter): close the picker at once, then save `withPlacement(cachedSlot, dishId)`.

### Dish panel

Opened by clicking a placement chip. Contents:

- The same header (slot title + `Bezárás`).
- The dish title as a heading (`<h2>`), `Ismeretlen étel` for an unknown id.
- A link `Étel szerkesztése` to `/etelek/<id>` (react-router `Link`), omitted for an unknown dish.
- A button `Eltávolítás innen` (warning colour, prototype `.pk-foot.warn`). Click: close the panel at once, then save `withoutPlacement(cachedSlot, dishId)`.

### Saving

- `api.putSlot(date, meal, body)` → `PUT /api/plan/<date>/<meal>` with JSON body `PlanSlotIn` = `{ not_cooking, entries }`, entries as `{ leftover, dish, servings, cook }` exactly as cached (overrides and leftovers are sent back unchanged). Tests match the URL and body exactly.
- On success, the response replaces the slot in the cache (key `date|meal`); a response with `not_cooking: false` and no entries removes the key. The chip appears/disappears and the day counter updates.
- On failure: the cache is unchanged and an alert (`role="alert"`) shows `A változást nem sikerült menteni.` It is cleared by the next successful save.
- The slot to modify is always read from the cache at the moment of choosing (not from when the picker opened).

### Load error (fix from feature 8)

- The plan-load alert `A tervet nem sikerült betölteni.` is cleared when a later `GET /api/plan` for the **current** range succeeds. A failure of the meals/team/dishes load still shows it permanently (nothing works without them). History requests never set it.
- The load alert and the save alert are separate elements and can both show.

## Design

### `frontend/src/api/types.ts` (done)

`PlanSlotIn { not_cooking: boolean; entries: PlanEntry[] }` is already added.

### `frontend/src/api/client.ts`

```ts
putSlot: (date: string, meal: string, slot: PlanSlotIn) =>
  request<PlanSlot>("PUT", `/plan/${date}/${encodeURIComponent(meal)}`, slot),
```

### `frontend/src/lib/suggest.ts` (stub in place)

```ts
export function suggestionReason(offset: number | null): string;
// null → "még nem volt"; 0 → "aznap is van"; < 0 → "<|n|> napja volt"; > 0 → "<n> nap múlva lesz"
```

Same wording as the prototype's `why()`.

### `frontend/src/lib/picker.ts` (new; stub throwing `not implemented` in place)

```ts
export type PickerDish = Pick<RecipeSummary, "id" | "title" | "meals">;
export interface DishMatches<D extends PickerDish> { fit: D[]; rest: D[] }

export function normalizeTitle(s: string): string;
// trim, NFD, strip combining marks (\p{M}), toLocaleLowerCase("hu"). "  PÖRKÖLT " → "porkolt"

export function matchDishes<D extends PickerDish>(dishes: D[], query: string, meal: string): DishMatches<D>;
// q = normalizeTitle(query); a dish matches when q is "" or normalizeTitle(title) includes q.
// fit: matches with meals.length === 0 or meals.includes(meal); rest: the other matches.
// Each sorted by title with localeCompare(…, "hu"), then id. Returns the caller's objects. Sides included.

export function withPlacement(slot: PlanSlot | undefined, dish: number): PlanSlotIn;
// { not_cooking: false, entries: [...existing entries (copies), {leftover:false, dish, servings:null, cook:null}] }
// If a placement (leftover:false) of that dish already exists, the entries come back unchanged (no duplicate,
// the backend rejects one with 422). A leftovers entry of the same dish doesn't count.

export function withoutPlacement(slot: PlanSlot | undefined, dish: number): PlanSlotIn;
// { not_cooking: false, entries: existing entries minus placements (leftover:false) of that dish, order kept }.
// Leftovers entries naming the dish are kept. Missing slot → entries [].
```

None mutates its input. Reason: the slot-editing rules are pure and tested without React; later features (10–13) add siblings here.

### Components

- `frontend/src/components/plan/Sheet.tsx`: the backdrop + dialog shell (props `label`, `onClose`, `children`), Escape listener, header with title and `Bezárás`.
- `frontend/src/components/plan/DishPicker.tsx`: props `{ date, meal: SettingItem, dishes: RecipeSummary[], cachedSlots: Map<string, PlanSlot>, onChoose(dishId), onClose }`. Owns the history request, pool, page and query state.
- `frontend/src/components/plan/DishPanel.tsx`: props `{ date, meal, dishId, dishes, onRemove, onClose }`.
- `frontend/src/pages/PlanPage.tsx`: state `sheet: { kind: "picker"; date; meal } | { kind: "panel"; date; meal; dish } | null`, `saving: Set<string>` (slot keys), `saveError: boolean`, and split `loadError` (plan, clearable) from `metaError`. `DayCard` gets `onAdd(date, meal)`, `onOpenEntry(date, meal, dish)` and `saving`. A `save(date, meal, body)` helper does the PUT, updates the cache or sets `saveError`, and clears the `saving` key in `finally`.
- Moving `EntryChip`/`DayCard`/`RangeBar` into `components/plan/` is fine but not required.
- Tailwind only, prototype colours (accent `green-700`, accent-soft `#e7f2e5`/`green-50`, lines `gray-200`, warning `red-700`/`#b4542f`-ish).

### Strings (new in this feature, nothing else visible)

`+`, `<meal>, <monthDay>: étel hozzáadása`, `Bezárás`, `×`, `Javaslat · rég nem volt`, `↻ Keverés`, `Keverés`, `még nem volt`, `aznap is van`, `<n> napja volt`, `<n> nap múlva lesz`, `Étel keresése`, `Keresés a mentett ételek között…`, `Ide illik`, `Minden más`, `✓`, `Nincs ilyen mentett étel.`, `Betöltés…`, `Étel szerkesztése`, `Eltávolítás innen`, `A változást nem sikerült menteni.`

## Test plan

- `frontend/src/lib/picker.test.ts` (new, 10 tests): `normalizeTitle`; `matchDishes` with empty query (fit/rest split and Hungarian order, two meals), case/accent-insensitive substring, no match and caller's objects; `withPlacement` on missing/empty slot, appending with overrides and leftovers kept (input not mutated), no duplicate placement but allowed next to a leftovers entry of the same dish, clears not cooking; `withoutPlacement` removal keeping order and leftovers, last entry → `[]`, no-op, missing slot.
- `frontend/src/lib/suggest.test.ts` (+1 test): `suggestionReason` for null, 0, past and future offsets.
- `frontend/src/pages/PlanPage.picker.test.tsx` (new, 21 tests), with an in-memory backend stub (PUT stores, GET reads; unmount + render = reload), `today="2030-03-06"`, seven dishes (1 Gulyásleves, 2 Lecsó, 3 Rizs is-side, 4 Pörkölt needs-side for ebéd/vacsora, 5 Palacsinta reggeli/uzsonna/vacsora, 6 Rakott krumpli, 7 Tükörtojás reggeli):
  - opening: add button names, 24 of them with one not-cooking row, none on that row; dialog name, `aria-modal`, searchbox, close by `Bezárás` and Escape without PUT; bottom-sheet/modal classes;
  - suggestions: history request URL (`start=2030-01-05&end=2030-05-05`), ranking `[4, 6, 2]` with reasons; shuffle to `[1]` and back; no shuffle with three suggestions (Tízórai); side mode offers only Rizs; choosing a suggestion closes, PUTs and shows the chip and `1/5`;
  - search: result order `[1, 2, 4, 6, 3, 5, 7]` with `Ide illik`/`Minden más`, suggestions hidden while typing and back when cleared, single group has no headings; a side found by search and added; Enter adds the first match; `Nincs ilyen mentett étel.`; already-placed dish disabled with ✓, leftovers of a dish don't disable it;
  - adding: two dishes into one slot, second PUT body, both chips after reload; existing overrides/leftovers preserved in the body and on screen; adding on a past day; PUT failure → `A változást nem sikerült menteni.` and no chip;
  - dish panel: chip is a button; panel heading and `Étel szerkesztése` link; `Eltávolítás innen` PUTs the remaining entries, chip gone, still gone after reload; removing the last dish → `entries: []`, `0/5`; `Bezárás` saves nothing; leftovers chips are not buttons;
  - load error cleared by a later successful plan load (the feature-8 bug).
- `frontend/src/pages/PlanPage.test.tsx` (1 assertion changed): the line asserting "no buttons inside the cards" now asserts that a placement chip is a `BUTTON`. Test count unchanged (15).
- Current run: 33 tests fail for the missing implementation (21 picker page tests, 10 picker lib, 1 `suggestionReason`, 1 `PlanPage.test.tsx`), 130 pass.

## Acceptance criteria

- [ ] `cd frontend && npx vitest run` passes: **163 tests in 13 files** (131 before + 10 + 1 + 21), with no test file edited.
- [ ] `cd frontend && npm run build` passes (type check, tests included).
- [ ] No backend file changed (`git status backend` clean apart from ignored files).
- [ ] Manual, on a copy of the real database (dishes 1 `Bread` and 2 `majom`, the five default meals, team `[{"id":"me","name":"Én"}]`, empty plan). Run from the repo root. Check the ports are free first: `lsof -nP -iTCP:8768 -sTCP:LISTEN` and `lsof -nP -iTCP:5183 -sTCP:LISTEN` print nothing (8000 is taken by an unrelated process; pick others if busy).
  1. `mkdir -p backend/data/scratch && cp backend/data/app.db backend/data/scratch/kifli-picker.db`
  2. `cd backend && KIFLI_APP_DB=data/scratch/kifli-picker.db uv run uvicorn app.main:app --host 127.0.0.1 --port 8768`
  3. Seed dishes and history (another terminal, macOS `date`):
     ```sh
     H='content-type: application/json'; B=http://127.0.0.1:8768/api
     curl -s -X POST -H "$H" -d '{"title":"Rizs","servings":2,"side":"is_side"}' $B/recipes
     curl -s -X POST -H "$H" -d '{"title":"Pörkölt","servings":4,"side":"needs_side","meals":["ebed","vacsora"]}' $B/recipes
     curl -s -X POST -H "$H" -d '{"title":"Lecsó","servings":4}' $B/recipes
     curl -s -X POST -H "$H" -d '{"title":"Rakott krumpli","servings":4}' $B/recipes
     curl -s -X PUT -H "$H" -d '{"entries":[{"dish":1}]}' $B/plan/$(date -v-1d +%F)/vacsora
     ```
     (ids 3–6; Ebéd now has five non-side candidates, so the shuffle button shows.)
  4. `cd frontend && KIFLI_API_PROXY=http://127.0.0.1:8768 npx vite --host 127.0.0.1 --port 5183 --strictPort`
  5. Open `http://127.0.0.1:5183/` at 390×844. Tap today's Ebéd `+` (or in the console: `document.querySelector('[aria-label^="Ebéd, "][aria-label$="étel hozzáadása"]').click()`): a bottom sheet fills the width at the bottom; suggestions show three dishes with `még nem volt` reasons, `Bread` (eaten yesterday) is not among the first three; `↻ Keverés` shows the rest (`Bread · 1 napja volt` among them). No horizontal scroll (`document.documentElement.scrollWidth <= 390`).
  6. Choose `Pörkölt`: the sheet closes, the chip appears, the counter shows `1/5`. Open the same `+` again: suggestions show only `Rizs`. Close, open again, type `lecs` in the search and choose `Lecsó`. Reload the page: Ebéd shows `Pörkölt` and `Lecsó`; `curl -s "$B/plan?start=$(date +%F)&end=$(date +%F)"` lists both.
  7. On tomorrow's Vacsora: `+`, type `riz`, choose `Rizs` (a side, never suggested there) — it is added.
  8. Tap the `Lecsó` chip: the panel shows `Lecsó`, `Étel szerkesztése` and `Eltávolítás innen`. Tap `Eltávolítás innen`: the chip disappears; after a reload it is still gone.
  9. At 1280×800, the picker is a centred modal ~28rem wide; Escape and a click on the dark backdrop close it.
  10. Stop both servers; `rm backend/data/scratch/kifli-picker.db`.
