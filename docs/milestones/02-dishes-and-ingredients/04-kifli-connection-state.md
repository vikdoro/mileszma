# Kifli connection state

Status: done

Milestone 2, feature 4. Feature list: `docs/milestones/02-dishes-and-ingredients/README.md`. Plan: `docs/plan.md` ("Kifli connection: connect and see the connection state from where it is needed. Searching while not connected explains what to do instead of failing."). Backend endpoints: `docs/recipe-cart-app.md` ("Kifli"). Wording: `docs/hungarian-ui.md`.

## Goal

Today a Kifli search while not connected shows the generic red error `A Kifli nincs csatlakoztatva. Csatlakoztasd az Ételek oldalon.`, which sends the user away from the editor (and their unsaved draft). Add one reusable frontend piece that knows the Kifli connection state and, when not connected, explains in Hungarian what to do and offers the login link in a new tab. Use it in the dish editor's product search, minimally; feature 6 reworks that UI and will use the same piece.

## Non-goals

- Backend changes. `GET /api/kifli/status`, `GET /api/kifli/login` and the 409 `kifli_not_connected` already exist.
- Reworking the product search / ingredient row layout (features 5 and 6). Only the error branch of `ProductPicker` changes.
- Checking the status up front in the editor (feature 6: "the product search area shows the connect explanation").
- Replacing the `KifliBadge` on `DishesPage` or changing `ShoppingPage`'s cart error. Both keep their current behaviour and tests. `errorMessage()` is unchanged (ShoppingPage still uses its `kifli_not_connected` text for the cart 409).
- Noticing a connection made in another tab automatically. The user retries the search.

## Behavior

### `isKifliNotConnected(err: unknown): boolean` (`frontend/src/api/client.ts`)

`true` only for an `ApiError` with `status === 409` and `detail === "kifli_not_connected"`. Anything else (another 409 detail, another status with that detail, a plain `Error`, a `TypeError`, `undefined`) → `false`.

### `KifliConnectPrompt` (`frontend/src/components/KifliConnection.tsx`)

Stateless, fetches nothing. Renders one element with `role="status"` containing, in this order:

| Part | Exact text / attributes |
|---|---|
| First line (own element, bold) | `A Kifli nincs csatlakoztatva.` |
| Explanation (own element) | `Termékeket keresni csak akkor tudsz, ha csatlakozol a Kifli-fiókodhoz. A csatlakozás új lapon nyílik, utána gyere vissza ide, és keress újra.` |
| Link | `Csatlakozás a Kiflihez`, `href="/api/kifli/login"` (use `loginUrl`), `target="_blank"`, `rel="noreferrer"` |

Each text part is a single text node in its own element (tests match them exactly). The link opens a new tab because the OAuth callback redirects to the app root, and the user must not lose the editor's unsaved draft. Styling: a light amber/yellow or gray box (`rounded-md border p-3 text-sm`), link styled as a button with `min-h-10` (40px) `inline-flex items-center px-4`, full width below `sm`, wraps text, no horizontal overflow at 390px.

### `KifliConnection` (same file)

Reads the status with one `GET /api/kifli/status` (`api.kifliStatus()`) on mount.

| State | Renders |
|---|---|
| Loading (request pending) | nothing (`null`) |
| `{connected: false}` | `<KifliConnectPrompt />` |
| `{connected: true}` | an element with `role="status"` and the text `Kifli csatlakoztatva` (same wording and green pill style as `DishesPage`), no link |
| Request fails (any error) | nothing (`null`); a failed status is "unknown", not "not connected", so we don't send the user to log in because the server is down |

Unmounting before the response arrives must not set state (use a cancelled flag). No refetch, no polling. It is not mounted anywhere in this feature; feature 6 mounts it. Keep the status logic inside this file (an unexported hook or effect) unless you need it elsewhere.

### `ProductPicker` in `frontend/src/pages/DishEditPage.tsx`

Add one boolean state, `notConnected`.

- `search()` and `pick()`: at start, as today `setError(null)`, plus `setNotConnected(false)`. In `catch`: if `isKifliNotConnected(e)` → `setNotConnected(true)` and `setResults(null)` (earlier results disappear), no red error; otherwise `setError(errorMessage(e))` as today.
- Render `{notConnected && <KifliConnectPrompt />}` where the red error is rendered now.
- Mid-load: while a search or pick runs, the prompt is hidden (cleared at start) and the `Keresés` button (and result buttons) are disabled, as today. When it ends: results, `Nincs találat.`, the prompt, or the red error.
- The search box keeps its text and stays usable, so after connecting in the new tab the user presses `Keresés` again.
- A pick that answers 409 shows the prompt and picks nothing (no product card). Other pick errors are unchanged.
- Existing editor behaviour and tests are unchanged (`DishEditPage.test.tsx`, 11 tests).

### Wording

Add the new strings to `docs/hungarian-ui.md`: a short `KifliConnection` table (first line, explanation, link, connected text) under "Labels", and note in the `DishEditPage` product search bullet that a 409 `kifli_not_connected` shows the prompt instead of an error.

## Design

- `frontend/src/api/client.ts`: replace the stub `isKifliNotConnected` at the bottom (move it next to `errorMessage`, remove the stub comment).
- `frontend/src/components/KifliConnection.tsx`: replace the stubs; exports `KifliConnectPrompt` and `KifliConnection`, both components (keeps the file components-only for React fast refresh).
- `frontend/src/pages/DishEditPage.tsx`: import `KifliConnectPrompt` and `isKifliNotConnected`; the `ProductPicker` change above, nothing else.
- `docs/hungarian-ui.md`: the wording additions.
- Why a separate prompt and status component: the picker learns "not connected" from the search's 409 and must not fetch the status again; feature 6 wants the status-reading version. Both render the same prompt.
- Why the helper lives in `client.ts`: it's about `ApiError`, next to `errorMessage`.

## Test plan

Vitest, fetch stubbed with `vi.stubGlobal`, async releases wrapped in `act`. Already written; do not edit them.

- `frontend/src/api/client.test.ts` (extended, +6): `isKifliNotConnected` table above.
- `frontend/src/components/KifliConnection.test.tsx` (new, 5): prompt alone (texts, link href/target/rel, no fetch); status `false` → prompt, one `GET /api/kifli/status`; status `true` → `Kifli csatlakoztatva`, no link; renders nothing while loading, then the prompt after release; renders nothing on a 500.
- `frontend/src/pages/DishEditPage.kifli.test.tsx` (new, 5): new dish, ingredient `joghurt` switched to `Kifli`, search `joghurt`:
  - 409 → prompt and link, not the old generic text, no `Nincs találat.`, search box keeps `joghurt`, `Keresés` enabled;
  - 500 → `A kérés nem sikerült (500).`, no prompt (passes today; guards the generic path);
  - 409, then a held retry → prompt hidden and `Keresés` disabled mid-load; release with a result → result shown, no prompt;
  - results, then a 409 → results cleared, prompt shown;
  - result picked, `GET /api/kifli/products/75933` answers 409 → prompt, no `Másik termék` card.

Before the change: 15 new tests fail (6 `not implemented`, 5 `not implemented`, 4 "Unable to find … A Kifli nincs csatlakoztatva."); 1 new test passes. After: frontend **294 tests in 25 files** (was 278 in 23); backend unchanged at 265.

## Acceptance criteria

- [ ] `cd frontend && npx vitest --run` → 294 passed, 25 files.
- [ ] `cd frontend && npm run build` passes (type check included).
- [ ] `cd backend && uv run pytest -q` → 265 passed (untouched).
- [ ] `git diff --stat` touches only `frontend/src/api/client.ts`, `frontend/src/components/KifliConnection.tsx`, `frontend/src/pages/DishEditPage.tsx`, `docs/hungarian-ui.md`, this spec and the README status line (plus the test files already present).
- [ ] Manual check, never needing a real Kifli login. `backend/data/kifli_auth.json` may hold a real token, so the real backend may well be connected: all Kifli calls in the check are answered by `page.route` in the browser and never reach the backend. Do not touch, move or delete `kifli_auth.json`. Run from the repo root; first `lsof -nP -iTCP:8777 -sTCP:LISTEN` and `lsof -nP -iTCP:5192 -sTCP:LISTEN` must print nothing (8000 is held by an unrelated process; pick other free ports if busy).
  1. `mkdir -p backend/data/scratch && cp backend/data/app.db backend/data/scratch/kifli-conn.db`
  2. `cd backend && KIFLI_APP_DB=data/scratch/kifli-conn.db uv run uvicorn app.main:app --host 127.0.0.1 --port 8777`
  3. Another terminal: `cd frontend && KIFLI_API_PROXY=http://127.0.0.1:8777 npx vite --host 127.0.0.1 --port 5192 --strictPort`
  4. One headless `playwright-core` script (install in the scratchpad: `mkdir -p <scratchpad>/pw && cd <scratchpad>/pw && npm i playwright-core`, run with `node` from there), `chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" })`. Before navigating, `page.route("**/api/kifli/**", …)`: `/api/kifli/search?q=joghurt` → first call `409 {"detail":"kifli_not_connected"}` (`content-type: application/json`), second call held until the script releases it with `200 [{"product_id":75933,"name":"Tarka görög joghurt","price":515,"image_url":null,"description":null,"textual_amount":"400 g","pack":{"amount":400,"unit":"g"},"in_stock":true}]`; `/api/kifli/products/75933` → `409 {"detail":"kifli_not_connected"}`; anything else under `/api/kifli/` → `route.abort()` (fails the check if it happens: log it). For each viewport `{width: 390, height: 844}` and `{width: 1280, height: 800}` (fresh page, fresh call counters):
     - a. Open `http://127.0.0.1:5192/etelek/uj`. Type `joghurt` into `Hozzávaló neve (1.)`, click `Kifli` in group `Forrás: joghurt`, type `joghurt` into searchbox `Kifli keresés: joghurt`, click `Keresés`.
     - b. Expect `[role=status]` with `A Kifli nincs csatlakoztatva.` and the explanation text; link `Csatlakozás a Kiflihez` has `href="/api/kifli/login"`, `target="_blank"`; the text `Csatlakoztasd az Ételek oldalon` is absent. Check `document.documentElement.scrollWidth <= window.innerWidth`, the link's bounding box height ≥ 40, and the box fits inside the viewport. Screenshot.
     - c. Click `Keresés` again (the held call): immediately the prompt is gone and `Keresés` is disabled. Release: `Tarka görög joghurt` is listed, no prompt.
     - d. Click the result: the prompt appears again, no `Másik termék` card. Screenshot.
     - Expected output: one line per viewport, e.g. `390: prompt ok, link 40+px, no hscroll, retry ok, pick 409 ok`, and no aborted `/api/kifli/` requests.
  5. Stop both servers; `rm -r backend/data/scratch`.
