# Navigation and dish list without Kifli

Status: done

Milestone 4, feature 2. Feature list and milestone decisions: `docs/milestones/04-kifli-switch/README.md`. Plan: `docs/plan.md` (Milestone 4). Backend switch (done): `docs/milestones/04-kifli-switch/01-the-switch-in-the-backend.md`, which serves `GET /api/config` → `{"kifli_enabled": bool}`. Wording: `docs/hungarian-ui.md`.

## Goal

The frontend loads the Kifli switch once per app, from `GET /api/config`, and every component reads it from one shared place. With Kifli off, the menu has no `Bevásárlás` entry, the dish list has no `Bevásárlás` button and no connection badge (so it never calls `/api/kifli/status`), and `/bevasarlas` sends the visitor to the plan. With it on, everything stays as it is today. Nothing Kifli shows while the state is still loading, and a state that can't be loaded counts as off (decision 5).

Features 3 (plan page) and 4 (ingredient rows in the dish and override editors) read the same state through the same hook.

## Non-goals

- The plan page's `Bevásárlás tervezése` button and ordered markers (feature 3).
- Ingredient rows, product search, product card and connect prompt in the dish and override editors (feature 4). They keep calling `/api/kifli/status` themselves in this feature.
- `errorMessage`'s `kifli_not_connected` text (only reachable with Kifli on).
- A loading spinner or skeleton. The app renders nothing for the short moment before the state arrives.
- Re-reading the switch during a session (it changes only with a backend restart; a reload picks it up).

## Behavior

### Loading the state

- `App` asks `GET /api/config` once, when it mounts. Moving between pages does not ask again.
- Until the answer arrives, **nothing under the provider renders**: no menu, no page, no page data requests, no Kifli requests. That is how nothing Kifli can flash and the shopping route neither opens nor redirects early.
- Kifli is **on** only when the answer is a 2xx JSON object whose `kifli_enabled` is exactly `true`. Everything else is **off**: `false`, a missing key, a non-boolean (`"true"`, `1`), `null`, a non-object, a non-JSON body, any non-2xx status (404 from an old backend, 500, 502 from the Vite proxy when the backend is down) and a network error (decision 5). Unknown extra keys are ignored.
- In dev, React StrictMode runs the effect twice, so the browser may show two `/api/config` requests. That's accepted; the production build and the tests make one.

### With Kifli off

- Menu (`AppNav`, `nav[aria-label="Fő menü"]`): exactly the links `Terv`, `Ételek`, in that order. Still no menu button.
- Dish list (`DishesPage`): heading `Ételek`, the `Új étel` link, search, filter and rows as today. No `Bevásárlás` link, no `Kifli csatlakoztatva` / `Kifli nincs csatlakoztatva` badge, no `Csatlakozás` link, and no request to `/api/kifli/status`. No text on the page matches `/kifli/i`.
- `/bevasarlas` (with or without `?tol=…&ig=…`) replaces the history entry with `/` (no query): the plan opens with its default range and `Terv` is the current menu entry. `ShoppingPage` never mounts, so no `/api/shopping/…` request is made.

### With Kifli on

Unchanged from today: three menu links `Terv`, `Ételek`, `Bevásárlás` (the last keeps `navShoppingPath`); the dish list shows the `Bevásárlás` link to `/bevasarlas` and the connection badge (one `/api/kifli/status` request); `/bevasarlas…` opens the shopping page with its query kept.

## Design

### `frontend/src/lib/kifliSwitch.tsx` (new; a stub with the final exports already exists)

```tsx
export const KifliSwitchContext = createContext<boolean>(true);
export function useKifliEnabled(): boolean;                     // useContext(KifliSwitchContext)
export function KifliSwitchProvider({ children }: { children: ReactNode }): JSX.Element | null;
```

- `KifliSwitchProvider` holds `useState<boolean | null>(null)`. One `useEffect([], …)` calls `api.getConfig()` and sets `result?.kifli_enabled === true` on success, `false` on any rejection; ignore an answer that arrives after unmount. While the state is `null` it returns `null`; after that it returns `<KifliSwitchContext.Provider value={state}>{children}</KifliSwitchContext.Provider>`.
- **Every component reads the switch with `useKifliEnabled()`. No component fetches `/api/config` itself.** Features 3 and 4 do the same.
- **Default without a provider is `true` (on).** Reason: the ~50 existing component tests render pages (`PlanPage`, `DishEditPage`, `ShoppingPage`, `AppNav`, `DishesPage`, `AppRoutes`) without any provider and pin today's Kifli behaviour, which is "on". With an on default they keep passing unchanged and keep asserting what they assert. The app itself always mounts the provider in `App`, so the default never decides anything in production; decision 5 is handled by the provider. Tests that need off wrap the tree in `<KifliSwitchContext.Provider value={false}>` (unit tests) or `<KifliSwitchProvider>` with a faked `/api/config` (integration).
- The hook returns a plain `boolean`, never a loading state, because the provider withholds its children until it knows. That keeps features 3 and 4 simple: a component never sees an on→off or off→on flip during its life.

### `frontend/src/api/client.ts` and `types.ts`

- `types.ts`: `export interface AppConfig { kifli_enabled: boolean }`.
- `client.ts`: `getConfig: () => request<AppConfig>("GET", "/config")` in `api`. `request` already throws `ApiError` on non-2xx and a `SyntaxError` on a non-JSON body; the provider turns both into off.

### `frontend/src/App.tsx`

- `App` = `<BrowserRouter><KifliSwitchProvider><AppRoutes /></KifliSwitchProvider></BrowserRouter>`. The provider sits inside the router (so it could use router hooks later) and outside `AppRoutes` (so the menu waits too).
- `AppRoutes` reads `useKifliEnabled()`; the `/bevasarlas` route's element is `<ShoppingPage />` when on and `<Navigate to="/" replace />` when off. The other routes don't change. `AppRoutes` keeps its name and export (existing `App.test.tsx` renders it without a provider and stays on).

### `frontend/src/components/AppNav.tsx`

Render the `Bevásárlás` `NavLink` only when `useKifliEnabled()`. Nothing else changes.

### `frontend/src/pages/DishesPage.tsx`

Read `useKifliEnabled()` in `DishesPage`. When off, don't render `<KifliBadge />` (so its effect and status request never run) and don't render the `Bevásárlás` `Link`. When the button row then holds only `Új étel`, keep the same row markup.

### Docs

- `docs/hungarian-ui.md`, `DishesPage` table: note that the badge and `Bevásárlás` button show only with Kifli on.
- `docs/recipe-cart-app.md`: in the file tree, add a `lib/kifliSwitch.tsx` entry (next to `App.tsx, main.tsx`) saying `App` loads `GET /api/config` once through `KifliSwitchProvider` and components read it with `useKifliEnabled()`.

## Test plan

New tests (existing tests are not edited; they keep passing because the default without a provider is on):

- `frontend/src/lib/kifliSwitch.test.tsx`: no provider → on with no request; an explicit context value is read; the provider renders nothing until the answer; on/off/extra key/missing key/string/null bodies; 404, 500, 502, network error and a non-JSON body → off; one request shared by several consumers; a re-render doesn't ask again.
- `frontend/src/App.kifliSwitch.test.tsx` (`AppRoutes` inside `MemoryRouter` + `KifliSwitchProvider`, `fetch` stubbed): off → menu `Terv`, `Ételek`; dish list without `Bevásárlás`, badge or `/kifli/` text and no status request; `/bevasarlas` and `/bevasarlas?tol&ig` land on `/` with no shopping request; a 500 config → off; one config request across navigation. On → three menu links, the dish list's button and badge, the shopping page opens with its query. Loading (config held open) → no Kifli text, no `Bevásárlás`, no status/shopping/plan request, then the on view after it resolves. `App` itself (with `window.history` at `/bevasarlas?…`) loads the switch: off lands on `/`, on opens the shopping page.
- `frontend/src/pages/DishesPage.kifliOff.test.tsx`: `AppNav` + `DishesPage` under `KifliSwitchContext.Provider` with `false` (no Bevásárlás anywhere, no `/kifli/` request, list works) and `true` (menu entry, button, badge, one status request).

## Acceptance criteria

- [ ] `cd frontend && npx vitest run` passes: the three new test files and every existing test, none edited. The suite has at least one known intermittent test (about 1 failure in 10 runs, not in these files); if a failure is outside the three new files and passes on rerun, report it as such rather than changing it.
- [ ] `cd frontend && npm run build` passes (type-check included).
- [ ] `grep -rn 'getConfig\|"/config"' frontend/src | grep -v '\.test\.'` shows only `api/client.ts` (the definition) and `lib/kifliSwitch.tsx` (the one call).
- [ ] `docs/hungarian-ui.md` and `docs/recipe-cart-app.md` updated as above.
- [ ] Manual (don't use port 8000 or the real database; another server may be listening on 8000). Check first that the ports are free: `lsof -nP -iTCP:8765 -iTCP:5199 -sTCP:LISTEN` prints nothing. Then:
  1. `export DB=$(mktemp -d)/app.db`
  2. Off: `cd backend && KIFLI_APP_DB=$DB uv run uvicorn app.main:app --port 8765` and, in another shell, `cd frontend && KIFLI_API_PROXY=http://localhost:8765 npx vite --port 5199 --strictPort`.
  3. Seed one dish: `curl -s -X POST localhost:8765/api/recipes -H 'Content-Type: application/json' -d '{"title":"Gulyásleves","servings":4}'`.
  4. Open `http://localhost:5199/etelek`: menu shows `Terv`, `Ételek`; the list shows `Gulyásleves`, `Új étel`, no `Bevásárlás`, no Kifli badge; the Network tab has no `/api/kifli/status`. Open `http://localhost:5199/bevasarlas?tol=2030-03-08&ig=2030-03-12`: the address becomes `http://localhost:5199/` and the plan shows. Check at a phone width (375 px) and a desktop width.
  5. Stop the backend only and reload `/etelek`: the page shows as off (no Kifli anything; the dish list shows its load error).
  6. Restart the backend with `KIFLI_ENABLED=1 KIFLI_APP_DB=$DB uv run uvicorn app.main:app --port 8765` and reload: the menu has `Bevásárlás`, the dish list shows the `Bevásárlás` button and `Kifli nincs csatlakoztatva` (or `csatlakoztatva`), and `/bevasarlas?tol=2030-03-08&ig=2030-03-12` opens the shopping page.
  7. Stop both servers; delete `$DB`'s folder.
