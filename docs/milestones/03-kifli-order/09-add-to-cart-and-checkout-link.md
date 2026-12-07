# Add to cart and checkout link

Status: done

Milestone 3, feature 9. Feature list: `docs/milestones/03-kifli-order/README.md`. Backend endpoint: `05-filling-the-cart-from-the-plan.md` (`POST /api/shopping/range/cart`). The page this builds on: `06-shopping-page-for-a-range.md`, `07-review-screen.md` (pack overrides, total), `08-dishes-without-ingredients-on-the-review.md`. Connect prompt: `docs/milestones/02-dishes-and-ingredients/04-kifli-connection-state.md` and `06-linking-kifli-products-in-the-editor.md` (`KifliConnection`, `useKifliStatus`). Wording: `docs/hungarian-ui.md`.

## Goal

Let the user fill the Kifli cart from the review with one tap: a sticky bottom bar with the total and a `Berakom a Kifli-kosárba` button sends the range, the pack overrides and the include-ordered choice to `POST /api/shopping/range/cart`, then the review is replaced by what went into the cart and a checkout link. Kifli not connected shows the connect prompt; "nothing to order" shows a calm note; any other failure keeps the review as it was so the user can try again.

## Non-goals

- Any backend change (the endpoint is done, feature 5).
- Showing the ordered marker on the plan or clearing it (feature 10).
- Checking the Kifli connection before the tap (no status request on page load; see Design).
- Removing items from the Kifli cart, undoing the ordered marks, or a "shop again" button on the result.
- Reworking the review cards (feature 7) or the dishes-without-ingredients block (feature 8).

## Behavior

### The cart bar

Shown exactly when the plan is loaded (no load error, not loading), the request key is current, the plan has at least one Kifli line (`plan.lines.length > 0`) and there is no success result. Hidden while loading, after a load error, for an empty plan, for a plan with home items only, and after success.

- It is a `<section aria-label="Kosár">` as the **last child** of the page's root `div` (after the review card), with the same sticky classes as `DishEditPage`'s bottom bar: `sticky bottom-0 z-10 -mx-4 space-y-2 border-t border-gray-200 bg-white/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur sm:-mx-6 sm:px-6`.
- From top to bottom: the cart feedback (below, at most one), the all-zero hint, then one row `flex items-center justify-between gap-3`:
  - left: a block whose two children are `<span>Összesen</span>` and `<span>{formatHuf(total)}</span>` (so `getByText("Összesen").parentElement` holds the amount, as the existing review tests read it); `total` = `applyPacks(plan, packOverrides).total_cost`, updated live as packs change;
  - right: the button, `type="button"`, primary style (`min-h-11 rounded-full bg-green-700 px-5 font-medium text-white`, `disabled:opacity-50`).
- When the bar is shown the page passes `showTotal={false}` to `ShoppingPlanView`, so the page shows exactly one `Összesen`. With home items only (no bar) the view keeps its own total, as today.
- **390px:** the bar spans the full width (edge to edge via `-mx-4 px-4`), stuck to the bottom of the viewport while the review is longer than the screen; total left (label small, amount `text-lg font-semibold`), button right, about 73px tall. It is `sticky`, not `fixed`: it takes its own space at the end of the page, so when scrolled to the bottom the last card ends above the bar and nothing is covered; no extra page padding is needed. The safe-area inset is the bar's bottom padding (`max(0.75rem, env(safe-area-inset-bottom))`).
- **1280px:** the same bar inside the page's `max-w-5xl` column (`sm:-mx-6 sm:px-6`), total left and button right on one row, stuck to the bottom of the viewport while the two-column review is longer than the screen.

### The button

- Label `Berakom a Kifli-kosárba`; while the request runs `Kosárba rakom…` (with `…`, U+2026).
- Disabled while the request runs, and when every line has 0 packs after the overrides (`applyPacks(...).lines.every(l => l.packs === 0)`). In the all-zero case the bar shows above the row `Minden tételnél 0 csomag van, így nincs mit a kosárba tenni.` (`text-sm text-gray-600`); raising any line above 0 enables the button and removes the hint.
- Tap → `api.rangeCart({ start, end, pack_overrides: packOverrides, include_ordered: includeOrdered })`: the page's current range, its pack overrides map (only real changes, as kept by `withPackOverride`; `{}` when none) and the include-ordered choice. Exactly these four keys (no `refresh`).
- **Double submit:** a ref (`inFlight`) is set synchronously on the tap and cleared when the request settles; a tap while it is set does nothing. Together with the disabled button, two taps (even in the same tick) send one request.
- While the request runs, the two date inputs are `disabled` too (the request belongs to this range; changing dates mid-request would show a plan built before the marks were written). The pack steppers stay usable; whatever happens to the answer, it is shown for the request that was sent (success replaces the review; failure keeps the edited overrides).
- Starting a request clears any previous cart feedback (busy state replaces it).

### Cart state and when it resets

The cart state (`idle | busy | done | notConnected | nothing | failed`) is tagged with the plan's request key (`${start}|${end}|${includeOrdered}|${attempt}`, the same key the plan load uses) and resets to `idle` when the key changes, using the same "reset during render when the key changed" pattern as the pack overrides. So a date change, an include toggle or a plan reload (`Újratöltöm`, `Újrapróbálom`) clears any result or message, and the plan loads as usual. An answer that arrives for a key that is no longer current is dropped.

### Success (200)

- The review is **replaced** by the result: the review card (`ShoppingPlanView`), the cart bar, the ordered/included note and the dishes-without-ingredients block are not rendered. The heading, `Vissza a tervhez` and the date inputs stay (enabled again).
- Result: a `<section>` (green panel: `rounded-lg border border-green-200 bg-green-50 p-4 space-y-3`) labelled by its `<h2>` `Bekerült a Kifli-kosaradba`, containing:
  - a list `<ul aria-label="Bekerült a Kifli-kosaradba">` with one `<li>` per `added` item, in `added` order, text exactly `<name>: <packs> csomag`. `<name>` is the `name` of the line with that `product_id` in the **response's** `plan.lines` (fallback `Kifli termék <product_id>` if missing). Lines at 0 packs are not in `added`, so they are not listed.
  - when `marked_ordered.length > 0`: `<n> étel megjelölve megrendeltként, a következő bevásárlásból kimarad.`
  - when `checkout_url` is a string: a link `Tovább a pénztárhoz`, `href` = `checkout_url`, `target="_blank"`, `rel="noopener noreferrer"`, styled as the primary button (`inline-flex min-h-11 items-center rounded-full bg-green-700 px-5 font-medium text-white`).
  - when `checkout_url` is `null`: no link of any kind in the panel, instead `A termékek a kosaradban vannak, de a pénztár linkjét nem sikerült lekérni. Nyisd meg a Kiflit, és ott fejezd be a rendelést.` (plain text, not an alert).
- **No reload after success.** The page must not reload the plan when the cart succeeds (no new `POST /api/shopping/range/plan`): the placements are now ordered, so a fresh plan would skip them and show an empty or shortened review instead of the result. The plan effect's dependencies do not change on success, and the success handler must not bump `attempt` or touch the range.
- Changing either date afterwards clears the result and loads the plan for the new range as usual (overrides reset, as today). Going back to the original dates loads that range fresh (now with the ordered placements left out and the `N étel kimaradt…` note); the old result does not come back. A browser reload behaves the same.

### 409 `kifli_not_connected`

- Not an error: no `role="alert"`, no red text. The bar (and review, overrides, total) stays; the button is back to its idle label and enabled.
- The bar shows `<KifliConnection assumeDisconnected promptText={CART_CONNECT_TEXT} />` above the row, where `CART_CONNECT_TEXT` = `A termékeket csak akkor tudjuk a kosaradba tenni, ha csatlakozol a Kifli-fiókodhoz. A csatlakozás új lapon nyílik, utána gyere vissza ide, és nyomd meg újra a gombot.` It shows the existing prompt (bold `A Kifli nincs csatlakoztatva.`, the text above, link `Csatlakozás a Kiflihez` to `/api/kifli/login` in a new tab) **at once**, without waiting for a status answer.
- Its `useKifliStatus` re-checks on window focus (existing behaviour while not connected). When the status says connected, the prompt becomes the existing `Kifli csatlakoztatva` badge. The button is usable throughout; tapping it sends the request again (and clears the prompt).

### 400 `nothing_to_order`

What a second request right after a success gets (e.g. from another tab), or a range whose placements were ordered meanwhile. Not a failure look: a `role="status"` block in the bar, `text-sm text-gray-700`, with `Nincs mit a kosárba tenni: ezeket a napokat közben már megrendelted, vagy nincs bennük rendelnivaló. Töltsd újra a bevásárlást.` and a button `Újratöltöm` (the page's existing `smallButton` style, `min-h-10`) that reloads the plan (`attempt + 1`), which then shows the real state (usually the `N étel kimaradt…` note). The review stays until the reload answers.

### Any other failure

Any other HTTP error (500, 422, …) or a failed `fetch` (network): `role="alert"` in the bar, `text-sm text-red-600`, text `Nem sikerült a kosárba tenni. Semmi nem lett megrendeltként megjelölve, nyugodtan próbáld újra.` The plan, the pack overrides and the total stay exactly as they were, no checkout link, no plan reload, the button back to `Berakom a Kifli-kosárba` and enabled. Retrying is safe for the app's data: the backend marks nothing unless `add_to_cart` succeeded (spec 05 "Atomicity"), so a retry sends the same request and the placements are marked once it works.

## Design

### `frontend/src/api/types.ts`

```ts
// POST /api/shopping/range/cart (docs/milestones/03-kifli-order/05-filling-the-cart-from-the-plan.md).
export interface RangeCartRequest {
  start: string; // YYYY-MM-DD, inclusive
  end: string;
  pack_overrides: Record<number, number>;
  include_ordered: boolean;
}

export interface RangeCartResult {
  plan: RangeShoppingPlan; // built with the overrides; names for the added list come from here
  added: { product_id: number; packs: number }[];
  checkout_url: string | null;
  marked_ordered: SkippedPlacement[];
}
```

The old `CartResult` (hand-picked cart, no longer called since feature 6) may stay; don't reuse it (its `checkout_url` is not nullable).

### `frontend/src/api/client.ts`

`rangeCart: (req: RangeCartRequest) => request<RangeCartResult>("POST", "/shopping/range/cart", req)` next to `planRange`. Errors come back as the existing `ApiError`; use `isKifliNotConnected(err)` for 409 and `err instanceof ApiError && err.status === 400 && err.detail === "nothing_to_order"` for 400. `errorMessage` is not used for the cart (its texts don't fit here) and doesn't change.

### `frontend/src/components/KifliConnection.tsx`

- `KifliConnectPrompt({ text }: { text?: string } = {})`: the explanation paragraph shows `text`, default the existing search text (unchanged for `ProductPicker` and `KifliConnection` without props).
- `KifliConnection({ assumeDisconnected = false, promptText }: { assumeDisconnected?: boolean; promptText?: string } = {})`: when `assumeDisconnected`, a mount effect calls `report(false)` from `useKifliStatus` (which drops the in-flight first status answer and sets `connected` to `false`), so the prompt shows at once; window focus re-checks as before. `promptText` is passed to `KifliConnectPrompt`. Without props it behaves exactly as now. `useKifliStatus` does not change.

Reason: the page knows it is disconnected from the 409, so waiting for (or trusting a stale) status answer would flash nothing; reusing the hook keeps the focus re-check that notices a connection made in the new tab. The page does not call `useKifliStatus` itself, so no status request happens on page load (existing tests assert no other requests).

### `frontend/src/components/ShoppingPlanView.tsx`

New prop `showTotal?: boolean` (default `true`); when `false` the `Összesen` row is not rendered. Nothing else changes.

### `frontend/src/pages/ShoppingPage.tsx`

- Cart state as above: `useState<{ key: string; cart: Cart }>` keyed by `requestKey`, reset during render when the key differs (as `packState`); `useRef(false)` for `inFlight`.
- `shown = applyPacks(plan, packOverrides)` for the bar total and the all-zero check.
- `fillCart()`: guard on `inFlight`, set busy, call `api.rangeCart`, on settle set the matching state only if the state's key is still the one the request was sent for, clear `inFlight` in `finally`.
- Render: date inputs `disabled={busy}`; notes, dishes block and review hidden when `done`; the result section when `done`; the cart bar as the last child.
- The result panel and the bar may live in small components (e.g. `components/CartBar.tsx`, `components/CartDone.tsx`) or inline; the tests only go through the page.
- Header comment: add this spec to the `// Spec:` lines.

### `docs/hungarian-ui.md`

Under the `ShoppingPage` bullet add the cart strings: bar `Összesen`, button `Berakom a Kifli-kosárba` / `Kosárba rakom…`, all-zero hint, result heading `Bekerült a Kifli-kosaradba`, item `<termék>: <n> csomag`, `<n> étel megjelölve megrendeltként, a következő bevásárlásból kimarad.`, link `Tovább a pénztárhoz`, the no-link text, the cart connect text, the nothing-to-order note with `Újratöltöm`, the failure text (all exactly as in "Behavior").

## Test plan

New files (tests only; no stubs were needed):

- `frontend/src/api/client.cart.test.ts` (3): `api.rangeCart` posts exactly the four keys as JSON to `/api/shopping/range/cart` and returns the result; 409 → `ApiError` that `isKifliNotConnected` recognises; 400 `nothing_to_order` → `ApiError` with status and detail.
- `frontend/src/components/KifliConnection.cart.test.tsx` (4): `KifliConnectPrompt text` replaces the explanation and keeps heading and link; `assumeDisconnected` shows the prompt at once and ignores a first status answer of `connected: true`; focus re-checks and shows `Kifli csatlakoztatva`; without props nothing shows until the status says not connected, then the search text (the last two are non-regression and pass already).
- `frontend/src/components/ShoppingPlanView.total.test.tsx` (2): total by default (passes already); none with `showTotal={false}`, lines and home list kept.
- `frontend/src/pages/ShoppingPage.cart.test.tsx` (19), `fetch` stubbed for the range plan, the range cart (queued replies with optional gate / network error) and `GET /api/kifli/status`:
  - bar: sticky classes and safe-area padding, one `Összesen` with `2 245 Ft`, button `min-h-11`, after the review, no cart/status/other requests on load; total follows a `+`; no bar while loading, after a load error, for an empty plan, for home items only (one `Összesen`, from the view); all-zero disables with the hint and a tap sends nothing, `+` enables again.
  - request: the exact body with overrides `{ "75933": 3, "2": 0 }` and `include_ordered: false`; `include_ordered: true` after `Ezeket is beleszámolom`; busy label, disabled, dates disabled, extra taps send nothing; two `click()`s in one tick send one request (the ref guard).
  - success: the added list from the response plan's names (`Tarka görög joghurt 400 g: 3 csomag`, `Tojás: 1 csomag`), checkout link (href, `_blank`, `noopener` and `noreferrer`, `min-h-11`), marked note, review/bar/packs gone, no alert; no plan reload after success; only `added` items listed and no marked note when `marked_ordered` is empty; `checkout_url: null` → the no-link text and no link; a date change clears the result and reloads (`pack_overrides: {}`, packs back to 2).
  - errors: 409 → prompt with cart text and login link in the bar, no alert, overrides kept, button enabled, no checkout link; focus with status connected → badge, then a second tap succeeds; 400 → `role="status"` note (not red) with `Újratöltöm` that reloads the plan and clears the note; 500 → alert in the bar with the failure text, overrides and total (`2 760 Ft`) kept, button enabled, no reload, retry sends the same body and succeeds; network failure → same message; a date change clears the message.

Existing tests: none changed. They must still pass unchanged; the bar's `Összesen` structure keeps `ShoppingPage.review.test.tsx`'s `total()` helper working, and the review tests' `otherCalls` stay empty because the page makes no status request on load.

Run before implementation: `cd frontend && npx vitest run` → **25 failed, 587 passed (612)**, all failures in the four new files and for the missing feature: `api.rangeCart is not a function`, no `region` named `Kosár` / no `Berakom a Kifli-kosárba` button, `KifliConnectPrompt` ignoring `text`, `KifliConnection` ignoring `assumeDisconnected`, `ShoppingPlanView` ignoring `showTotal`. The 3 new tests that pass already are non-regression: `KifliConnection` focus re-check and no-props behaviour, `ShoppingPlanView` default total. A throwaway implementation of this spec passed all 612 and `npm run build`, and was reverted.

## Acceptance criteria

- [ ] `cd frontend && npx vitest run` passes: 612 tests, none edited by the executor; `npm run build` passes.
- [ ] `cd backend && uv run pytest -q` still passes (no backend change).
- [ ] `grep -rn "rangeCart" frontend/src --include=*.ts --include=*.tsx | grep -v "\.test\."` shows the client method and its one use in the page (or a component it renders).
- [ ] `grep -rn "Berakom a Kifli-kosárba\|Tovább a pénztárhoz" frontend/src | grep -v "\.test\."` finds the strings only in the page / its cart components; `grep -n "Berakom a Kifli-kosárba" docs/hungarian-ui.md` finds the new wording entry.
- [ ] `grep -rn "useKifliStatus" frontend/src/pages | grep -v "\.test\."` is empty (no status request on page load).
- [ ] With a faked backend, the button sends the range and the pack overrides, then shows the added products and `Tovább a pénztárhoz` opening in a new tab; 409 shows the connect prompt; any other failure keeps the plan with a message and no link; a second tap while busy sends nothing; at 390px the button is in the sticky bottom bar.
- [ ] Manual check (below) done at 390×844 and 1280×800 with the screenshots looked at.

### Manual check

Headless `playwright-core` (not a project dependency: install it in a scratch folder under `/private/tmp/...`, never in `frontend/`), launching `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome` via `executablePath`. Run the script with the sandbox disabled so it can reach the local server. Port 8000 is held by an unrelated process: do not use it. No backend runs: every `/api/` request is answered by the script, so nothing reaches Kifli and the real Kifli cart is never called. Never touch `backend/data/app.db` or `kifli_auth.json`.

1. Production build, frontend only: `cd frontend && npm run build && npx vite preview --port 5189 --strictPort`. Use `http://localhost:5189` (Vite listens on IPv6 only, so not `127.0.0.1`). Production build because dev mode's StrictMode doubles the first request. Stop the server at the end.
2. In the script compute `TODAY` from the real clock (local date, `YYYY-MM-DD`) and `D(n)` = TODAY + n days. Mock with one `page.route("**/*", …)` handler that handles only requests whose URL pathname starts with `/api/` (`new URL(route.request().url()).pathname.startsWith("/api/")`) and calls `route.continue()` for everything else, counting requests per pathname and recording POST bodies. Answers (`application/json`):
   - `GET /api/settings/meals` → `[{"id":"ebed","name":"Ebéd"}]`; `GET /api/settings/team` → `[]`; `GET /api/recipes` → `[]`; `GET /api/plan` → `[]`; `GET /api/kifli/status` → `{"connected": <state>}` where `<state>` is a script variable, `false` at the start.
   - `POST /api/shopping/range/plan` → for any body: `{ "lines": LINES, "home_items": [], "total_cost": 3235, "dishes_without_ingredients": [], "skipped_ordered": [] }`, `LINES` being three `ShoppingLine`s, each with every field: `product_id`, `name`, `image_url` (`null`), `price`, `textual_amount`, `pack` (`{ "amount", "unit" }` or `null`), `required`, `unit`, `packs`, `leftover`, `cost`, `warnings`, `uses` (each `{ "recipe_id", "recipe_title", "ingredient_name", "amount", "unit", "date" }`):
     - `75933` "Tarka görög joghurt", price 515, textual "400 g", pack `{400, "g"}`, required 500, unit "g", packs 2, leftover 300, cost 1030, warnings `[]`, uses `[{1, "Gulyásleves", "joghurt", 500, "g", D(1)}]`;
     - `2` "Tojás", price 1215, textual "10 db", pack `{10, "pcs"}`, required 6, unit "pcs", packs 1, leftover 4, cost 1215, warnings `[]`, uses `[{3, "Rántotta", "tojás", 6, "pcs", D(2)}]`;
     - `3` "Füstölt trappista sajt szeletelt, nagyon hosszú termék név", price 990, textual "1 csomag", pack `null`, required 150, unit "g", packs 1, leftover `null`, cost 990, warnings `["unknown_pack_size"]`, uses `[{1, "Gulyásleves", "sajt", 150, "g", D(1)}]`.
   - `POST /api/shopping/range/cart` → record the body, wait 800 ms (so the busy state can be seen), then answer from a per-run queue (default: the success below):
     - success `200`: `{ "plan": <the plan above with line 75933 at packs 3, cost 1545, leftover 700, and total_cost 3750>, "added": [{"product_id":75933,"packs":3},{"product_id":2,"packs":1},{"product_id":3,"packs":1}], "checkout_url": "https://www.kifli.hu/rendeles/kosar", "marked_ordered": [{"dish_id":1,"title":"Gulyásleves","date":D(1),"meal":"ebed"},{"dish_id":3,"title":"Rántotta","date":D(2),"meal":"ebed"}] }` (exactly these four keys);
     - no link: the same with `"checkout_url": null`;
     - `409 {"detail":"kifli_not_connected"}`; `400 {"detail":"nothing_to_order"}`; `500 {"detail":"Internal Server Error"}`.
   - "Settle" = wait until the per-pathname counts have not changed for 500 ms.
3. At each viewport (390×844, then 1280×800), a fresh browser context per numbered scenario:
   1. Open `http://localhost:5189/bevasarlas?tol=${D(1)}&ig=${D(3)}`; settle. Expect one range-plan request and no cart or status request. The region `Kosár` is visible; its bounding box bottom equals the viewport height (±1) while the page is scrolled to the top; it shows `Összesen` `3 235 Ft` and the button `Berakom a Kifli-kosárba` (box height ≥ 44). `document.documentElement.scrollWidth <= window.innerWidth`. Screenshot. Scroll to the bottom: the last card's bottom ≤ the bar's top (nothing covered). Screenshot.
   2. Click `Eggyel több: Tarka görög joghurt` (bar total `3 750 Ft`), then the cart button. Right away expect the button `Kosárba rakom…` disabled and both date inputs disabled; click it again. Wait for the heading `Bekerült a Kifli-kosaradba`; settle. Expect exactly one cart request with body `{"start":D(1),"end":D(3),"pack_overrides":{"75933":3},"include_ordered":false}` and still one range-plan request. The list reads `Tarka görög joghurt: 3 csomag`, `Tojás: 1 csomag`, `Füstölt trappista sajt szeletelt, nagyon hosszú termék név: 1 csomag`; `2 étel megjelölve megrendeltként, a következő bevásárlásból kimarad.`; link `Tovább a pénztárhoz` with `href` `https://www.kifli.hu/rendeles/kosar`, `target` `_blank`, `rel` containing `noopener`; no `Kosár` region, no packs input. Do not click the link. Screenshot.
   3. Then fill `Utolsó nap` with `D(4)`; settle. Expect the result gone, a second range-plan request (`end` `D(4)`, `pack_overrides` `{}`) and the bar back.
   4. Queue "no link", click the cart button: the no-link text, no link inside the result section. Screenshot.
   5. Queue `409`, click: the bar shows `A Kifli nincs csatlakoztatva.`, the cart connect text and `Csatlakozás a Kiflihez`; no element with `role="alert"`; the button enabled. Screenshot. Set the status variable to `true`, dispatch `window.dispatchEvent(new Event("focus"))`, settle: `Kifli csatlakoztatva` in the bar.
   6. Queue `400`, click: the nothing-to-order note and `Újratöltöm`, no red text. Click `Újratöltöm`; settle: one more range-plan request, the note gone.
   7. Queue `500`, after clicking `Eggyel több: Tojás` once: click the cart button; expect the failure text as `role="alert"` inside the bar, the egg input still 2, the total unchanged, no link, the button enabled; no extra range-plan request. Screenshot.
4. Look at the screenshots: at 390px the bar is full width at the bottom with the total left and the green button right, the long cheese name wraps in its card and in the result list, the connect prompt fits in the bar without sideways scroll; at 1280px the bar sits under the two-column review inside the page column.
