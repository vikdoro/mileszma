# App shell and navigation

Status: done

Milestone 1, feature 6. Plan: `docs/plan.md` (Principles: "Planner first", "Responsive"; Words: "Dish / étel"; Milestone 1: Navigation). Feature list: `docs/milestones/01-meal-planner/README.md`. Wording: `docs/hungarian-ui.md` (already updated by this spec to the new strings). UI reference: the `header.bar` of `prototypes/meal-plan/index.html` (title "Étkezésterv").

## Goal

Make the meal plan the home page and give the app a shared shell: a top navigation present on every page, the dish list and editor on their own Hungarian routes, and the word "recept" replaced by "étel" everywhere in the UI. The plan page is a placeholder here; feature 8 fills it. Every later UI feature (7–16) plugs into this shell.

## Non-goals

- The real plan view, date range, settings sheets or summary (features 8, 14, 15, 16).
- Renaming code identifiers in the API layer: `api.listRecipes`, `Recipe`, `RecipeIn`, `RecipeSummary`, backend `/api/recipes` paths and the `recipe` table stay as they are.
- Redirects from the old paths (`/recipes…`, `/shopping`). They fall into the catch-all and land on the plan.
- Changing the shopping page's behaviour or putting it in the navigation (buying is out of scope for milestone 1; the page stays reachable from the dish list).
- Changing the editor's layout, ingredients UI or Kifli search, apart from the strings listed below.
- A hamburger / collapsible menu. Two links fit at 390px.

## Behavior

### Routes

| Path | Page | Notes |
|---|---|---|
| `/` | `PlanPage` (placeholder) | Home. |
| `/etelek` | `DishesPage` (was `RecipesPage`) | Dish list. |
| `/etelek/uj` | `DishEditPage` (was `RecipeEditPage`), new dish | |
| `/etelek/:id` | `DishEditPage`, existing dish | Loads `GET /api/recipes/:id` as today. |
| `/bevasarlas` | `ShoppingPage` | Was `/shopping`. Behaviour unchanged. |
| anything else | `<Navigate to="/" replace />` | Includes `/recipes`, `/recipes/new`, `/shopping`. |

### Navigation

- One `<header>` above `<main>` on every route, containing `<nav aria-label="Fő menü">` with exactly two links, in this order:
  - `Terv` → `/`, current (`aria-current="page"`) only on `/` exactly.
  - `Ételek` → `/etelek`, current on `/etelek` and every path below it (`/etelek/uj`, `/etelek/5`).
  - On `/bevasarlas` neither link is current.
- Use react-router's `NavLink` (`end` on `Terv`), which sets `aria-current="page"` itself. Style the current link visibly differently (e.g. green text / underline or a filled pill), not only by `aria-current`.
- The nav has no buttons and nothing hidden behind a menu: both links are always rendered at every width.
- Left of the links, a non-link app name may be shown (e.g. `Kifli` or nothing); it must not contain "recept". It must not be a heading (`<h1>` belongs to the page).

### Responsive layout

- Header: full width, white background, bottom border (as the prototype's `.bar`), content in the same width container as `<main>`. One row at 390px and on desktop; links are touch-sized (at least 44px tall hit area, e.g. `px-3 py-2.5`/`min-h-11`), with at least 8px between them.
- `<main>`: `mx-auto w-full max-w-6xl px-4 py-6 sm:px-6`. Wide enough for the plan cards of feature 8 to sit side by side.
- The existing pages (`DishesPage`, `DishEditPage`, `ShoppingPage`) keep their narrow reading width by wrapping their root in `mx-auto max-w-3xl`.
- No horizontal page scroll at 390px on any route (check by hand; see acceptance).

### Plan placeholder (`PlanPage`)

- `<h1>Étkezésterv</h1>` and one line of muted text: `Itt lesz a terv. Addig az ételeidet az Ételek oldalon szerkesztheted.` No data loading.

### Wording ("recept" → "étel")

These exact strings are pinned by tests or by `docs/hungarian-ui.md`:

| Where | Old | New |
|---|---|---|
| `index.html` `<title>` | `Receptek` | `Étkezésterv` |
| `DishesPage` `<h1>` | `Receptek` | `Ételek` |
| `DishesPage` button | `Új recept` (→ `/recipes/new`) | `Új étel` (→ `/etelek/uj`) |
| `DishesPage` button | `Bevásárlás` (→ `/shopping`) | `Bevásárlás` (→ `/bevasarlas`) |
| `DishesPage` row link | `/recipes/:id` | `/etelek/:id` |
| `DishesPage` empty list | `Még nincs recept.` | `Még nincs étel.` |
| `DishEditPage` `<h1>` | `Új recept` / `Recept szerkesztése` | `Új étel` / `Étel szerkesztése` |
| `DishEditPage` back link | `Vissza a receptekhez` (→ `/`) | `Vissza az ételekhez` (→ `/etelek`) |
| `DishEditPage` title field label | `Cím` | `Név` (the `<label>` text; the input keeps binding `title`) |
| `DishEditPage` validation | `Adj címet a receptnek.` | `Adj nevet az ételnek.` |
| `DishEditPage` after save / delete | `navigate("/")` | `navigate("/etelek")` |
| `ShoppingPage` back link | `Vissza a receptekhez` (→ `/`) | `Vissza az ételekhez` (→ `/etelek`) |
| `ShoppingPage` empty list | `Még nincs recept.` | `Még nincs étel.` |
| `ShoppingPage` validation | `Válassz legalább egy receptet.` | `Válassz legalább egy ételt.` |
| `errorMessage` `kifli_not_connected` | `… Csatlakoztasd a receptek oldalon.` | `A Kifli nincs csatlakoztatva. Csatlakoztasd az Ételek oldalon.` |

After the change no user-visible text in `frontend/` (rendered text, `<title>`, placeholders, `aria-label`s, `title` attributes) contains "recept" in any case. Code identifiers containing "recipe" are fine.

## Design

- `frontend/src/App.tsx`:
  - `export function AppRoutes()`: renders the header (`AppNav`) and `<main>` with the `<Routes>` above. No router inside, so tests wrap it in `MemoryRouter`.
  - `export function App()`: `<BrowserRouter><AppRoutes /></BrowserRouter>`. `main.tsx` is unchanged.
  - Reason: lets tests drive real routing with `MemoryRouter initialEntries` without touching `window.history`.
- `frontend/src/components/AppNav.tsx` (new): `export function AppNav()`, the `<header>` + `<nav aria-label="Fő menü">` with the two `NavLink`s.
- `frontend/src/pages/PlanPage.tsx` (new): `export function PlanPage()`, the placeholder.
- Renames with `git mv` (history kept), plus the component name inside:
  - `src/pages/RecipesPage.tsx` → `src/pages/DishesPage.tsx`, `export function DishesPage()`.
  - `src/pages/RecipeEditPage.tsx` → `src/pages/DishEditPage.tsx`, `export function DishEditPage()`. Internal variable names (`recipeId` etc.) may stay.
  - The test `src/pages/RecipesPage.test.tsx` has already been moved to `src/pages/DishesPage.test.tsx` by this spec.
- `src/pages/ShoppingPage.tsx`, `src/api/client.ts`, `frontend/index.html`: string changes from the table only.
- `frontend/vite.config.ts`: the dev proxy target becomes the env var `KIFLI_API_PROXY`, defaulting to `"http://localhost:8000"`, so the manual check can point the dev server at a backend on a free port (8000 is held by an unrelated process on this machine). Default behaviour is unchanged. `@types/node` is not installed and `vite.config.ts` is type-checked by `tsc -b`, so don't reference `process` directly and don't add dependencies; read it as `(globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.KIFLI_API_PROXY`.
- `docs/hungarian-ui.md`: already updated by this spec (title, `DishesPage` table, `errorMessage` row, `ShoppingPage` and `DishEditPage` strings). Don't change it further.
- Styling: Tailwind classes only, in the existing green/gray palette. No new CSS file, no new dependencies.

## Test plan

All in vitest + Testing Library, `fetch` stubbed with `vi.stubGlobal`.

- `frontend/src/App.test.tsx` (new, 19 tests), rendering `<AppRoutes />` in `MemoryRouter`:
  - `/` shows `h1` "Étkezésterv"; nav "Fő menü" has `Terv` → `/` (current) and `Ételek` → `/etelek` (not current).
  - The nav holds exactly the links `Terv`, `Ételek`, and no button.
  - Clicking `Ételek` shows `h1` "Ételek" and the dish row, and moves `aria-current`; clicking `Terv` from `/etelek` returns to the plan.
  - `/etelek/uj`: `h1` "Új étel", back link `Vissza az ételekhez` → `/etelek`, `Ételek` current.
  - `/etelek/uj`: the `Név` textbox exists; `Mentés` with an empty name shows `Adj nevet az ételnek.`
  - `/etelek/5`: loads `GET /api/recipes/5`, `h1` "Étel szerkesztése", `Név` holds the title, `Ételek` current.
  - Saving (`PUT`) and deleting (`DELETE`, via `Törlés` → `Igen, törlöm`) dish 5 land on the dish list.
  - `/bevasarlas`: `h1` "Bevásárlás", back link → `/etelek`, `Tervezés` with nothing chosen shows `Válassz legalább egy ételt.`, no nav link current.
  - `/recipes`, `/recipes/new`, `/shopping`, `/nincs-ilyen` redirect to the plan (4).
  - No text matching `/recept/i` in the document body on `/`, `/etelek`, `/etelek/uj`, `/etelek/5`, `/bevasarlas` (5).
- `frontend/src/pages/DishesPage.test.tsx` (moved from `RecipesPage.test.tsx`, 2 tests): heading `Ételek`, `Új étel` → `/etelek/uj`, `Bevásárlás` → `/bevasarlas`, row link → `/etelek/1`, row meta, badge; empty state `Még nincs étel.`, connect link, no "recept" text.
- `frontend/src/app-shell.test.ts` (updated, 1 test): `lang="hu"` and `<title>Étkezésterv</title>`.
- `frontend/src/api/client.test.ts` (updated row): the new `kifli_not_connected` message.
- Not testable in jsdom: widths and overflow. Covered by the manual check.

Run before the change: `cd frontend && npx vitest run` → `src/pages/DishesPage.test.tsx` fails to load (`Failed to resolve import "./DishesPage"`); of the 85 tests that run, 21 fail (the 19 in `App.test.tsx` with "Element type is invalid … got: undefined" because `AppRoutes` doesn't exist, the title test, and the `kifli_not_connected` row) and 64 pass. After the change: 87 tests pass (a throwaway implementation of this spec was used to confirm the tests are satisfiable, then discarded).

## Acceptance criteria

- [ ] `cd frontend && npx vitest run` passes: 87 tests in 8 files, with no test changed.
- [ ] `cd frontend && npm run build` passes (type check included).
- [ ] `grep -rniE 'recept' frontend/index.html frontend/src --include=*.tsx --include=*.ts --include=*.html | grep -v '\.test\.'` prints nothing.
- [ ] `src/pages/RecipesPage.tsx` and `src/pages/RecipeEditPage.tsx` no longer exist; `git status` shows them as renamed to `DishesPage.tsx` / `DishEditPage.tsx`.
- [ ] Manual, on a copy of the real database. Check the ports are free first: `lsof -nP -iTCP:8765 -sTCP:LISTEN` and `lsof -nP -iTCP:5180 -sTCP:LISTEN` print nothing (8000 is taken by an unrelated process).
  1. `mkdir -p backend/data/scratch && cp backend/data/app.db backend/data/scratch/kifli-shell.db` (`backend/data/` is gitignored).
  2. `cd backend && KIFLI_APP_DB=data/scratch/kifli-shell.db uv run uvicorn app.main:app --host 127.0.0.1 --port 8765`
  3. In another terminal: `cd frontend && KIFLI_API_PROXY=http://127.0.0.1:8765 npx vite --host 127.0.0.1 --port 5180 --strictPort`
  4. Open `http://127.0.0.1:5180/` at 390×844 and at 1280×800. Both: the header shows `Terv` and `Ételek` on one row, `Terv` marked current, the page shows "Étkezésterv", no horizontal scroll.
  5. Tap `Ételek`: URL `/etelek`, heading "Ételek", the existing dishes (the copied database holds "Bread" and "majom") listed, `Ételek` marked current. Open "Bread": URL `/etelek/1`, "Étel szerkesztése", field `Név`; `Vissza az ételekhez` returns to `/etelek`. `Új étel` opens `/etelek/uj`. `Bevásárlás` opens `/bevasarlas`, whose back link returns to `/etelek`.
  6. Reload on `/etelek/1` (the dev server serves the SPA on deep links) and open `/recipes`: it lands on `/`.
  7. On every page at 390px, no horizontal scroll and no text saying "recept"; the browser tab title is "Étkezésterv".
