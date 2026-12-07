# The switch in the backend

Status: done

Milestone 4, feature 1. Feature list and milestone decisions: `docs/milestones/04-kifli-switch/README.md`. Plan: `docs/plan.md` (Milestone 4). Existing Kifli endpoints and gateway: `docs/recipe-cart-app.md`.

## Goal

One environment variable, `KIFLI_ENABLED`, turns the Kifli integration on or off, and it is off unless set. The backend reads it at startup, reports it through one endpoint that the frontend reads on load (features 2–4), and with it off creates no Kifli gateway, never touches `kifli_auth.json`, and answers 404 on the Kifli and cart endpoints. Everything else (dishes, settings, plan, the two shopping *plan* endpoints) works the same either way.

## Non-goals

- Any frontend change (features 2–4 consume `GET /api/config`).
- Changing ingredient validation. A `source: "kifli"` ingredient still needs a `kifli_product` and an amount, on and off; linked products are stored and returned unchanged when off.
- Removing or hiding Kifli data (linked products, `ordered` markers, `kifli_product` prices) in any response when off.
- Changing the switch at runtime or from the UI. It is read once, when the module-level app is built.
- Changing any existing test.

## Behavior

### Reading the variable

`kifli_enabled(env)` is on exactly when `env["KIFLI_ENABLED"]`, with surrounding whitespace stripped and lowercased, is `"1"` or `"true"`. Anything else is off: unset, empty, `"0"`, `"false"`, `"yes"`, `"on"`, `"2"`, … (milestone decision 2).

### State endpoint (always present)

`GET /api/config` → `200 {"kifli_enabled": true | false}`.

- `true` when the app was built with a gateway, `false` without one. It says nothing about the Kifli *connection*; that stays `GET /api/kifli/status` (only when on).
- The object has exactly this one key today. Later keys may be added; clients must ignore unknown keys.

### With Kifli off

- These routes are **not registered**, so they answer FastAPI's own `404 {"detail": "Not Found"}` for any method, query or body (no 422 for a missing `q` or a bad body, no 501, no redirect):
  - `GET /api/kifli/status`, `GET /api/kifli/search`, `GET /api/kifli/products/{product_id}`, `GET /api/kifli/login`, `GET /api/kifli/callback`
  - `POST /api/shopping/cart`, `POST /api/shopping/range/cart`
- `POST /api/shopping/plan` and `POST /api/shopping/range/plan` keep working with the same validation and errors (`404 recipe_not_found…`, `422 bad_range`, `422` body errors). `refresh: true` is accepted and ignored: the plan uses the prices and stock stored on the ingredients (dish or placement override), and the gateway is never called (milestone decision 1).
- Recipes, settings and plan endpoints behave exactly as when on. A linked ingredient (`source: "kifli"` with a product) can be created, renamed and saved and comes back unchanged; an `ordered` marker sent back unchanged with `PUT /api/plan/{day}/{meal}` stays `true`.
- Building the module-level `app` creates no `McpKifliGateway` and neither reads nor writes `backend/data/kifli_auth.json` (or creates it).

### With Kifli on

Everything behaves as after milestone 3; `GET /api/config` says `true` (also when Kifli is not connected). All existing tests pass unchanged.

## Design

### `backend/app/main.py`

- Add, at module level:

  ```python
  def kifli_enabled(env: Mapping[str, str]) -> bool:
      return env.get("KIFLI_ENABLED", "").strip().lower() in {"1", "true"}
  ```

  (`from collections.abc import Mapping`.) Tests call it with plain dicts; `_default_app` passes `os.environ`.

- `create_app(db_path: str, gateway: KifliGateway | None, today: Callable[[], date] = date.today) -> FastAPI`. **`gateway is None` means Kifli is off.** Reason: the off state then cannot reach a gateway by construction, and every existing caller (`create_app(db, FakeGateway(), …)`) stays on with no change. No separate flag.

- Add `GET /api/config` returning `{"kifli_enabled": gateway is not None}` (a small pydantic model `AppConfig(kifli_enabled: bool)` or a dict; the response JSON must be exactly that object). Put it in its own `# --- Config ---` section near the top.

- Register `POST /api/shopping/cart`, `POST /api/shopping/range/cart` and the whole `# --- Kifli ---` section only inside `if gateway is not None:`. Not registering them (rather than raising 404 inside each handler) is what makes a bad body or a missing `q` also answer 404. Keep `cart_lock` and the `KifliNotConnected` handler as they are (harmless when off).

- In `_plan`, refresh only when there is a gateway: `if refresh and gateway is not None and await gateway.is_connected():`. Nothing else in `_plan` / `_range_plan` changes.

- `_default_app()`:

  ```python
  def _default_app() -> FastAPI:
      db_path = os.environ.get("KIFLI_APP_DB", str(DATA_DIR / "app.db"))
      gateway = None
      if kifli_enabled(os.environ):
          from app.kifli.mcp_gateway import McpKifliGateway
          gateway = McpKifliGateway(str(DATA_DIR / "kifli_auth.json"))
      return create_app(db_path, gateway)
  ```

  Read `DATA_DIR` and `os.environ` inside the function (tests monkeypatch `main.DATA_DIR`, `KIFLI_APP_DB`, `KIFLI_ENABLED`, and `app.kifli.mcp_gateway.McpKifliGateway`, then call `main._default_app()`). The import stays lazy and must reference the module attribute at call time (`from app.kifli.mcp_gateway import McpKifliGateway` inside the function does). `app = _default_app()` stays at module level.

### Docs

- `README.md`: add `KIFLI_ENABLED` to the environment variable table: default off (unset), on with `1` or `true` (any case), purpose "Turns the Kifli integration on: product links, shopping and the cart". Under "Running locally", say the app starts with Kifli off and show how to run the backend with it on, e.g. `KIFLI_ENABLED=1 uv run uvicorn app.main:app --reload --port 8000`. Reword the "To order from Kifli, connect your account…" sentence so it applies to Kifli on. Mention that the intro's cart filling needs Kifli on (one short clause is enough).
- `docs/recipe-cart-app.md`: add `GET /api/config` to the API section; note that the Kifli endpoints and both cart endpoints exist only with `KIFLI_ENABLED` on (404 otherwise) and that `refresh` is ignored when off; update the `main.py` line in the file tree to `create_app(db_path: str, gateway: KifliGateway | None)` with "None = Kifli off".

## Test plan

New file `backend/tests/test_kifli_switch.py` (existing tests stay untouched and cover "on" against `FakeGateway`):

- `kifli_enabled`: on for `1`, `true`, `True`, `TRUE`, `tRuE`, ` true `, `1\n`; off for empty, `0`, `false`, `False`, `yes`, `on`, `2`, `enabled`, `truee`, and unset.
- `GET /api/config`: `{"kifli_enabled": false}` with `create_app(db, None)`; `true` with a `FakeGateway`, also when not connected.
- Off: each Kifli endpoint and both cart endpoints (including a search with no `q` and a range cart with an empty body) → `404 {"detail": "Not Found"}`. On: status, search and product details still answer.
- Off: a linked ingredient saves, renames and reads back with its product; a dish saved off keeps its product when the same DB is opened on.
- Off: `/api/shopping/plan` with `refresh: true` uses stored prices, for dish ingredients and placement overrides; `/api/shopping/range/plan` works with `refresh` true and false; `bad_range` still 422.
- An `ordered` marker set by an on app survives a slot save by an off app.
- `_default_app()` with `KIFLI_ENABLED` unset or `0` constructs no `McpKifliGateway`, creates no `kifli_auth.json` (also after a request), and its config says off; with `1`, `true`, `True` it constructs exactly one with `DATA_DIR / "kifli_auth.json"` and config says on.

## Acceptance criteria

- [ ] `cd backend && uv run pytest` passes: all of `tests/test_kifli_switch.py` and every existing test, none edited.
- [ ] `cd frontend && npx vitest run && npm run build` still pass (no frontend change expected).
- [ ] `create_app`'s gateway parameter is `KifliGateway | None`; nothing outside `_default_app` constructs `McpKifliGateway`.
- [ ] README lists `KIFLI_ENABLED` with its default (off) and accepted values, and shows how to run the backend locally with Kifli on.
- [ ] `docs/recipe-cart-app.md` documents `GET /api/config` and the off behaviour.
- [ ] Manual: `cd backend && uv run uvicorn app.main:app --port 8000` with no env vars → `curl -s localhost:8000/api/config` prints `{"kifli_enabled":false}`, `curl -si localhost:8000/api/kifli/status` is `404`, and `backend/data/kifli_auth.json` is not created if it didn't exist. Restarted with `KIFLI_ENABLED=1` → config says `true` and `/api/kifli/status` answers `200`.
