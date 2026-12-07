# Review screen

Status: done

Milestone 3, feature 7. Feature list: `docs/milestones/03-kifli-order/README.md`. Plan: `docs/plan.md` (milestone 3 "Review screen"; Principles: Hungarian only, responsive at about 390px and on desktop). Wording: `docs/hungarian-ui.md`. Pack override rules: `docs/recipe-cart-app.md` ("Shopping plan"). The page this builds on: `06-shopping-page-for-a-range.md`. Plan response (`uses[].date`, `home_items`, `warnings`, `total_cost`): `02-shopping-plan-from-a-plan-range.md`.

## Goal

Turn the shopping page's plan into a review the user can act on: each product as a card with its image, pack text, needed amount, an editable pack count, leftover (or shortfall), cost, warnings, and the dishes with the days that use it; the home list with the dishes that need each item; the total. Changing a pack count updates that card and the total at once, in the browser, without asking the backend (or Kifli) again. The page keeps the pack overrides as state, so feature 9 can send them with the cart request.

## Non-goals

- Sending the overrides anywhere: the plan request still sends `pack_overrides: {}` (feature 9 sends them to the cart endpoint).
- The cart button and checkout link (feature 9); dishes without ingredients (feature 8, `dishes_without_ingredients` stays ignored).
- Remembering overrides across reloads, in the URL or in storage.
- A "reset all overrides" button. Per line, the user can step back to the suggested count (shown as `Javasolt: <n> csomag`).
- Backend changes.
- Meal names on uses (the response has none; only dish and date).

## Behavior

### Lines (cards)

`ShoppingPlanView` shows each line as a card (`<li aria-label="<product name>">`), in the order the backend sends (by product name). Each card holds, for the line after the overrides are applied (see "Pack overrides"):

- the image (`alt` = product name; grey placeholder when `image_url` is null), the name, and the pack text from `packLabel(line)` (`lib/kifli.ts`: Kifli's `textual_amount`, falling back to the parsed pack, e.g. `1,5 l`; nothing when both are missing);
- the `Megnézem a Kiflin` link (`kifliProductUrl`, new tab, `rel="noreferrer"`), as before;
- `Szükséges: <formatQuantity(required, unit)>`;
- the leftover text, unchanged rules: `Marad: <qty>` / `Nem marad belőle` / `Hiányzik: <qty>` (red, `text-red-600`) / nothing when `leftover` is null;
- one line per warning, unchanged texts: `Ismeretlen kiszerelés`, `A mértékegység nem illik a kiszereléshez`, `Jelenleg nem kapható` (amber);
- the dishes that use it: a `<ul aria-label="Ételek: <product name>">`, one `<li>` per dish, text `usesText(group)`, e.g. `Gulyásleves: dec. 8., dec. 10.`. Grouping (`groupUses`): by `recipe_id`, dishes in first-seen order of `uses` (the backend orders uses by date, meal, position), title from the first use, dates distinct and ascending, uses without a date add no date; a dish with no dates is just its title. Dates use the short Hungarian form used elsewhere (`dayInfo(d, d).monthDay`, the same as the meals sheet's `blockedText`). All dates are listed (a range is at most 31 days, so no `és még` truncation). No list when the line has no uses;
- the pack control: `−` button, number input, `+` button, then the word `csomag`; and the cost `formatHuf(cost)` on the same row, right-aligned;
- `Javasolt: <n> csomag` (muted) when the pack count differs from the backend's (`n` = the backend's `packs` for that line);
- `Nem kerül a kosárba.` when the pack count is 0.

### Pack control

- Input: `type="number"`, `inputMode="numeric"`, `min=0`, `max=99`, `step=1`, `aria-label="Csomagok száma: <name>"`, value = the line's packs.
- Buttons (only when `onPacksChange` is given): `−` with `aria-label="Eggyel kevesebb: <name>"`, disabled at 0; `+` with `aria-label="Eggyel több: <name>"`, disabled at 99. Each calls `onPacksChange(product_id, packs ∓ 1)`.
- Typing: the input keeps a local draft string while focused. Each change whose text passes `parsePacks` (whole number after trimming, `^\d+$`, capped at 99) calls `onPacksChange(product_id, value)`; any other text (empty, `2.5`, `-1`) calls nothing and stays in the field. On blur the draft is dropped and the field shows the line's current packs again. Decided: a cap of 99 (`MAX_PACKS`) guards against a typo ordering hundreds of packs; it is a frontend limit only.
- Without `onPacksChange`: no buttons and the input is `readOnly` (feature 6 behaviour, kept).

### Skipped line (0 packs)

The card gets `opacity-60` (muted as a whole; the stepper stays usable, `+` brings it back), shows `Nem kerül a kosárba.`, the cost `0 Ft`, and the leftover as recalculated (a known pack gives `Hiányzik: <required>`, a real shortfall). It still counts in the line list but adds 0 to the total. Feature 9 sends 0 as "skip".

### Pack overrides (local mirror of the planner)

`applyPacks(plan, overrides)` mirrors the planner rule from `docs/recipe-cart-app.md`, for each line whose `product_id` has an override `p`:

- `packs = p`; `cost = round2(p * price)`;
- `leftover = round2(p * pack.amount - required)` when the backend's `leftover` was a number (pack known and units match), otherwise stays `null`; negative is a shortfall and is not clamped;
- `total_cost = round2(sum of line costs)`;
- lines without an override, overrides for products not in the plan, and every other field (home items, `skipped_ordered`, …) are unchanged; the input is not mutated. With no override that hits a line, the plan comes back unchanged.

`round2(x) = Math.round(x * 100) / 100` (the backend rounds to 2 decimals too).

`withPackOverride(overrides, plan, productId, packs)` returns a new map: `packs` clamped to `0..99`; when it equals the backend's `packs` for that line the key is removed (so the map only holds real changes), otherwise set; an unknown product leaves the map unchanged.

### Page state (`ShoppingPage`)

- `packOverrides: PackOverrides` (`Record<number, number>`, product id → packs) lives in the page. This is the map feature 9 will send as `pack_overrides`.
- `ShoppingPlanView` gets the backend's plan, `packOverrides` and `onPacksChange = (id, n) => set overrides to withPackOverride(packOverrides, plan, id, n)`. The view applies `applyPacks` itself, so it can show `Javasolt`.
- Editing a pack sends no request (no plan request, nothing to Kifli).
- **Reset**: the overrides are cleared whenever the range (either date) or the include-ordered flag changes. Going back to an earlier range does not bring old overrides back. Decided: a pack count is a choice about one specific plan; with other days (or ordered dishes counted in or out) the needs differ, and an invisible stale override could order the wrong amount. Retrying after an error keeps nothing either (there was no plan to edit). Implementation hint: key the state by `"<start>|<end>|<includeOrdered>"` and replace it with `{}` when the key differs (set state during render, or reset in the handlers that change range/flag), not just hide it.
- The plan request body is unchanged: `pack_overrides: {}`, `refresh: true`.

### Home list

Section heading `Otthon megvan` (as before) and a `<ul aria-label="Otthon megvan">`. Each item: name and amount on one row (`formatQuantity` or `ízlés szerint`), and below it, muted, the dishes that need it: `recipe_titles.join(", ")` (nothing when the list is empty).

### Total

`Összesen` and `formatHuf(total_cost)` of the plan after overrides, below the home list, as before.

### Layout

- Page column widens from `max-w-3xl` to `max-w-5xl` (the range controls keep their own `max-w-md`).
- Lines: `<ul className="grid gap-3 lg:grid-cols-2">` — one column of cards below 1024px (phone and tablet), two columns from `lg`. Decided: cards in a grid rather than a table; a card holds a variable amount of text (uses, warnings) that a table row would squeeze, and one card layout serves every width. No `sm:`/`md:` column classes.
- Card: rounded, bordered, white, `p-3`, `flex flex-col gap-3`. Top row: 64px image, then name (wraps, `break-words`), pack text and the Kifli link. Middle: need, leftover, warnings, uses, skipped note (`text-sm`). Bottom row: `flex flex-wrap items-center justify-between gap-2` with the stepper group and the cost.
- Touch targets: stepper buttons `size-10`, the input `min-h-10` (about `w-14`, centred), the Kifli link `inline-flex min-h-10 items-center`.
- No horizontal scroll at 390px and 1280px; no text clipped (long product names wrap).

### Hungarian strings (new)

| Where | Text |
|---|---|
| Minus / plus button `aria-label` | `Eggyel kevesebb: <name>` / `Eggyel több: <name>` (visible `−` / `+`) |
| After the input | `csomag` |
| Overridden count hint | `Javasolt: <n> csomag` |
| Skipped line | `Nem kerül a kosárba.` |
| Uses list `aria-label` | `Ételek: <name>` |
| Use row | `<dish>: <date>, <date>` (e.g. `Gulyásleves: dec. 8., dec. 10.`) |
| Home list `aria-label` | `Otthon megvan` |

Existing `ShoppingPlanView` strings stay as in `docs/hungarian-ui.md`.

## Design

### `frontend/src/lib/review.ts` (new; stub in place, every function throws)

```ts
export const MAX_PACKS = 99;
export type PackOverrides = Record<number, number>;
export interface DishUse { recipeId: number; title: string; dates: string[] }
export function parsePacks(text: string): number | null;
export function applyPacks<T extends ShoppingPlan>(plan: T, overrides: PackOverrides): T;
export function withPackOverride(overrides: PackOverrides, plan: ShoppingPlan, productId: number, packs: number): PackOverrides;
export function groupUses(uses: ShoppingLine["uses"]): DishUse[];
export function usesText(use: DishUse): string;
```

Pure functions, rules as in Behavior. `usesText` uses `dayInfo` from `dates.ts`.

### `frontend/src/components/ShoppingPlanView.tsx` (reworked)

- Props: `{ plan: ShoppingPlan; packOverrides?: PackOverrides; onPacksChange?: (productId: number, packs: number) => void }`. `packOverrides` defaults to `{}`.
- Computes `shown = applyPacks(plan, packOverrides)`; each card gets its shown line plus the backend's `packs` (for `Javasolt`).
- A `LineCard` component with the draft state for the input (`useState<string | null>`).
- Strings, classes and roles as in Behavior.

### `frontend/src/pages/ShoppingPage.tsx`

- Override state as in "Page state"; pass `packOverrides` and `onPacksChange` to `ShoppingPlanView`.
- `max-w-3xl` → `max-w-5xl`.
- Nothing else changes (requests, notes, loading, error, empty).

### `docs/hungarian-ui.md`

Add the new strings to the `ShoppingPlanView` table.

## Test plan

New tests (fail before implementation):

- `frontend/src/lib/review.test.ts` (20): `parsePacks` (accepted, capped, rejected); `applyPacks` (no override, replace + recalc + total, 0, shortfall, unknown leftover stays null, rounding, unknown product ignored and other fields kept, no mutation); `withPackOverride` (set, drop when back to plan's count, clamp, unknown product, no mutation); `groupUses` (grouping, order, distinct sorted dates, missing dates, empty); `usesText` (with and without dates).
- `frontend/src/components/ShoppingPlanView.test.tsx` (12 added): uses list with days; card contents scoped per line; pack text fallback; overrides applied with `Javasolt` and the total; shortfall in red; stepper calls and disabled at 0; stop at 99 and `min`/`max`; clearing the field and restoring on blur, typing 150 → 99, typing 0; no buttons without `onPacksChange`; skipped line muted with `Nem kerül a kosárba.` and `0 Ft`; home items with dishes; layout classes and 40px targets.
- `frontend/src/pages/ShoppingPage.review.test.tsx` (8): the review with uses, home list, total; `+` updates line, leftover, `Javasolt`, total, no new request; typing 0 mutes the line and drops it from the total, `+` restores; back to the suggested count drops `Javasolt`; two overrides at once; a date change resets (and going back does not restore) with `pack_overrides: {}` in every request; including / leaving out ordered placements resets; `max-w-5xl`.

Existing tests deliberately changed (by the spec author, already in the tree):

- `frontend/src/pages/ShoppingPage.test.tsx`: `shows the plan with the existing view, packs read-only, and no old hand-picked UI` → `shows the plan with editable packs and no old hand-picked UI`; it now expects the packs input **not** to be `readonly` (the page passes `onPacksChange`). Rest of the test unchanged.
- `frontend/src/components/ShoppingPlanView.test.tsx`: the 8 existing tests are unchanged (including `makes the packs field read-only without onPacksChange, editable with it` and `reports pack changes`); the imports gain `within` and `userEvent`.

Every other existing test stays unchanged.

## Acceptance criteria

- [ ] `cd frontend && npx vitest run` passes: 568 tests in 48 files, none edited by the executor. Before implementation (spec author's run, 2026-12-07): 40 failed, 528 passed — all 20 in `review.test.ts` (stub throws `not implemented`), the 12 added in `ShoppingPlanView.test.tsx`, the 8 in `ShoppingPage.review.test.tsx` (missing cards, stepper, `Javasolt`, layout classes), and the changed `ShoppingPage.test.tsx` test (input still `readonly`). (One run under load showed one extra failing test; four reruns gave exactly 40, so treat it as a timing flake, not a test of this feature.) The spec author checked the tests against a throwaway implementation (568 passed, `tsc -b` clean, `vite build` OK) and reverted it.
- [ ] `cd frontend && npm run build` passes (type check included).
- [ ] `cd backend && uv run pytest` still passes (no backend change).
- [ ] `grep -rn "Eggyel több\|Javasolt\|Nem kerül a kosárba" frontend/src --exclude='*.test.*'` finds them only in `components/ShoppingPlanView.tsx`; `grep -rn "pack_overrides: {}" frontend/src --exclude='*.test.*'` still finds the plan request in `pages/ShoppingPage.tsx` (overrides are not sent by this feature).
- [ ] Each line shows needed amount, packs, leftover, cost and the dishes with their dates; editing the pack count updates the line and the total without a new request.
- [ ] The warnings and the home list appear, and a dish used on several days lists each day.
- [ ] Manual check (below) done at 390×844 and 1280×800 with the screenshots looked at.

### Manual check

Headless `playwright-core` (not a project dependency: install it in a scratch folder under `/private/tmp/...`, never in `frontend/`), launching `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome` via `executablePath`. Run the script with the sandbox disabled so it can reach local servers. Port 8000 is held by an unrelated process: do not use it. Never touch `backend/data/app.db` or `kifli_auth.json`; no backend runs, nothing reaches Kifli.

1. Production build, frontend only: `cd frontend && npm run build && npx vite preview --port 5182 --strictPort`. Use `http://localhost:5182` (Vite listens on IPv6 only, so not `127.0.0.1`). Production build because dev mode's StrictMode doubles the first request. Stop the server at the end.
2. In the script compute `TODAY` from the real clock (local date, `YYYY-MM-DD`), `D(n)` = TODAY + n days, and `short(d)` = `new Intl.DateTimeFormat("hu-HU", { month: "short", day: "numeric", timeZone: "UTC" })` of that date (e.g. `dec. 8.`). Mock with one `page.route("**/*", …)` handler that handles only requests whose URL pathname starts with `/api/` and calls `route.continue()` for everything else, counting requests per pathname:
   - `GET /api/settings/meals` → `[{"id":"ebed","name":"Ebéd"}]`; `GET /api/settings/team` → `[{"id":"me","name":"Én"}]`; `GET /api/recipes` → `[]`; `GET /api/plan` → `[]`; `GET /api/kifli/status` → `{"connected":false}`.
   - `POST /api/shopping/range/plan`: record the body; answer (for any range) `dishes_without_ingredients: []`, `skipped_ordered: []`, `home_items: [{"name":"Só","amount":null,"unit":null,"recipe_titles":["Gulyásleves","Rántotta"]}, {"name":"Tej","amount":1500,"unit":"ml","recipe_titles":["Palacsinta"]}]`, `total_cost: 3634`, and four lines (image_url `null` for all):
     - 75933 "Tarka görög joghurt", price 515, textual "400 g", pack 400 g, required 500 g, packs 2, leftover 300, cost 1030, no warnings, uses: Gulyásleves (recipe 1) on `D(1)` and `D(3)`, Tzatziki (recipe 2) on `D(2)`;
     - 2 "Tojás", price 1215, textual "10 db", pack 10 pcs, required 6 pcs, packs 1, leftover 4, cost 1215, warnings `["unavailable"]`, uses Rántotta (3) on `D(2)`;
     - 3 "Füstölt trappista sajt szeletelt, nagyon hosszú termék név", price 990, textual "1 csomag", pack null, required 150 g, packs 1, leftover null, cost 990, warnings `["unknown_pack_size"]`, uses Gulyásleves on `D(1)`;
     - 4 "Liszt", price 399, textual "1 kg", pack 1000 g, required 0 g, packs 1, leftover null, cost 399, warnings `["unit_mismatch"]`, uses Palacsinta (4) on `D(3)`.
   - Each run uses a fresh browser context; the mock state lives in the script.
3. At each viewport (390×844, then 1280×800):
   1. Open `http://localhost:5182/bevasarlas?tol=${D(1)}&ig=${D(3)}`. Wait until the range request count is stable (no new request for 500 ms). Expect exactly one range request, with `pack_overrides: {}`.
   2. Expect the yoghurt card's uses list to read `Gulyásleves: ${short(D(1))}, ${short(D(3))}` and `Tzatziki: ${short(D(2))}`; the three warning texts present in their cards; `Otthon megvan` with `Só`, `ízlés szerint`, `Gulyásleves, Rántotta`, `Tej`, `1,5 l`; `Összesen` `3 634 Ft`. Screenshot.
   3. No sideways scroll: `document.documentElement.scrollWidth <= window.innerWidth`. Each card's `scrollWidth <= clientWidth` (nothing clipped). Bounding box height ≥ 40 for the stepper buttons, the packs input and `Megnézem a Kiflin`. At 390: all cards share the same `x` (one column). At 1280: the first two cards share the same `y` with different `x` (two columns).
   4. Click `Eggyel több: Tarka görög joghurt`. Expect the input value 3, `1 545 Ft` and `Marad: 700 g` in that card, `Javasolt: 2 csomag`, total `4 149 Ft`; settle; still exactly one range request.
   5. Fill `Csomagok száma: Tojás` with `0`. Expect the egg card at `opacity` 0.6 (computed style), `Nem kerül a kosárba.`, `0 Ft`, `Hiányzik: 6 db`, `Eggyel kevesebb: Tojás` disabled, total `2 934 Ft`. Screenshot. Still one range request.
   6. Fill `Utolsó nap` with `D(4)`; settle. Expect exactly two range requests, the second with `end` `D(4)` and `pack_overrides: {}`; the yoghurt input back to 2, eggs back to 1, no `Javasolt`, total `3 634 Ft`.
4. Look at the screenshots: at 390px the cards form one column, the long cheese name wraps inside its card, the stepper and cost sit on one row (or wrap cleanly), and the muted egg card is clearly lighter; at 1280px two columns of cards.
