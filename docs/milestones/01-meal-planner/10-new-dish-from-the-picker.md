# 10. New dish from the picker

Status: done

Milestone 1, feature 10. Feature list: `README.md` in this folder. Builds on feature 9 (`09-dish-picker-add-and-remove.md`: `DishPicker`, `DishPanel`, `Sheet`, `lib/picker.ts`, `save()` in `PlanPage`) and feature 2 (a dish can be created with only a title and servings). Wording: `docs/hungarian-ui.md`. The prototype has no "new dish" control; this spec defines it.

## Goal

When the picker's search text names a dish that doesn't exist yet, offer to create it. One tap creates a dish with just that name (default servings, no ingredients, steps, meals or side), places it in the slot, and opens its dish panel, whose `Étel szerkesztése` link leads to the full editor at `/etelek/<id>`. The dish is an ordinary saved dish: it shows in the dish list and in later pickers.

## Non-goals

- Any backend change. `POST /api/recipes` already accepts a title-only body (feature 2).
- Choosing meals, side or servings while creating. The editor does that.
- Renaming, merging or de-duplicating dishes beyond the exact-name rule below.
- Undo. `Eltávolítás innen` in the opened panel removes the placement; the dish itself stays (deleting it is the editor's job).
- A new-dish control anywhere other than the picker's search results (e.g. on the empty-search list).
- Changing the dish list page or the editor, apart from the editor using the shared default servings constant.

## Behavior

"Today" and the fixtures are as in feature 9: tests use `today="2030-03-06"` and the seven dishes (1 Gulyásleves, 2 Lecsó, 3 Rizs, 4 Pörkölt, 5 Palacsinta, 6 Rakott krumpli, 7 Tükörtojás); the next created id is 8.

### The offer

- Let `title = newDishTitle(dishes, query)` (see Design). It is the trimmed query, or `null` when the trimmed query is empty or equals some dish's title under `normalizeTitle` (case, accents and surrounding spaces ignored). So `lecso` offers nothing (Lecsó exists), but `Lecs` and `Halászlé` are offered.
- When `title` is not null, the results group (`Összes étel`) ends with a button, after every `fit`/`rest` result (and after their headings):
  - `<button type="button" data-new-dish>` whose accessible name is exactly `Új étel: „<title>”` (Hungarian quotes U+201E and U+201D). Markup: `<span aria-hidden="true">+</span>` then the text `Új étel: „<title>”` in one text node or element. Accent colour (`text-green-700`), same item padding as the results, a thin top border (`border-t border-gray-200`) when there are results above it. Long names wrap (`break-words`, no horizontal scroll at 390px).
  - It is never disabled.
- `Nincs ilyen mentett étel.` now shows only when there are no results **and** no offer (in practice: no saved dishes at all and an empty search). With a typed name that matches nothing, the offer replaces that text.
- The suggestions group keeps its feature-9 rule (hidden while the search has text), so the offer never sits next to suggestions.

### Enter

- Enter in the search box chooses the first enabled result as before. When there are **no results at all** (`fit` and `rest` both empty) and there is an offer, Enter creates the new dish. When there are results but all are disabled, Enter does nothing (no accidental creation from a partial name).

### Creating

Clicking the offer (or the Enter case above) for slot `{date, meal}`:

1. Close the picker at once and mark the slot as saving (its `+` and chips disabled, as in feature 9) for the whole sequence.
2. `api.createRecipe(newDishBody(title))` → `POST /api/recipes` with exactly
   `{ "title": "<title>", "servings": 4, "steps": [], "notes": "", "ingredients": [], "meals": [], "side": "none" }`.
3. On success: add the returned dish to the page's dish map as a `RecipeSummary` (`id`, `title`, `servings`, `ingredient_count: ingredients.length`, `updated_at`, `meals`, `side`), so chips, later pickers and search know it without reloading the list. Then save `withPlacement(<cached slot at this moment>, id)` with the feature-9 `save()` path (`PUT /api/plan/<date>/<meal>`). The POST happens strictly before the PUT.
4. When the PUT succeeds, open the dish panel for the new dish in that slot (`{ kind: "panel", date, meal, dish: id }`) — but only if no sheet is open at that moment (don't replace a picker or panel the user opened meanwhile). The panel is the feature-9 one: heading with the title, `Étel szerkesztése` → `/etelek/<id>`, `Eltávolítás innen`.
5. Errors:
   - POST fails: no PUT, the slot and dish list are unchanged, no sheet opens, and an alert (`role="alert"`) shows `Az ételt nem sikerült létrehozni.` (Covers a 422 for a title over 200 characters, too.)
   - PUT fails (after a successful POST): the dish stays created and in the dish map; the slot is unchanged; the feature-9 alert `A változást nem sikerült menteni.` shows; no panel opens.
   - Both alerts are cleared by the next successful save (as `saveError` is today); they can share one element with the message as state, or be two elements — but never both shown for one failure.
6. The saving mark is cleared in `finally`, whatever happened.

### Afterwards

- The dish list (`/etelek`) shows the new dish (it reads `GET /api/recipes` on mount; nothing to change there).
- `/etelek/<id>` opens it in the editor with `Név` = the title and `Adag` = 4.
- After a reload the placement is there and the search finds the dish (and no longer offers to create the same name).

## Design

### `frontend/src/lib/picker.ts` (stubs in place)

```ts
export const DEFAULT_SERVINGS = 4; // already set; the dish editor's initial "Adag" uses it too

export function newDishTitle(dishes: PickerDish[], query: string): string | null;
// t = query.trim(); null when t === "" or some dish has normalizeTitle(d.title) === normalizeTitle(t); otherwise t.

export function newDishBody(title: string): RecipeIn;
// { title, servings: DEFAULT_SERVINGS, steps: [], notes: "", ingredients: [], meals: [], side: "none" }
```

Pure, so the naming rule is tested without React. Exact (normalized) equality rather than "no substring match" so that a new dish whose name is part of an existing one (`Rizs` vs `Rizses hús`) can still be created.

### `frontend/src/pages/DishEditPage.tsx`

`useState("4")` for servings becomes `useState(String(DEFAULT_SERVINGS))` (import from `../lib/picker`). One source for the default.

### `frontend/src/components/plan/DishPicker.tsx`

- New prop `onCreate: (title: string) => void`.
- Compute `newTitle = useMemo(() => newDishTitle(dishes, query), [dishes, query])`.
- Render the offer button at the end of the results group as specified; `onClick={() => onCreate(newTitle)}`.
- Enter: first enabled result → `onChoose`; else if `fit.length + rest.length === 0 && newTitle` → `onCreate(newTitle)`.
- The `Nincs ilyen mentett étel.` paragraph renders only when `fit`, `rest` are empty and `newTitle` is null.

### `frontend/src/pages/PlanPage.tsx`

- `create(sh, title)`: `setSheet(null)`; add the slot key to `saving`; `try { const r = await api.createRecipe(newDishBody(title)); setDishes(prev => new Map(prev).set(r.id, toSummary(r))); ok = await <save the placement> } catch { set the create error } finally { remove the saving key }`; if the save succeeded, `setSheet(s => s ?? { kind: "panel", date, meal, dish: r.id })`.
- Refactor `save()` so it can run inside an outer saving mark and report success (e.g. return `Promise<boolean>`, and let the caller own the `saving` key, or have `save` accept that the key is already set). Keep the existing `choose`/`remove` behavior and tests unchanged.
- Read the slot for `withPlacement` from the freshest cache at the moment the POST resolves (a functional read, e.g. a ref mirroring `slots`), not from the render that opened the picker.
- Error state: replace `saveError: boolean` with `saveError: string | null` (message), or add a second flag. The texts are `SAVE_ERROR` and the new `CREATE_ERROR = "Az ételt nem sikerült létrehozni."`.

### Strings (new in this feature)

`+` (aria-hidden), `Új étel: „<title>”`, `Az ételt nem sikerült létrehozni.`

## Test plan

- `frontend/src/lib/picker.test.ts` (+2 tests, 12 total): `newDishTitle` (empty/blank → null; exact name ignoring case, accents and spaces → null, including `Ántivirág`; trimmed new name returned; partial names `Lecs`, `rizses hús` still offered; empty dish list); `newDishBody` (exact body, `DEFAULT_SERVINGS === 4`).
- `frontend/src/pages/PlanPage.newDish.test.tsx` (new, 6 tests). In-memory backend with dish creation (`POST /api/recipes` assigns max id + 1 and adds it to `GET /api/recipes` and `GET /api/recipes/:id`), plan GET/PUT, `createFails`/`putFails` options; renders `PlanPage today="2030-03-06"`, `DishesPage` and `DishEditPage` under `MemoryRouter` routes `/`, `/etelek`, `/etelek/:id`:
  - offer: `Halászlé` → `Új étel: „Halászlé”` with `data-new-dish`, no results, no "Nincs ilyen…"; `lecso` → Lecsó result, no offer; `Lecs` → result 2 then the offer, in that order; cleared search → no offer; nothing posted;
  - creating by click with `  Halászlé ` (trimmed): exact POST body, PUT body `entries: [place(8)]`, POST before PUT, chip and `1/5`, panel opens with heading, `Étel szerkesztése` → `/etelek/8` and `Eltávolítás innen`;
  - Enter with no match creates; after unmount + render the chip is there, another slot's picker finds `halaszle` (result 8) and offers nothing; one POST in total;
  - editor link opens the editor (`Név` = `Halászlé`, `Adag` = 4, `GET /api/recipes/8`) and `/etelek` lists the dish;
  - POST failure: alert `Az ételt nem sikerült létrehozni.`, no dialog, no PUT, no chip;
  - PUT failure: alert `A változást nem sikerült menteni.`, one POST and one PUT, no dialog, no chip, and a reopened picker finds the new dish (id 8).
- `frontend/src/pages/PlanPage.picker.test.tsx` (1 test rewritten, 21 total): "says so when nothing matches" (which typed `zzz{Enter}`, now a creation) becomes "says so when there are no saved dishes and the search is empty" (stub option `dishes: []`): `Nincs ilyen mentett étel.`, no offer, Enter does nothing, no PUT. It passes today and must keep passing.
- Current run: **8 tests fail** for the missing implementation (2 in `picker.test.ts`, 6 in `PlanPage.newDish.test.tsx`), 163 pass, 171 in 14 files. Type check (`npx tsc -b`) is clean.

## Acceptance criteria

- [ ] `cd frontend && npx vitest run` passes: **171 tests in 14 files**, with no test file edited.
- [ ] `cd frontend && npm run build` passes.
- [ ] No backend file changed.
- [ ] Manual, on a copy of the real database (dishes 1 `Bread` and 2 `majom`, default meals, team of one). Run from the repo root. First check the ports are free: `lsof -nP -iTCP:8769 -sTCP:LISTEN` and `lsof -nP -iTCP:5184 -sTCP:LISTEN` print nothing (8000 is taken by an unrelated process; pick other ports if busy).
  1. `mkdir -p backend/data/scratch && cp backend/data/app.db backend/data/scratch/kifli-newdish.db`
  2. `cd backend && KIFLI_APP_DB=data/scratch/kifli-newdish.db uv run uvicorn app.main:app --host 127.0.0.1 --port 8769`
  3. Another terminal: `cd frontend && KIFLI_API_PROXY=http://127.0.0.1:8769 npx vite --host 127.0.0.1 --port 5184 --strictPort`
  4. Open `http://127.0.0.1:5184/` at 390×844. Open today's Ebéd picker (console: `document.querySelector('[aria-label^="Ebéd, "][aria-label$="étel hozzáadása"]').click()`). Type `bre`: `Bread` is listed and below it `+ Új étel: „bre”`. Type `BREAD` instead: no offer. Type `Halászlé`: only the offer shows; no horizontal scroll (`document.documentElement.scrollWidth <= 390`).
  5. Tap the offer (console: `document.querySelector('[data-new-dish]').click()`): the picker closes, `Halászlé` appears in today's Ebéd row, the counter shows `1/5`, and the dish panel opens with `Étel szerkesztése`. `curl -s http://127.0.0.1:8769/api/recipes` lists `Halászlé` (on this copy its id is 3, the next after `Bread` and `majom`; the test fixture's 8 does not apply here) with `"servings":4`, `"meals":[]`, `"side":"none"`, `"ingredient_count":0`.
  6. Tap `Étel szerkesztése`: the editor at `/etelek/<id>` (the id from step 5, `/etelek/3` on this copy) shows `Név` = `Halászlé`, `Adag` = 4. Go to `Ételek` in the navigation: `Halászlé` is in the list.
  7. Back on the plan, reload: the chip is still there. Open tomorrow's Vacsora picker, type `halaszle`: `Halászlé` is a result, no offer (a partial name such as `halas` still lists `Halászlé` and also offers `Új étel: „halas”`, by the exact-name rule); then type `Gombapaprikás` and press Enter: it is created and placed.
  8. At 1280×800, repeat step 4's offer check in the centred modal.
  9. Stop both servers; `rm backend/data/scratch/kifli-newdish.db`.
