# Recipe → Kifli cart app

## Goal

A personal web app for Viktor's own recipes. Every ingredient is marked either **at home** or **order from Kifli**. An ingredient marked for Kifli is linked to a specific Kifli product, and the app keeps a copy of its name, price, image, description and pack size. To **plan your shopping** you pick several recipes, each with a number of servings. The app adds up each Kifli product across those recipes, works out how many packs to buy and what will be left over (a recipe needs 200 g yoghurt, you buy a 500 g pack, so 300 g is left over), and adds them to your real Kifli cart through the Kifli MCP server. It finishes with a checkout link.

## Non-goals

- Multiple users or app accounts (single user, local only). The only login is Kifli OAuth.
- A pantry or carrying leftovers over to the next shop. Leftovers are only reported.
- Importing recipes from URLs or from Kifli's recipe catalogue, and tags, search or photos on recipes.
- Checkout, timeslots or payment inside the app. The app hands over Kifli's checkout link.
- Removing or changing items already in the Kifli cart. The app only adds.
- Converting between mass, volume and pieces (for example "1 egg = 50 g").
- Deployment. It runs on localhost.

## Behavior

### Units (`backend/app/units.py`)

- Base units are `g`, `ml` and `pcs`. The accepted input units and their conversion factors:
  - `g` 1, `dkg` 10, `kg` 1000 → `g`
  - `ml` 1, `cl` 10, `dl` 100, `l` 1000 → `ml`
  - `pcs` 1 → `pcs`
  - Unit matching ignores case. `db`, `ks` and `piece` are aliases of `pcs`.
- `to_base(amount, unit)` returns `(amount * factor, base)`. An unknown unit raises `ValueError`.
- `parse_textual_amount(text)` reads Kifli's `textualAmount` into a `PackSize(amount, unit)` in base units, or returns `None` when it can't:
  - `"400 g"` → 400 g. `"1 kg"` → 1000 g. `"1,5 l"` → 1500 ml (Hungarian decimal comma). `"0.5 l"` → 500 ml. `"6 db"` → 6 pcs. `"70 g"` → 70 g.
  - Multipacks: `"4 x 125 g"` and `"4x125 g"` → 500 g.
  - Leading and trailing whitespace is ignored. Anything else (`""`, `"1 csomag"`, `"kb. 1 kg"`) → `None`.

### Recipes (stored in Postgres)

Recipe shape (JSON, used by both the API and the frontend):

```json
{
  "id": 1,
  "title": "Tzatziki",
  "servings": 4,
  "steps": ["Grate cucumber", "Mix"],
  "notes": "",
  "ingredients": [
    {"name": "Greek yoghurt", "amount": 200, "unit": "g", "source": "kifli",
     "kifli_product": {"product_id": 75933, "name": "Tarka Natúr görög krémjoghurt",
       "price": 515, "image_url": "https://cdn.kifli.hu/images/grocery/products/75933/75933-1743118135207.jpeg",
       "description": "…", "textual_amount": "400 g", "pack": {"amount": 400, "unit": "g"}, "in_stock": true}},
    {"name": "Salt", "amount": null, "unit": null, "source": "home", "kifli_product": null}
  ],
  "updated_at": "2026-11-15T19:00:00Z"
}
```

Validation (the API returns 422 when a rule is broken):
- `title` is 1–200 characters after trimming. `servings` is an integer of at least 1. `steps` is a list of strings, possibly empty. `notes` is a string, default `""`.
- Every ingredient `name` is 1–100 characters after trimming. `source` is `"home"` or `"kifli"`.
- `amount` is a number above 0, or `null`. `unit` must be a known unit when `amount` is set, and must be `null` when `amount` is `null`.
- `source: "kifli"` requires `kifli_product` and a non-null `amount`. `source: "home"` stores `kifli_product: null`, and any value sent is dropped.
- Ingredient order is kept. `id` and `updated_at` are set by the server, which ignores them in the request.

Endpoints:
- `GET /api/recipes` → `200 [{id, title, servings, ingredient_count, updated_at}]`, sorted by title (case-insensitive).
- `POST /api/recipes` → `201` with the full recipe.
- `GET /api/recipes/{id}` → `200` with the full recipe, or `404`.
- `PUT /api/recipes/{id}` → full replace, `200` with the full recipe, or `404`.
- `DELETE /api/recipes/{id}` → `204`, or `404`.

### Shopping plan (`backend/app/planner.py`, pure function)

Input: `ShoppingRequest {selections: [{recipe_id, servings, ingredients?, date?}], pack_overrides: {product_id: packs}}`. The recipes are passed to the planner already loaded. A selection's optional `ingredients` (a list of dish `Ingredient`s, `null` or absent = the dish's own) replaces the dish's list for that selection only, scaled against the dish's default servings; `[]` contributes nothing. A selection's optional `date` (ISO date, default `null`) is copied to every `Use` it produces.

- `scale = selection.servings / recipe.servings`. Each ingredient amount is multiplied by `scale` and converted to base units.
- The same recipe may be selected twice, and each selection counts separately.
- **Kifli lines**: every `source: "kifli"` ingredient across all selections is grouped by `kifli_product.product_id`. For each group:
  - `required`: the sum of the scaled base amounts of the ingredients whose base unit matches `pack.unit`.
  - When `pack` is known and every ingredient's unit matches it: `packs = ceil(required / pack.amount)`, using a tolerance of 1e-9 so that 2.0000000001 → 2. Then `leftover = packs * pack.amount - required`, rounded to 2 decimals.
  - When `pack` is `null`: `packs = 1`, `leftover = null`, and the warning `"unknown_pack_size"` is added.
  - When some ingredient's unit doesn't match `pack.unit`: `packs = max(1, ceil(required / pack.amount))` over the matching ingredients only, `leftover = null`, and the warning `"unit_mismatch"` is added.
  - When `in_stock` is false: the warning `"unavailable"` is added. The pack count is still worked out.
  - `pack_overrides[product_id]`, when present, replaces `packs` (0 is allowed and means "skip"). Leftover is recalculated from it when it can be known. If the override gives less than `required`, `leftover` is negative. That's a real shortfall and is not clamped.
  - `cost = packs * price`, rounded to 2 decimals.
  - `uses`: one entry `{recipe_id, recipe_title, ingredient_name, amount, unit, date}` per contributing ingredient, holding its scaled amount in base units.
  - Lines are sorted by product name.
- **Home items**: every `source: "home"` ingredient, grouped by (`name` lower-cased and trimmed, base unit or `null`).
  - The output is `{name, amount, unit, recipe_titles}`. `amount` is the scaled base sum, or `null` when every amount in the group is `null`.
  - `name` uses the spelling of the first one seen. `recipe_titles` has no duplicates and keeps first-seen order. Items are sorted by name, ignoring case.
- `total_cost` is the sum of line costs. `warnings` per line is a list of strings, `[]` when empty.
- An empty `selections` gives an empty plan with `total_cost` 0.

ShoppingPlan shape:

```json
{
  "lines": [{"product_id": 75933, "name": "…", "image_url": "…", "price": 515, "textual_amount": "400 g",
             "pack": {"amount": 400, "unit": "g"}, "required": 300, "unit": "g", "packs": 1, "leftover": 100,
             "cost": 515, "warnings": [], "uses": [ … ]}],
  "home_items": [{"name": "Salt", "amount": null, "unit": null, "recipe_titles": ["Tzatziki"]}],
  "total_cost": 515
}
```

`line.unit` is `pack.unit` when the pack is known. Otherwise it's the base unit of the first ingredient in the group.

Endpoints:
- `POST /api/shopping/plan` with a ShoppingRequest body plus an optional `refresh: bool` (default false) → `200` ShoppingPlan.
  - A `recipe_id` that doesn't exist → `404`. `servings < 1` or an invalid item in a selection's `ingredients` → `422`.
  - With `refresh: true` and Kifli connected, the backend first calls `gateway.get_products(ids)` and uses the fresh `price` and `in_stock` values, in this plan only. The ids include products in selections' `ingredients`, which get the fresh values too. Stored recipes aren't changed.
- `POST /api/shopping/range/plan` with `{start, end, pack_overrides?, refresh?, include_ordered?}` → `200` ShoppingPlan plus `dishes_without_ingredients: [{dish_id, title, dates}]` and `skipped_ordered: [{dish_id, title, date, meal}]`. It builds the selections from the contributing placements in the date range (each with its servings, override and date) and reuses the shopping plan above; `start > end` → `422 bad_range`. Placements marked ordered are left out by default and listed in `skipped_ordered` (one item per placement; they are not counted in `dishes_without_ingredients`); `include_ordered: true` shops them too and gives `[]`. See `docs/milestones/03-kifli-order/02-shopping-plan-from-a-plan-range.md` and `docs/milestones/03-kifli-order/04-leaving-ordered-placements-out-of-the-shopping-plan.md`.
- `POST /api/shopping/range/cart` with `{start, end, pack_overrides?, include_ordered?}` (no `refresh`: always refreshed) → fills the Kifli cart from a plan range. It builds the same plan as `POST /api/shopping/range/plan` with refresh, calls `gateway.add_to_cart` once for every line with `packs > 0`, and then marks every placement that became a selection as ordered (one transaction, only after `add_to_cart` succeeded; placements whose products were all overridden to 0, home-only dishes and dishes without ingredients included).
  - It returns `200 {"plan": RangeShoppingPlan, "added": [{"product_id", "packs"}], "checkout_url": str | null, "marked_ordered": [{dish_id, title, date, meal}]}`. `checkout_url` is `null` when fetching it failed after the cart was filled; the marks stay.
  - `start > end` → `422 bad_range`. Kifli not connected → `409 kifli_not_connected`. Nothing to add (including everything already ordered) → `400 nothing_to_order`, nothing marked. Invalid body → `422`. Calls are serialised by a lock. See `docs/milestones/03-kifli-order/05-filling-the-cart-from-the-plan.md`.
- `POST /api/shopping/cart` with the same body → it builds the plan (always with refresh), then calls `gateway.add_to_cart([(product_id, packs)])` for every line with `packs > 0`.
  - It returns `200 {"plan": ShoppingPlan, "added": [{"product_id", "packs"}], "checkout_url": str}`.
  - If Kifli isn't connected → `409 {"detail": "kifli_not_connected"}`. An empty plan → `400 {"detail": "nothing_to_order"}`.

### The Kifli switch

The backend reads `KIFLI_ENABLED` once at startup. Kifli is on when it is `1` or `true` (any case, surrounding whitespace ignored), and off otherwise, including when unset.

- `GET /api/config` → `200 {"kifli_enabled": bool}`, always present. It doesn't say whether Kifli is connected. Clients ignore unknown keys.
- With Kifli off, `/api/kifli/*`, `POST /api/shopping/cart` and `POST /api/shopping/range/cart` aren't registered, so they answer `404 {"detail": "Not Found"}`. No gateway is created and `kifli_auth.json` isn't touched.
- With Kifli off, both shopping plan endpoints still work. `refresh` is accepted and ignored, so they use the stored prices and stock.

See `docs/milestones/04-kifli-switch/01-the-switch-in-the-backend.md`.

### Kifli (backend only; the browser never talks to Kifli)

These endpoints, and both cart endpoints above, exist only with `KIFLI_ENABLED` on (404 otherwise).

- `GET /api/kifli/status` → `{"connected": bool}`.
- `GET /api/kifli/search?q=joghurt` → `200 [KifliProduct]`, at most 5 items. Each has `description: null`, because search doesn't return one. An empty or missing `q` → `422`. Not connected → `409 kifli_not_connected`.
- `GET /api/kifli/products/{product_id}` → `200 KifliProduct` with its description, or `404` when Kifli doesn't know the product.
- `GET /api/kifli/login` → `302` to Kifli's authorize URL. `GET /api/kifli/callback?code=…&state=…` completes OAuth, then sends `302` to `FRONTEND_URL` (default `http://localhost:5173`).
- KifliProduct = `{product_id, name, price, image_url, description, textual_amount, pack, in_stock}`. This is exactly the `kifli_product` object stored on ingredients.

Mapping from MCP tool output (`backend/app/kifli/mapping.py`, pure). These were checked against the live server on 2026-11-15:
- MCP tool results put `{"result": …}` in `structuredContent`. The text content holds the bare payload, as JSON or occasionally plain text. The gateway's `_unwrap` always hands `mapping.py` the `{"result": …}` shape.
- Tool inputs (from the live schemas, which reject unknown properties):
  - `batch_search_products{queries: [{keyword, include_fields}], context}`. `queries` is the only search parameter, so `include_fields` goes **inside** each query.
  - `get_product_details{product_ids, include_description, context}`
  - `add_items_to_cart{items: [{productId, quantity}], context}`
  - `get_checkout_link{context}`
  - `tests/test_mcp_gateway_args.py` pins these shapes.
- `batch_search_products` queries must set `include_fields: ["productName","price","textualAmount","imgPath","inStock"]`. When `include_fields` is given, the server returns only those fields plus `productId`. The response is `result.results[0].products[]`. Map each product as follows:
  - `productId` → `product_id`. `productName` → `name`. `price` → `price` (this is already the customer's final price).
  - `"https://cdn.kifli.hu" + imgPath` → `image_url`, or `null` when `imgPath` is missing.
  - `textualAmount` → `textual_amount`, and `parse_textual_amount(textualAmount)` → `pack`. `inStock` → `in_stock`, default `true`.
  - `description` is `null`. Products with no `productName` are skipped.
- `get_product_details` with `include_description: true` returns `result` as a dict keyed by product-id strings. Map each entry as follows:
  - `name` → `name`. `prices.salePrice` (or `prices.originalPrice` when it's null) → `price`. `description` → `description`. `textualAmount` → `textual_amount` and `pack`.
  - `stock.availabilityStatus == "AVAILABLE"` → `in_stock`. `image_url` is `null`, because details doesn't return `imgPath`. The frontend keeps the image from the search result when it merges in the details.
- `add_items_to_cart` is called with `items: [{productId, quantity}]`. `get_checkout_link` returns the URL; the adapter takes the first `https://…` string found in `result`.
- Every tool call passes `context`: a short sentence with no personal data, for example "Add recipe ingredients to cart."

## Design

```
kifli/
  docs/recipe-cart-app.md
  backend/                 # uv project, Python ≥3.12, FastAPI
    pyproject.toml
    app/
      units.py             # Unit tables, to_base, PackSize, parse_textual_amount
      models.py            # pydantic: KifliProduct, Ingredient, RecipeIn, Recipe, RecipeSummary,
                           #   ShoppingSelection, ShoppingRequest, ShoppingLine, Use, HomeItem, ShoppingPlan
      db.py                # RecipeRepo, PlanRepo, SettingsRepo over Postgres via psycopg, with a connection pool
      planner.py           # plan_shopping(recipes: dict[int, Recipe], req: ShoppingRequest) -> ShoppingPlan
      kifli/
        gateway.py         # KifliGateway Protocol + KifliNotConnected
        mapping.py         # map_search_result(raw) / map_product_details(raw) / extract_checkout_url(raw)
        mcp_gateway.py     # real gateway: mcp SDK streamable HTTP + OAuthClientProvider
      main.py              # create_app(database_url: str, gateway: KifliGateway | None, today, current_household: Callable[[Request], int]) -> FastAPI, None = Kifli off; module-level `app` for uvicorn
    tests/                 # pytest; tests/fakes.py holds FakeGateway
  frontend/                # Vite + React 19 + TS, Tailwind v4 (default theme)
    package.json
    src/
      api/types.ts         # TS mirrors of the JSON shapes above
      api/client.ts        # fetch wrappers for every endpoint (base `/api`, proxied by Vite to :8000)
      lib/format.ts        # formatQuantity, formatHuf
      components/ShoppingPlanView.tsx
      pages/RecipesPage.tsx, RecipeEditPage.tsx, ShoppingPage.tsx
      App.tsx, main.tsx    # react-router: /, /recipes/new, /recipes/:id, /shopping
      lib/kifliSwitch.tsx  # App loads GET /api/config once through KifliSwitchProvider;
                           #   components read it with useKifliEnabled()
```

**Already scaffolded by the planner**:
- Backend: `pyproject.toml` with deps installed via `uv sync`, `app/models.py` (field shapes only; the validation rules still need adding), `app/kifli/gateway.py`, and stubs raising `NotImplementedError` in `units.py`, `planner.py`, `kifli/mapping.py` and `main.py`.
- Frontend: `package.json` with deps installed, `vite.config.ts`, `tsconfig.json`, `src/api/types.ts`, and stubs in `src/lib/format.ts` and `src/components/ShoppingPlanView.tsx`.
- Signatures may gain parameters, but the tested call shapes must keep working.

The `KifliGateway` Protocol (async):

```python
class KifliGateway(Protocol):
    async def is_connected(self) -> bool: ...
    async def search(self, keyword: str) -> list[KifliProduct]: ...
    async def get_products(self, ids: list[int]) -> dict[int, KifliProduct]: ...
    async def add_to_cart(self, items: list[tuple[int, int]]) -> None: ...
    async def checkout_url(self) -> str: ...
    def login_url(self, ...) / handle_callback(code, state)   # only on McpKifliGateway
```

Methods raise `KifliNotConnected` when there's no valid token, and the API turns that into `409`.

**Database**: Postgres, reached through the env var `DATABASE_URL` (default: the local Supabase database, `postgresql://postgres:postgres@127.0.0.1:54322/postgres`). The migrations in `supabase/migrations/` create and change the schema; the app never does. They list the tables. Normal columns keep it easy to query. JSON (`jsonb`) holds the product copy because that shape belongs to Kifli. Every dish, meal, team member, plan slot, entry and history row belongs to a household. The backend resolves the current household in one place (`current_household` in `create_app`, the fixed household 1 until accounts exist). Meal and team ids are unique within a household.

**McpKifliGateway**:
- Uses `mcp.client.streamable_http.streamable_http_client("https://mcp.kifli.hu/mcp", http_client=httpx2.AsyncClient(auth=OAuthClientProvider(...)))`. That's the mcp 2.x API; 1.x had `streamablehttp_client(url, auth=…)`.
- Client metadata: `redirect_uris=["http://localhost:8000/api/kifli/callback"]`, `scope="openid email roles"`, `token_endpoint_auth_method="none"`. The authorization server is `https://identity.kifli.hu`, which supports PKCE and dynamic registration.
- `redirect_handler` stores the authorize URL so `/api/kifli/login` can redirect to it. `callback_handler` waits on an `asyncio.Future` that `/api/kifli/callback` resolves.
- Tokens and the client registration are kept by a file-backed `TokenStorage` at `backend/data/kifli_auth.json` (gitignored), so you stay signed in across restarts.
- It opens one session per request. That's simple, and the volume is tiny.

**Why these choices**:
- Only the backend talks to Kifli, so tokens never reach the browser and there's no risk of CORS problems on `identity.kifli.hu`.
- The planner and mapping are pure functions, so all the arithmetic is tested without network access.
- Pack size is read from `textualAmount` because Kifli doesn't send a structured pack size.
- The product copy is stored on the ingredient so recipes and plans work offline. `refresh` updates prices when you want current ones.

**Frontend pages**:
- `/`: the recipe list, with "New recipe" and "Plan shopping" links, and a Kifli connection badge whose "Connect" link goes to `/api/kifli/login`.
- `/recipes/new` and `/recipes/:id`: a form for title, servings, steps (one per line) and notes, plus an ingredient list with amount, unit select, name and a Home/Kifli toggle.
  - When Kifli is selected, a search box calls `/api/kifli/search`. Results show image, name, price and textual amount.
  - Choosing a result fetches `/api/kifli/products/{id}` to add the description. The search result's image is kept.
  - The chosen product is shown as a card. There are Save and Delete buttons.
- `/shopping`: checkboxes for recipes with a servings input each (default: the recipe's servings), and a "Plan" button that calls `/api/shopping/plan` with `refresh: true`.
  - The result is shown in `ShoppingPlanView`, where each line has a packs input that feeds `pack_overrides`.
  - "Add to Kifli cart" calls `/api/shopping/cart`, then shows the checkout link.

**`ShoppingPlanView`** (props `{plan: ShoppingPlan, onPacksChange?: (productId: number, packs: number) => void}`). For each line it renders:
- an `<img>` with `alt` = the product name, the name, and `textual_amount`;
- a number input labelled `Packs for <name>` with the value `packs`;
- the cost via `formatHuf`;
- "Needs <formatQuantity(required, unit)>";
- the leftover text: `"<formatQuantity(leftover)> left over"` when `leftover > 0`, `"No leftover"` when it's 0, `"Short by <formatQuantity(-leftover)>"` when it's below 0, and nothing when it's null;
- one message per warning: `unknown_pack_size` → "Pack size unknown", `unit_mismatch` → "Units don't match the pack", `unavailable` → "Currently unavailable".

It then shows an "At home" list (`name` and the quantity, or "to taste" when the amount is null) and the "Total" with `formatHuf(total_cost)`.

**`format.ts`**:
- `formatQuantity(amount, unit)`:
  - `g`: below 1000 → `"300 g"`; 1000 or more → kg with up to 2 decimals and no trailing zeros, using a dot: `"1.5 kg"`, `"1 kg"`.
  - `ml`: below 1000 → `"250 ml"`; 1000 or more → `"1.2 l"`.
  - `pcs` → `"3 pcs"`.
  - Below the switch, amounts are rounded to at most 1 decimal with no trailing zero (`"12.5 g"`, `"3 pcs"`).
- `formatHuf(n)` rounds to an integer and groups thousands with a normal space: `"1 215 Ft"`, `"515 Ft"`, `"0 Ft"`.

**Styling**: Tailwind v4 through `@tailwindcss/vite`, with the default theme. `src/index.css` contains only `@import "tailwindcss";`. Don't use `@viktor/design-system`.

## Test plan

Backend (pytest, `backend/tests/`):
- `test_units.py`: conversion factors, aliases, unknown unit, and every `parse_textual_amount` case above.
- `test_planner.py`:
  - the 200 g of a 400 g pack case, and summing across two recipes into an extra pack;
  - servings scaling, and the same recipe selected twice;
  - kg in the recipe against a g pack, and pcs (eggs);
  - unknown pack, unit mismatch, unavailable;
  - overrides, including 0 and a shortfall;
  - home-item grouping and "to taste", cost totals, ordering, and an empty shopping plan.
- `test_kifli_mapping.py`: real response samples captured from the live MCP server, mapped through search, details and checkout-link extraction.
- `test_recipes_api.py`: CRUD, sorting, 404s and every validation rule, through `TestClient(create_app(pg_url, FakeGateway()))`.
- `test_shopping_api.py`: plan, a missing recipe, `refresh` taking the fake gateway's prices, `cart` calling `add_to_cart` with the right packs (and skipping 0), the checkout URL, `409` when disconnected, `400` when empty, and search/product/status endpoints using the fake.

Frontend (Vitest + Testing Library + jsdom, `frontend/src/**/*.test.ts(x)`):
- `lib/format.test.ts`: every case for `formatQuantity` and `formatHuf`.
- `components/ShoppingPlanView.test.tsx`: line rendering, leftover text variants, warnings, home items, total, and the `onPacksChange` callback.

OAuth and `McpKifliGateway` aren't unit-tested. They're checked by hand (see the acceptance criteria).

## Acceptance criteria

- [ ] `cd backend && uv run pytest` passes.
- [ ] `cd frontend && npm test -- --run` passes, and `npm run build` succeeds (tsc + vite).
- [ ] `cd backend && uv run uvicorn app.main:app --reload --port 8000` and `cd frontend && npm run dev` both start. Vite proxies `/api` to `:8000`.
- [ ] By hand: Connect to Kifli → search "joghurt" → attach a product to an ingredient → save the recipe → plan shopping with two recipes → "Add to Kifli cart" → the items appear in the Kifli cart (`get_cart`) and a checkout link is shown.
- [ ] `backend/data/` is gitignored. No tokens or credentials are committed.
