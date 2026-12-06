# Responsive dish editor layout

Status: done

Milestone 2, feature 5. Feature list: `docs/milestones/02-dishes-and-ingredients/README.md`. Plan: `docs/plan.md` (every screen has a deliberate layout at phone width, about 390px, and on desktop; Hungarian only). Wording: `docs/hungarian-ui.md`. Style references: `prototypes/meal-plan/index.html`, `frontend/src/pages/PlanPage.tsx`, `frontend/src/components/plan/*` (40px controls, `min-h-10`, green-700 primary buttons), `frontend/src/components/KifliConnection.tsx` (amber box, green button).

## Goal

`frontend/src/pages/DishEditPage.tsx` (~540 lines) is one long column of small controls (`py-1 text-sm`, about 30px tall), the ingredient row is a single wrapping line, and `Mentés` sits at the very bottom of a long form. Make the editor comfortable at 390px and on desktop: four clear sections, 40px+ controls, 16px text in inputs (no iOS zoom on focus), and a save bar that is always reachable. At the same time, pull the ingredient row out into a standalone component with a draft in / draft out contract, and its draft helpers into a lib module, so feature 10's per-placement override editor can reuse them.

This is a layout and structure refactor. Requests, request bodies, validation messages, navigation and every existing string stay as they are.

## Non-goals

- Reworking product search and linking (feature 6). `ProductPicker` and `ProductCard` move with the row and get 40px touch targets, nothing else: same states, same requests, same texts, same 409 handling from feature 4. No up-front `KifliConnection` status check.
- Delete flow changes (feature 8): `Törlés` → `Biztosan törlöd?` → `Igen, törlöm` / `Mégse` keep their behaviour, they only move into the save bar.
- Return navigation (feature 9): saving and the back link still go to `/etelek`.
- The dish list page, the plan page, `AppNav`.
- Locking fields during a save, or guarding a second submit by Enter while a save runs (today's behaviour; see open questions).
- New behaviour in the row: no auto-focus on add, no reordering, no empty-list placeholder text.
- Backend changes. Backend stays at 265 tests.

## Behavior

### Page structure (`DishEditPage`)

Top to bottom, inside the existing `<form onSubmit={save}>`:

1. **Header**: `h1` `Új étel` / `Étel szerkesztése` and the link `Vissza az ételekhez` (to `/etelek`), as today. The link becomes a 40px target (`inline-flex min-h-10 items-center`).
2. Four sections, each a `<section aria-labelledby=…>` with an `h2` (so each is a `region` named by its heading). New headings are the only new strings in this feature:

   | `h2` (exact) | Contents (unchanged fields and labels) |
   |---|---|
   | `Alapadatok` | `Név` (text), `Adag` (number) |
   | `Étkezések és köret` | the `Étkezések` fieldset (legend, hint, pills, `Minden étkezéshez illik.` / `Betöltés…` / failure text) and the `Köret` fieldset |
   | `Hozzávalók` (existing heading) | one `<ul>` of `IngredientRow`s, then the `Hozzávaló hozzáadása` button |
   | `Elkészítés és megjegyzés` | textareas `Elkészítés (soronként egy lépés)` and `Megjegyzés` |

   The fieldset legends `Étkezések` and `Köret` stay (existing tests find the groups by them); visually they become sub-headings inside their section.
3. **Save bar**: the last child of the form, outside every section, with the classes `sticky bottom-0` (tests find it with `.closest(".sticky.bottom-0")`). It holds, in this order:
   - the page error (validation or save failure) when there is one: `<p role="alert">` with the same text as today (`Adj nevet az ételnek.`, `Minden hozzávalónak kell név.`, `A kérés nem sikerült (500).`, …). The error is no longer rendered above the bar.
   - `Mentés` (`type="submit"`, primary green, `min-h-10`; full width below `sm` when not confirming a delete, `sm:w-auto`);
   - for an existing dish only: `Törlés`, or while confirming `Biztosan törlöd?` + `Igen, törlöm` + `Mégse`, all `min-h-10` (`Mégse` keeps its look of a text button but is 40px tall). The bar wraps (`flex flex-wrap`) rather than overflowing at 390px.

   Bar styling: white (`bg-white`, optional `/95` with `backdrop-blur`), `border-t border-gray-200`, `z-10`, `py-3`, bottom padding at least `env(safe-area-inset-bottom)` (`pb-[max(0.75rem,env(safe-area-inset-bottom))]`). It spans the content column; if it bleeds to the screen edges with negative margins (`-mx-4 px-4 sm:-mx-6 sm:px-6`, matching `main`'s padding) it must not cause horizontal scroll. Because it is `sticky`, it stays at the bottom of the viewport while the form is longer than the screen and sits in the normal flow (after the last section) once scrolled to the end; it never covers the last field at the end of the page.

### Mid-save

- Clicking `Mentés` with a validation problem: the message appears in the bar, nothing is sent.
- While the `POST`/`PUT` runs: `Mentés` is `disabled` (as today, `disabled={saving}`), keeps its text `Mentés`, and stays in the bar. Fields stay editable (today's behaviour).
- Success: navigate to `/etelek` (unchanged).
- Failure: the error text appears in the bar (`errorMessage(err)`, e.g. `A kérés nem sikerült (500).`), `Mentés` is enabled again, the page and all field values stay; clicking `Mentés` again sends the request again.

### Layout per width

All inputs, selects and textareas on the page use `text-base` (16px; may be `sm:text-sm` from 640px up) and `min-h-10`. Every button and link-styled button in `main` is at least 40px tall (`min-h-10` or `h-10`); meal/side pills are already `min-h-11` labels and stay so.

- **Phone (< 640px, checked at 390px)**: one column. The page has no horizontal scroll. Sections are separated by spacing (`space-y-6`) and may sit in light cards (`rounded-lg border bg-white p-4`); keep it calm, no nested borders inside ingredient cards beyond today's row card. `Hozzávaló hozzáadása` is full width (`w-full sm:w-auto`), dashed border as today.
- **640–1023px**: one column, `max-w-3xl` centred (as today).
- **Desktop (≥ 1024px, checked at 1280px)**: two columns, `lg:grid lg:grid-cols-[22rem_minmax(0,1fr)] lg:gap-8` (or equivalent), container `lg:max-w-none` (uses `main`'s `max-w-6xl`). Left column: `Alapadatok`, then `Étkezések és köret`. Right column: `Hozzávalók`, then `Elkészítés és megjegyzés`. DOM order stays header, Alapadatok, Étkezések és köret, Hozzávalók, Elkészítés és megjegyzés, save bar (wrap the left two and right two in a `div` each). The save bar spans both columns.

### `IngredientRow` (`frontend/src/components/ingredients/IngredientRow.tsx`)

```ts
export interface IngredientRowProps {
  draft: IngredientDraft;   // controlled: the row shows exactly this
  index: number;            // 0-based position in the list, for labels
  onChange: (next: IngredientDraft) => void;
  onRemove: () => void;
}
export function IngredientRow(props: IngredientRowProps): JSX.Element
```

- Renders one `<li>`; the parent supplies the `<ul>`. Holds no copy of the draft (only `ProductPicker`'s own search state, as today). Fetches nothing on render.
- Every edit calls `onChange` once with a new object `{ ...draft, <field>: value }`: same `key`, input draft never mutated.
- `label = draftLabel(draft, index)` (trimmed name, or `<index+1>. hozzávaló`). Controls and accessible names, unchanged from today:
  - name: text input, `aria-label` `Hozzávaló neve (<index+1>.)`, placeholder `Hozzávaló`;
  - amount: text input `inputMode="decimal"`, `aria-label` `Mennyiség: <label>`, placeholder `Mennyiség`;
  - unit: `<select>` `aria-label` `Mértékegység: <label>`, options value `""` text `—`, then `UNITS` with text `unitLabel(u)` (`pcs` → `db`);
  - source: `role="group"` `aria-label` `Forrás: <label>` with two buttons `Otthon` then `Kifli` (`aria-pressed`; DOM order kept: `Kifli` is the last button, a feature 4 test relies on it); switching source keeps `kifli_product` in the draft (`fromDraft` drops it for home, as today);
  - remove: button text `Eltávolítás`, `aria-label` `Eltávolítás: <label>`, calls `onRemove` only.
  - Kifli source: product linked → `ProductCard` with `Másik termék` (→ `onChange({ ...draft, kifli_product: null })`); none → `ProductPicker` (`Kifli keresés: <label>` search box, `Keresés`), picking → `onChange({ ...draft, kifli_product: { ...details, image_url: result.image_url ?? details.image_url } })`. Behaviour exactly as today.
- Layout, DOM/tab order name, amount, unit, source, remove:
  - **< 640px** (row content ≈ 330px at 390px): line 1 name (`flex-1`, `min-w-0`) and the remove button; line 2 amount (`w-24`), unit (`w-20` or auto), source toggle. Use CSS grid areas or `order-*` so the visual order differs from the DOM order only for the remove button. Nothing may overflow; wrapping is fine as a fallback.
  - **≥ 640px**: one line: name (fills), amount, unit, source, remove.
  - All controls `min-h-10`; source buttons `min-h-10 px-3`; inputs/select `text-base` (16px) with `px-2.5`.
  - Product area under the controls, full row width.
- `ProductCard` and `ProductPicker` move into the same folder (`components/ingredients/ProductCard.tsx`, `components/ingredients/ProductPicker.tsx`, or kept unexported inside `IngredientRow.tsx`; executor's choice). Only touch-target classes change: search input and `Keresés` `min-h-10` (`text-base` input), `Másik termék` and `Megnézem a Kiflin` `inline-flex min-h-10 items-center`, result buttons already ≥ 40px.

### `lib/ingredientDraft.ts`

Moved from `DishEditPage.tsx`, same behaviour:

```ts
export const UNITS: Unit[];            // ["g","dkg","kg","ml","cl","dl","l","pcs"]
export interface IngredientDraft { key: number; name: string; amount: string; unit: Unit | ""; source: "home" | "kifli"; kifli_product: KifliProduct | null }
export function toDraft(i: Ingredient): IngredientDraft;   // amount null → "", number → String(n) ("1.5"); unit null → ""; new key
export function emptyDraft(): IngredientDraft;              // { name: "", amount: "", unit: "g", source: "home", kifli_product: null }, new key
export function fromDraft(d: IngredientDraft): Ingredient;  // blank amount → null, "," accepted as decimal point; unit null when amount null or unit ""; product only when source "kifli"; name passed as is
export function draftLabel(d: IngredientDraft, index: number): string; // d.name.trim() || `${index + 1}. hozzávaló`
export function ingredientError(d: IngredientDraft): string | null;
export function ingredientsError(list: IngredientDraft[]): string | null; // first row's error, in list order
```

Keys come from one module-level counter shared by `toDraft` and `emptyDraft`, so keys are unique within a page session.

`ingredientError` rules, first match wins (texts exact, `<name>` is the trimmed name):

| Condition | Message |
|---|---|
| name blank | `Minden hozzávalónak kell név.` |
| amount given and not > 0 (`0`, `-1`, `sok` → NaN) | `<name>: a mennyiség legyen 0-nál nagyobb.` |
| amount given, no unit | `<name>: válassz mértékegységet.` |
| Kifli, no amount | `<name>: a Kifliről rendelt hozzávalóhoz mennyiség kell.` |
| Kifli, no product | `<name>: válassz Kifli terméket.` |

`DishEditPage.validate()` keeps its order: title (`Adj nevet az ételnek.`), servings (`Az adagszám legalább 1 legyen.`), then `ingredientsError(ingredients)`.

### Wording (`docs/hungarian-ui.md`)

In the `DishEditPage` bullets add the section headings `Alapadatok`, `Étkezések és köret`, `Hozzávalók` (existing), `Elkészítés és megjegyzés`, and note that the page error and `Mentés`/`Törlés` sit in a bar fixed to the bottom of the screen. Note that the ingredient row strings now live in `components/ingredients/IngredientRow.tsx`. No other string changes.

## Design

- `frontend/src/lib/ingredientDraft.ts`: replace the stub (all functions currently throw `not implemented`) with the code moved from the page plus `draftLabel`, `ingredientError`, `ingredientsError`.
- `frontend/src/components/ingredients/IngredientRow.tsx`: replace the stub (its `: never` return type goes) with the moved row; `ProductCard`/`ProductPicker` beside it. Files under `components/` export components only (React fast refresh); the props interface may be exported.
- `frontend/src/pages/DishEditPage.tsx`: delete the moved code; keep `MealsField`, `SideField`, `PILL`, `SIDE_OPTIONS`, state, load, save, remove. Add the sections, the two-column wrapper and the save bar. Remove now-unused imports (`formatHuf`, `kifliProductUrl`, `KifliConnectPrompt`, `isKifliNotConnected`, `KifliProduct`, `Unit`, `unitLabel` as applicable) so `tsc` stays clean.
- `docs/hungarian-ui.md`: wording above.
- Why `sticky` rather than `fixed`: it needs no spacer at the bottom of the form, never hides the last field at the end of the page, and works the same in both widths. It requires that no ancestor of the bar sets `overflow` other than `visible` (currently none does: `main` and the form don't).
- Why the row renders an `<li>`: both the editor and feature 10's panel show a list of rows; the parent owns the list, the row owns one item.
- Why `text-base` inputs: iOS Safari zooms the page when focusing an input under 16px, which is the "readable without zooming" part of the feature.

## Test plan

Vitest + Testing Library, fetch stubbed with `vi.stubGlobal`, async releases wrapped in `act`. Already written; do not edit them (or any existing test).

- `frontend/src/lib/ingredientDraft.test.ts` (new, 19): `UNITS` order; `emptyDraft` shape and unique keys shared with `toDraft`; `toDraft` amount/unit text; `fromDraft` decimal comma, blank amount, missing unit, product only for Kifli, round trip of four stored ingredients, no mutation; `draftLabel`; `ingredientError` every rule and their order; `ingredientsError` first row's problem.
- `frontend/src/components/ingredients/IngredientRow.test.tsx` (new, 10): rendered inside a `<ul>` by a harness that owns the draft. Draft in: labels and values, fallback label, unit options (`db` for `pcs`), product card for a linked Kifli ingredient, no fetch on render. Draft out: typing name/amount and choosing `db` yields `{key: 7, name: "Tojás", amount: "3", unit: "pcs", …}` with the frozen input untouched; clearing the unit; source toggle (`aria-pressed`, search box only for Kifli); `Másik termék` clears the product; search + pick links `{...details, image_url: <search result's image>}`; remove calls `onRemove` once and never `onChange`.
- `frontend/src/pages/DishEditPage.layout.test.tsx` (new, 9): four regions in order with `h2`s and one `h1`; each field in its region; ingredient rows are the `listitem`s of one list in `Hozzávalók`; `Mentés` is a submit button inside `.sticky.bottom-0`, outside every section, no `Törlés` for a new dish; `Törlés` and its confirmation in the bar for an existing dish; validation messages in the bar and nothing sent; mid-save (held `PUT`: `Mentés` disabled, released with 500 inside `act` → `A kérés nem sikerült (500).` in the bar, enabled, still on the editor; retry → `/etelek`, two `PUT`s); a loaded dish saved unchanged gives exactly the stored body (passes today, guards the move); adding two rows and removing the first renumbers the fallback labels.

Run before the change: 37 of the 38 new tests fail (29 with `not implemented` from the stubs, 8 layout tests with a missing region or `expected null not to be null` for the bar); the round-trip page test passes. Full frontend run: **37 failed, 295 passed, 332 tests in 28 files**. After the change: **332 passed in 28 files** (was 294 in 25). Backend unchanged at 265.

## Acceptance criteria

- [ ] `cd frontend && npx vitest --run` → 332 passed, 28 files.
- [ ] `cd frontend && npm run build` passes (type check included).
- [ ] `cd backend && uv run pytest -q` → 265 passed (untouched).
- [ ] `grep -nE "function (IngredientRow|ProductCard|ProductPicker|toDraft|fromDraft|emptyDraft)|interface IngredientDraft|const UNITS" frontend/src/pages/DishEditPage.tsx` prints nothing.
- [ ] `git status --short` shows changes only to `frontend/src/pages/DishEditPage.tsx`, `frontend/src/lib/ingredientDraft.ts`, `frontend/src/components/ingredients/*` (non-test files), `docs/hungarian-ui.md`, this spec and the README status line, plus the three new test files already present. No existing test file modified.
- [ ] Manual check in headless Chrome. All Kifli calls are answered by `page.route` and never reach the backend; do not touch, move or delete `backend/data/kifli_auth.json`. Run from the repo root. First `lsof -nP -iTCP:8778 -sTCP:LISTEN` and `lsof -nP -iTCP:5193 -sTCP:LISTEN` must print nothing (8000 is held by an unrelated process; if either is busy pick other free ports and use them throughout).
  1. `mkdir -p backend/data/scratch && cp backend/data/app.db backend/data/scratch/dish-layout.db`
  2. `cd backend && KIFLI_APP_DB=data/scratch/dish-layout.db uv run uvicorn app.main:app --host 127.0.0.1 --port 8778`
  3. Another terminal: `cd frontend && KIFLI_API_PROXY=http://127.0.0.1:8778 npx vite --host 127.0.0.1 --port 5193 --strictPort`
  4. Create the fixture dish (exact body), note the returned `id` (call it `ID`):
     ```sh
     curl -s -X POST http://127.0.0.1:8778/api/recipes -H 'Content-Type: application/json' -d '{"title":"Rakott krumpli kolbásszal és tejföllel","servings":4,"steps":["A krumplit héjában megfőzöm","Rétegezem a kolbásszal és a tojással","Tejföllel leöntve megsütöm"],"notes":"Előző nap is elkészíthető.","ingredients":[{"name":"Burgonya","amount":1.5,"unit":"kg","source":"home","kifli_product":null},{"name":"Tarka görög joghurt zsírszegény","amount":4,"unit":"dl","source":"kifli","kifli_product":{"product_id":75933,"name":"Tarka görög joghurt","price":515,"image_url":null,"description":"Krémes, sűrű görög joghurt.","textual_amount":"400 g","pack":{"amount":400,"unit":"g"},"in_stock":true}},{"name":"Só","amount":null,"unit":null,"source":"home","kifli_product":null},{"name":"Tojás","amount":4,"unit":"pcs","source":"home","kifli_product":null},{"name":"Kolbász","amount":20,"unit":"dkg","source":"home","kifli_product":null},{"name":"Tejföl","amount":4,"unit":"dl","source":"home","kifli_product":null}],"meals":["ebed","vacsora"],"side":"none"}'
     ```
     Expected: a JSON dish with `"id":<ID>` and the six ingredients.
  5. One headless `playwright-core` script (install in the scratchpad: `mkdir -p <scratchpad>/pw && cd <scratchpad>/pw && npm i playwright-core`, run with `node` from there), `chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" })`. Before navigating, `page.route("**/api/kifli/**", …)`: `/api/kifli/search?q=joghurt` → `200 [{"product_id":75933,"name":"Tarka görög joghurt","price":515,"image_url":null,"description":null,"textual_amount":"400 g","pack":{"amount":400,"unit":"g"},"in_stock":true}]` (`content-type: application/json`); anything else under `/api/kifli/` → `route.abort()` and log it (fails the check). Count `PUT /api/recipes/<ID>` requests with `page.on("request")`. For each viewport `{width: 390, height: 844}` and `{width: 1280, height: 800}` (fresh page):
     - a. Open `http://127.0.0.1:5193/etelek/<ID>`, wait for `h1` `Étel szerkesztése`. Click the `Kifli` button in group `Forrás: Burgonya` so the product search is open too, and click `Törlés` then `Mégse` (back to normal).
     - b. Layout facts, each evaluated in the page:
       - `document.documentElement.scrollWidth <= window.innerWidth` (no horizontal scroll);
       - for every visible `main input:not([type=checkbox]):not([type=radio]), main select, main textarea, main button, main a[href]`: `getBoundingClientRect().height >= 40`; for every visible checkbox/radio, its `closest("label")` is ≥ 40 tall. Log any offender with its accessible name; there must be none;
       - every visible text input, select and textarea has computed `font-size` ≥ 16px at 390 (log offenders; none);
       - every element's right edge `<= window.innerWidth` for the elements in the previous check;
       - the four `section` headings exist in order `Alapadatok`, `Étkezések és köret`, `Hozzávalók`, `Elkészítés és megjegyzés`;
       - at 390: the bounding boxes of the `Burgonya` row's name input and its `Eltávolítás: Burgonya` button share a line (equal `top` within 2px), and the amount input is below them; at 1280: name, amount, unit, source group and remove of that row share one line (tops within 8px), and the `Alapadatok` section's left edge is left of the `Hozzávalók` section's left edge with the two sections' tops within 8px (two columns).
     - c. Save bar always reachable: at scroll top (`window.scrollTo(0,0)`), the `Mentés` button's box is fully inside the viewport (`top >= 0`, `bottom <= innerHeight`) and the page is taller than the viewport (`scrollHeight > innerHeight`, at 1280 too: the six-ingredient fixture plus the open product search make it so; if not, log the heights and set the viewport height to 600 for that width). Scroll to the middle and to the end: still fully visible. At the end the bar does not cover the `Megjegyzés` textarea (textarea bottom ≤ bar top). Screenshot at scroll top and at the end.
     - d. Mid-save: first click `Otthon` in group `Forrás: Burgonya` (step a left it on Kifli with no product, which fails validation with `Burgonya: válassz Kifli terméket.` and sends nothing; switching back also keeps step 6 true). Then `page.route("**/api/recipes/<ID>", …)` holds the first `PUT` (keep the GET passing through with `route.fallback()`); click `Mentés`; assert it is disabled and its text is `Mentés`; then answer the held `PUT` with `500 {"detail":"boom"}`; assert the bar shows `A kérés nem sikerült (500).`, `Mentés` enabled, URL still `/etelek/<ID>`. Unroute, click `Mentés` again → URL becomes `/etelek`; the real `PUT` reached the backend.
     - Expected output: one line per viewport, e.g. `390: no hscroll, 0 small controls, 0 small fonts, row 2 lines, bar visible top/mid/end, mid-save ok` and `1280: no hscroll, 0 small controls, row 1 line, 2 columns, bar visible top/mid/end, mid-save ok`, and no aborted `/api/kifli/` requests.
  6. `curl -s http://127.0.0.1:8778/api/recipes/<ID>`: `ingredients` equals the six from step 4 (the saves sent them back unchanged).
  7. Stop both servers; `rm -r backend/data/scratch`.

## Open questions

- Should a second submit (Enter in a field while a save runs) be ignored? Today it sends a second request; out of scope here, worth a one-line guard in a later feature.
- Should the save bar also show on short pages, where `Mentés` would be visible anyway? The spec keeps it (simpler, consistent); it costs nothing visually because `sticky` sits in the flow.
