# Dishes without ingredients on the review

Status: done

Milestone 3, feature 8. Feature list: `docs/milestones/03-kifli-order/README.md`. Plan: `docs/plan.md` (Principles: Hungarian only, responsive at about 390px and on desktop). Wording: `docs/hungarian-ui.md`. Builds on: `06-shopping-page-for-a-range.md` (page, range in `?tol&ig`), `07-review-screen.md` (review, `usesText`). Backend list rules: `02-shopping-plan-from-a-plan-range.md` ("`dishes_without_ingredients`") and `04-leaving-ordered-placements-out-of-the-shopping-plan.md`. Editor round trip pattern: `docs/milestones/02-dishes-and-ingredients/09-opening-the-editor-from-a-placement.md`.

## Goal

The range plan already returns `dishes_without_ingredients: [{dish_id, title, dates}]`, but the shopping page ignores it, so a planned dish with no ingredient list silently adds nothing to the shop. Show these dishes in a block above the review, with their days and a one-line explanation that nothing is bought for them, each linking to the dish editor. The editor's back link, save and delete return to the shopping page with the same range; the page remounts and reloads the plan, so a dish that got ingredients drops out of the block.

## Non-goals

- Any backend change. Which dishes are listed (empty dish list, `[]` override, ordered placements skipped unless included) is the backend's decision; the frontend shows the list as received, in the order received.
- Editing a placement's override from this page (the link goes to the dish, not the placement).
- Reopening the block or keeping scroll position on return; pack overrides are not kept across the trip (the page remounts; feature 7 already forgets them on any plan change).
- Changing the plan's own round trip (`/` paths keep `Vissza a tervhez`).
- A count of these dishes in the nav or anywhere else.

## Behavior

### The block

1. Shown only when a plan has loaded (not while loading, not after an error) and `plan.dishes_without_ingredients` is non-empty. An empty list shows no block at all (no heading, no text).
2. Position: after the ordered notes (`… kimaradt …` / `A már megrendelt ételek is benne vannak.`) and before the empty message or the review card. So it is above the review, and visible also when the plan has no lines and no home items.
3. Markup: `<section aria-labelledby=…>` whose `<h2>` is `Hozzávaló nélküli ételek` (so the section is a `region` named that), then `<p>` `Ezekhez nincs hozzávaló, ezért nem veszünk hozzájuk semmit.`, then a `<ul>` with one `<li>` per dish, in backend order (backend sorts by first date, then title).
4. Each `<li>`: a router `<Link to="/etelek/<dish_id>" state={{ from: shoppingPath(range) }}>` whose text is exactly the title, then a muted `<span>` with `datesText(dates)` (e.g. `márc. 8., márc. 10.`). `range` is the range currently shown (the URL's, or the default range when the URL has none or an invalid one), so the way back always carries explicit dates.
5. A dish whose override list is empty is listed because the backend lists it; nothing to do in the frontend (test pins that whatever the backend sends is shown).
6. The include-ordered toggle sends a new request; the block shows that response's list (no extra logic).

### Empty message (decided)

7. The feature 6 empty message `Ezekre a napokra nincs mit venni.` is kept, unchanged and under the same condition (no lines and no home items), and appears below the block. Decided: it says nothing is to be bought, which stays true when the only planned dishes have no ingredients; it does not claim nothing is planned, and the block right above it names the planned dishes and explains why. No total is shown in that case (unchanged).

### Editor round trip

8. `backTarget(state)` (`lib/planLink.ts`) also accepts a shopping path: `state.from` a string that is exactly `/bevasarlas` or starts with `/bevasarlas?` → `{ to: from, label: "Vissza a bevásárláshoz" }`. The plan rule (`/` or `/?…` → `Vissza a tervhez`) is unchanged; anything else (`/bevasarlas/1`, `/bevasarlasok?…`, `//bevasarlas?…`, `bevasarlas?…`, absolute URLs, …) still → `{ to: "/etelek", label: "Vissza az ételekhez" }`. `DishEditPage` already uses `backTarget` for its header link, after save and after delete (204 / 404), so it needs no change.
9. On return the shopping page remounts with the same `?tol&ig` and sends one new range request (it already does on mount); a dish that got ingredients is no longer listed by the backend and so disappears from the block. Navigation stays a push (as for the plan).

### Layout

10. Block: `rounded-lg border border-amber-200 bg-amber-50 p-3` (an attention box, like the ordered note), heading `font-semibold` (base size; it is a notice, not a review section), explanation `text-sm`. Each row: `flex flex-wrap items-center gap-x-2`. Link: `inline-flex min-h-10 items-center break-words font-medium text-green-700 underline` (40px touch target; a long title wraps). Dates: `text-sm text-gray-600`.
11. No horizontal scroll at 390px and 1280px; the block spans the page column (`max-w-5xl`), no clipped text.

### Hungarian strings (new)

| Where | Text |
|---|---|
| Block heading (`h2`, region name) | `Hozzávaló nélküli ételek` |
| Explanation | `Ezekhez nincs hozzávaló, ezért nem veszünk hozzájuk semmit.` |
| Row | link `<dish title>`, then `<short dates>` (e.g. `márc. 8., márc. 10.`) |
| Editor back link from the shopping page | `Vissza a bevásárláshoz` |

## Design

### `frontend/src/lib/review.ts`

- `datesText(dates: string[]): string` — `dates.map((d) => dayInfo(d, d).monthDay).join(", ")`, order as given, `""` for none. A stub that throws is in the tree; replace its body and drop the stub comment. `usesText` may be rewritten to use it (output must stay identical; its tests pin it).

### `frontend/src/lib/planLink.ts`

- `backTarget`: add the shopping rule from Behavior 8 after the plan rule. Use the literal `"/bevasarlas"` (do not import `SHOPPING_PATH` from `shoppingLink.ts`: that module imports `planLink.ts`, and a cycle is not worth one string). Update the comment on `backTarget` and add this spec to the header comment.

### `frontend/src/components/DishesWithoutIngredients.tsx` (new)

```ts
export function DishesWithoutIngredients(props: { dishes: DishWithoutIngredients[]; returnTo: string }): React.ReactNode;
```

Returns `null` for an empty list, otherwise the section from Behavior 3, 4, 10. `DishWithoutIngredients` is already in `api/types.ts`. Use a stable `id` for `aria-labelledby` (e.g. `useId()`).

### `frontend/src/pages/ShoppingPage.tsx`

- Render `{plan && <DishesWithoutIngredients dishes={plan.dishes_without_ingredients} returnTo={shoppingPath(range)} />}` between the ordered notes and the `Betöltés…` line. Nothing else changes (requests, empty message, review).
- Update the header comment to list this spec.

### `docs/hungarian-ui.md`

- Under `ShoppingPage`: the block heading, explanation and row format.
- Under `DishEditPage`: back link `Vissza a bevásárláshoz` when opened from the shopping page (milestone 3 feature 8).

## Test plan

New tests (fail before implementation; run on 2026-12-07: 14 failed, 570 passed, 584 in 49 files):

- `frontend/src/lib/review.test.ts` — `datesText` (2): short form in given order across a year end, single date; empty list. Fail now: stub throws `not implemented`.
- `frontend/src/lib/planLink.test.ts` — `goes back to the shopping path carried in state.from` (new): `/bevasarlas?tol=…&ig=…` and `/bevasarlas` → `Vissza a bevásárláshoz`. Fails now (falls back to the list).
- `frontend/src/pages/ShoppingPage.noIngredients.test.tsx` (13; fetch mocked with a small stateful backend, routes for the shopping page, dish list and editor):
  - block with heading, explanation, two rows in order with links `/etelek/5`, `/etelek/7` and dates, placed before the first product card, one request;
  - no block for an empty list (passes now, guards the condition);
  - no lines: block plus `Ezekre a napokra nincs mit venni.` below it, no `Összesen`;
  - home items only: block plus `Otthon megvan`, no empty message;
  - no block while loading or after an error (passes now, guards the condition);
  - whatever the backend lists is shown (an empty-override dish);
  - link has `inline-flex`, `min-h-10`, `break-words`;
  - round trip: editor shows `Vissza a bevásárláshoz` with the range path and no other back link; save → back on the same range, a second range request with the same dates, block gone when the reply drops the dish; back link → same range, no PUT, second request; delete (204) → same range, block gone; default range carried as `/bevasarlas?tol=2030-03-06&ig=2030-03-10`; a range changed on the page is the one carried.

Existing tests deliberately changed (by the spec author, already in the tree):

- `frontend/src/lib/planLink.test.ts`: `falls back to the dish list without a usable plan path` → `… without a usable plan or shopping path`; the entry `{ from: "/bevasarlas?tol=2030-03-10" }` (now valid) is replaced by the rejected look-alikes `/bevasarlas/1`, `/bevasarlasok?tol=2030-03-10`, `//bevasarlas?tol=2030-03-10`, `bevasarlas?tol=2030-03-10`. The header comment also cites this spec.
- `frontend/src/pages/PlanPage.returnTrip.test.tsx`: in `opened directly, or with a state that is not a plan path, it goes to /etelek`, the entry `state: { from: "/bevasarlas" }` (now a valid way back) becomes `{ from: "/bevasarlas/1" }`.

Every other existing test is unchanged. The spec author checked the tests against a throwaway implementation (584 passed, `tsc -b` clean) and reverted it.

## Acceptance criteria

- [ ] `cd frontend && npx vitest run` passes: 584 tests in 49 files, no test file edited by the executor.
- [ ] `cd frontend && npm run build` passes (type check included).
- [ ] `cd backend && uv run pytest` still passes (no backend change).
- [ ] `git diff --stat` touches only `frontend/src/lib/review.ts`, `frontend/src/lib/planLink.ts`, `frontend/src/components/DishesWithoutIngredients.tsx` (new), `frontend/src/pages/ShoppingPage.tsx`, `docs/hungarian-ui.md`, and the `Status:` lines of this spec and the README (plus the test files already in the tree).
- [ ] `grep -rn "Hozzávaló nélküli ételek\|nem veszünk hozzájuk" frontend/src --exclude='*.test.*'` finds them only in `components/DishesWithoutIngredients.tsx`; `grep -rn "Vissza a bevásárláshoz" frontend/src --exclude='*.test.*'` finds it only in `lib/planLink.ts`; `grep -rn "not implemented" frontend/src/lib/review.ts` finds nothing.
- [ ] Manual check below done at 390×844 and 1280×800 with the screenshots looked at.

### Manual check

Headless `playwright-core` (not a project dependency: install it in a scratch folder under the session scratchpad / `/private/tmp/...`, never in `frontend/`), launching `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome` via `executablePath`. Run the script with the sandbox disabled so it can reach the local server. Port 8000 is held by an unrelated process: do not use it. Never touch `backend/data/app.db` or `kifli_auth.json`; no backend runs, nothing reaches Kifli.

1. Production build, frontend only: `cd frontend && npm run build && npx vite preview --port 5183 --strictPort` (pick another free port, never 8000, if busy). Use `http://localhost:5183` (Vite listens on IPv6 only, so not `127.0.0.1`). Production build because dev mode's StrictMode doubles the first request. Stop the server at the end.
2. In the script compute `TODAY` from the real clock (local date, `YYYY-MM-DD`), `D(n)` = TODAY + n days, and `short(d)` = `new Intl.DateTimeFormat("hu-HU", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(d + "T00:00:00Z"))`. Mock with one `page.route("**/*", …)` handler that handles only requests whose URL pathname starts with `/api/` and calls `route.continue()` for everything else, counting requests per method + pathname:
   - `GET /api/settings/meals` → `[{"id":"ebed","name":"Ebéd"}]`; `GET /api/settings/team` → `[{"id":"me","name":"Én"}]`; `GET /api/kifli/status` → `{"connected":false}`; `GET /api/plan…` → `[]`; `GET /api/recipes` → summaries of the dishes below.
   - Dishes (state in the script): 5 `Rakott krumpli`, 7 `Nagyon hosszú nevű lecsó tojással, kolbásszal és sok-sok paprikával`; each `{id, title, servings: 4, steps: [], notes: "", ingredients: [], meals: [], side: "none", updated_at: "2030-01-01T00:00:00Z"}`. `GET /api/recipes/<id>` returns it; `PUT /api/recipes/<id>` merges the body, answers the dish, and marks it as "has ingredients" in the script state.
   - `POST /api/shopping/range/plan`: record the body. `dishes_without_ingredients` = those not marked, in this order: 5 with dates `[D(1), D(3)]`, 7 with `[D(2)]`; `skipped_ordered: []`. Lines: in mode `full`, one line (`ShoppingLine` in `api/types.ts`: `product_id` 75933, `name` "Tarka görög joghurt", `image_url` null, `price` 515, `textual_amount` "400 g", `pack` `{"amount": 400, "unit": "g"}`, `required` 500, `unit` "g", `packs` 2, `leftover` 300, `cost` 1030, `warnings` `[]`, `uses` `[{"recipe_id": 1, "recipe_title": "Gulyásleves", "ingredient_name": "joghurt", "amount": 500, "unit": "g", "date": D(1)}]`), `home_items: []`, `total_cost: 1030`; in mode `empty`, no lines, no home items, `total_cost: 0`.
   - Each viewport uses a fresh browser context and fresh mock state; "settle" = wait until the range request count has not changed for 500 ms.
3. At each viewport (390×844, then 1280×800):
   1. Mode `full`. Open `http://localhost:5183/bevasarlas?tol=${D(1)}&ig=${D(3)}`; settle. Exactly one range request. The region `Hozzávaló nélküli ételek` shows `Ezekhez nincs hozzávaló, ezért nem veszünk hozzájuk semmit.`, rows `Rakott krumpli` with `${short(D(1))}, ${short(D(3))}` and the long lecsó title with `${short(D(2))}`; the region's top is above the yoghurt card's top. Screenshot.
   2. No sideways scroll: `document.documentElement.scrollWidth <= window.innerWidth`; the region's `scrollWidth <= clientWidth`; each dish link's bounding box height ≥ 40; at 390 the long title wraps (its link box is taller than one line, ≥ 40) and stays inside the region's box.
   3. Click `Rakott krumpli`: path `/etelek/5`, link `Vissza a bevásárláshoz` with `href` `/bevasarlas?tol=${D(1)}&ig=${D(3)}`, no `Vissza az ételekhez`. Click `Vissza a bevásárláshoz`; settle: path + search back to `/bevasarlas?tol=${D(1)}&ig=${D(3)}`, two range requests, both for `D(1)`..`D(3)`, block still lists both dishes, no PUT sent.
   4. Click `Rakott krumpli` again, then `Mentés`; settle: back on `/bevasarlas?tol=${D(1)}&ig=${D(3)}`, three range requests, the block lists only the lecsó row. Screenshot.
   5. Mode `empty`. Open `http://localhost:5183/bevasarlas?tol=${D(1)}&ig=${D(3)}` in the same context (dish 5 still marked); settle. The block with the lecsó row, below it `Ezekre a napokra nincs mit venni.`, no `Összesen`. Screenshot.
   6. Open `http://localhost:5183/bevasarlas` (no range; still mode `empty`); settle. Click the lecsó link: the back link's `href` is `/bevasarlas?tol=${TODAY}&ig=${D(4)}`.
4. Look at the screenshots: the amber block sits above the review (or above the empty message), the long title wraps inside it at 390px, nothing is clipped, and at 1280px the block spans the page column without stretching oddly.
