# Dish editor: meals and side

Status: done

Milestone 1, feature 7. Plan: `docs/plan.md` (Words: "Dish", "Meal"; Milestone 1: "Dishes in this milestone", "Sides in suggestions"). Feature list: `docs/milestones/01-meal-planner/README.md`. Builds on feature 1 (`01-meals-and-team-settings-api.md`, `GET /api/settings/meals`), feature 2 (`02-dish-fields-meals-and-side.md`, the `meals` and `side` fields and their 422s) and feature 6 (`06-app-shell-and-navigation.md`, the `/etelek/...` routes and `DishEditPage`). Wording: `docs/hungarian-ui.md` (already updated by this spec). The prototype (`prototypes/meal-plan/index.html`) has no dish editor; the layout below is this spec's own.

## Goal

Let the user choose, in the existing dish editor, which meals a dish suits and its side setting (none / is a side / needs a side), with the meal choices taken from the meals setting. Today the editor only carries `meals` and `side` through on save. Suggestions (feature 5, used from feature 9) rely on both fields, so they must be editable before the picker arrives.

## Non-goals

- Editing the meals setting itself (feature 14). The editor only reads it.
- Showing meals or side in the dish list (`DishesPage`) or anywhere else.
- Wrapping `PUT /api/settings/meals` or the team endpoints in the API client (features 14 and 15 add those when they need them).
- Any change to the backend, the ingredients UI, Kifli search, validation messages or the rest of the editor's layout.
- Reworking the editor for phones beyond the two new sections (milestone 2).

## Behavior

### Loading

- On mount, for a new dish (`/etelek/uj`) and an existing one (`/etelek/:id`), the editor calls `GET /api/settings/meals` once.
- The form does not wait for it. The existing loading rule is unchanged (an existing dish shows `Betöltés…` until `GET /api/recipes/:id` returns; a new dish renders at once). Until the meals setting arrives, the meals section shows `Betöltés…` inside it in place of the checkboxes.
- If the meals request fails (any error), the meals section shows `Az étkezéseket nem sikerült betölteni.` in red and no checkboxes. The rest of the form, including the side choice, works as normal (see Saving).

### Meals it suits

- A `<fieldset>` with `<legend>Étkezések</legend>`, placed after the `Név` / `Adag` row and before `Hozzávalók`.
- Under the legend, always: the muted hint `Melyik étkezésekhez illik? Ha egyiket sem jelölöd be, mindegyikhez.`
- One checkbox per meal in the meals setting, in the setting's order, each labelled with the meal's `name` (the accessible name is exactly the name, e.g. `Ebéd`). Names come from the setting as it is now (renamed or added meals show their current names).
- A checkbox is ticked when the dish's `meals` contains that meal's id. New dish: none ticked.
- When the meals setting has loaded and no checkbox is ticked, the text `Minden étkezéshez illik.` is shown inside the fieldset. It disappears as soon as one is ticked and comes back when the last one is unticked. It is not shown while loading or after a load error.
- A meal id in the loaded dish that is not in the setting (possible if the setting changed while the page was open, or with a stale database) has no checkbox and is dropped on save.

### Side

- A `<fieldset>` with `<legend>Köret</legend>`, right after the meals fieldset, holding three radio buttons in this order, with exactly these accessible names:

  | Label | `side` value |
  |---|---|
  | `Egyik sem` | `"none"` |
  | `Ez egy köret` | `"is_side"` |
  | `Köret kell mellé` | `"needs_side"` |

- Exactly one is checked: the loaded dish's `side`, or `Egyik sem` for a new dish. The radios share one `name` (e.g. `side`), so they behave as one group.

### Saving

The `POST` / `PUT` body is built as today, with:

- `meals`:
  - meals setting loaded: the ids of the ticked checkboxes **in the meals setting's order**, regardless of the order they were ticked or stored in (e.g. ticking `Vacsora` then `Ebéd` sends `["ebed", "vacsora"]`). No ticks → `[]`. Ids not in the setting are never sent.
  - meals setting not loaded (still loading or failed): the dish's `meals` exactly as loaded (`[]` for a new dish), so a failed request never wipes the stored choice.
- `side`: the checked radio's value.

Nothing else about saving changes: same validation, same navigation to `/etelek` on success, same error display (a backend 422 such as `unknown_meal` shows the existing generic 422 message).

### Layout (390px to desktop)

- Inside each fieldset the options are touch-sized "pill" labels wrapping the input (`<label>` containing the `<input>` and the text), at least 44px tall (`min-h-11`), with a border, laid out `flex flex-wrap gap-2`. Five meals wrap onto two or three lines at 390px; on desktop they fit one line. No horizontal scroll.
- A ticked/checked option is visibly marked beyond the native control (e.g. green border and light green background via `has-[:checked]:` classes). The native checkbox/radio stays rendered (not `sr-only`), so it remains clickable and testable.
- Legend style matches the existing field labels (`text-sm font-medium text-gray-700`); hint and "every meal" text are `text-sm` muted.

## Design

- `frontend/src/api/types.ts`: add
  ```ts
  export interface SettingItem {
    id: string;
    name: string;
  }
  ```
- `frontend/src/api/client.ts`: add `getMeals: () => request<SettingItem[]>("GET", "/settings/meals")` to `api` (next to the recipe calls). Name it `getMeals` (pinned by the test).
- `frontend/src/pages/DishEditPage.tsx`:
  - Remove the "Not editable here yet" comment; keep the `meals` / `side` state.
  - New state: `mealOptions: SettingItem[] | null` (null = not loaded) and `mealsFailed: boolean`.
  - A separate `useEffect(() => { api.getMeals().then(setMealOptions, () => setMealsFailed(true)) }, [])`, independent of the dish load, so neither waits for the other.
  - Toggling a checkbox adds or removes the id in `meals`; the body's `meals` is computed at save time as `mealOptions ? mealOptions.filter(m => meals.includes(m.id)).map(m => m.id) : meals`. Reason: settings order on save keeps the stored list stable and matches how the planner lists meals; filtering against the setting avoids a `422 unknown_meal`.
  - Either inline the two fieldsets or extract small components in the same file (e.g. `MealsField`, `SideField`); no new files needed.
- `docs/hungarian-ui.md`: already lists the new strings under `DishEditPage`. Don't change it further.
- Tailwind classes only, existing green/gray palette, no new dependencies.

## Test plan

vitest + Testing Library, `fetch` stubbed with `vi.stubGlobal`.

- `frontend/src/pages/DishEditPage.test.tsx` (new, 11 tests). Renders `DishEditPage` in a `MemoryRouter` with routes `/etelek/uj`, `/etelek/:id` and a stand-in `/etelek` (`<h1>Ételek</h1>`), against a small stateful fake backend (dishes by id, `POST`/`PUT` store the body, `GET /api/settings/meals`). The meals fieldset is found as `group` "Étkezések", the side fieldset as `group` "Köret".
  1. New dish: calls `GET /api/settings/meals`; five checkboxes named Reggeli … Vacsora in order, all unticked; `Minden étkezéshez illik.` shown.
  2. Renamed/added/reordered setting (`Éjféli nasi`, `Ebédke`) gives exactly those two checkboxes in that order.
  3. Three radios `Egyik sem`, `Ez egy köret`, `Köret kell mellé` in order; `Egyik sem` checked for a new dish.
  4. Create: name, tick `Vacsora` then `Ebéd` (the "every meal" text disappears), `Köret kell mellé`, save → `POST /api/recipes` with `meals: ["ebed","vacsora"]`, `side: "needs_side"`, lands on `/etelek`.
  5. Round trip (README "Done when"): create with two meals and "needs a side", then reopen `/etelek/<new id>` from the fake store → the same two ticked, others unticked, `Köret kell mellé` checked.
  6. Existing dish with `meals: ["vacsora","ebed"]`, `side: "is_side"` shows them; saving unchanged sends `["ebed","vacsora"]` (settings order) and `is_side`.
  7. Unticking every meal shows `Minden étkezéshez illik.` and saves `meals: []`, side unchanged (README "Done when").
  8. Switching the side through all values; saves `none`.
  9. A stored meal id not in the setting (`ejfel`) gets no checkbox and is dropped on save.
  10. Meals setting fails (500): `Az étkezéseket nem sikerült betölteni.`, no checkboxes, no "every meal" text; side still editable; save sends the loaded meals unchanged.
  11. The form (Név, side radios) renders before the meals setting arrives; the meals section shows `Betöltés…`, then the checkboxes.
- `frontend/src/api/client.test.ts` (1 new test): `api.getMeals()` does `GET /api/settings/meals` and returns the array.
- Not testable in jsdom: wrapping and touch size at 390px. Covered by the manual check.

Run before the change: `cd frontend && npx vitest run` → 12 tests fail (the 11 in `DishEditPage.test.tsx`: no `Étkezések`/`Köret` group; the `getMeals` test: `api.getMeals is not a function`), 87 pass, 99 in 9 files. After the change: 99 pass. A throwaway implementation of this spec was used to confirm the tests and `npm run build` pass, then discarded. (The throwaway run printed some React "not wrapped in act(...)" warnings, since the meals request resolves after some tests, e.g. in `App.test.tsx`, have finished their assertions; they are warnings, not failures. Don't edit tests to silence them.)

## Acceptance criteria

- [ ] `cd frontend && npx vitest run` passes: 99 tests in 9 files, with no test changed.
- [ ] `cd frontend && npm run build` passes (type check included).
- [ ] No backend file changed (`git status backend` is clean apart from ignored files).
- [ ] Manual, on a copy of the real database (dishes 1 "Bread" and 2 "majom", the five default meals, no dish has meals yet). Check the ports are free first: `lsof -nP -iTCP:8766 -sTCP:LISTEN` and `lsof -nP -iTCP:5181 -sTCP:LISTEN` print nothing (8000 is taken by an unrelated process; pick other ports if these are busy).
  1. `mkdir -p backend/data/scratch && cp backend/data/app.db backend/data/scratch/kifli-dish-meals.db` (`backend/data/` is gitignored).
  2. `cd backend && KIFLI_APP_DB=data/scratch/kifli-dish-meals.db uv run uvicorn app.main:app --host 127.0.0.1 --port 8766`
  3. In another terminal: `cd frontend && KIFLI_API_PROXY=http://127.0.0.1:8766 npx vite --host 127.0.0.1 --port 5181 --strictPort`
  4. Open `http://127.0.0.1:5181/etelek/1` ("Bread") at 390×844: `Étkezések` shows five unticked pills Reggeli … Vacsora and `Minden étkezéshez illik.`; `Köret` has `Egyik sem` checked. Pills are finger-sized, wrap, and there is no horizontal scroll.
  5. Tick `Vacsora` and `Ebéd`, choose `Köret kell mellé`, `Mentés`. Back on `/etelek`, reopen "Bread": Ebéd and Vacsora ticked, `Köret kell mellé` checked. `curl -s 127.0.0.1:8766/api/recipes/1` shows `"meals":["ebed","vacsora"]` and `"side":"needs_side"`.
  6. Untick both, save, reopen: none ticked, `Minden étkezéshez illik.` shown; the curl shows `"meals":[]`.
  7. Rename a meal on the backend: `curl -s -X PUT -H 'content-type: application/json' -d '[{"id":"reggeli","name":"Reggeli"},{"id":"tizorai","name":"Tízórai"},{"id":"ebed","name":"Ebédke"},{"id":"uzsonna","name":"Uzsonna"},{"id":"vacsora","name":"Vacsora"}]' 127.0.0.1:8766/api/settings/meals`, then open `/etelek/uj`: the third pill reads `Ebédke`.
  8. Repeat step 4's look at 1280×800: the pills sit on one line per fieldset.
