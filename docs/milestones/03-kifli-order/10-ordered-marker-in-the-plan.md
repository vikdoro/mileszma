# Ordered marker in the plan

Status: done

Milestone 3, feature 10 (the last of the milestone). Feature list: `docs/milestones/03-kifli-order/README.md` (Decisions: "Identifying a placement", "Editing the dish itself"). Backend contract (done, unchanged here): `03-ordered-markers-on-placements.md`: every plan entry carries `ordered`; `PUT /api/plan/{date}/{meal}` keeps it only when the body sends `ordered: true` back on a placement of the same dish whose effective servings and ingredient override are unchanged; omitted or `false` clears it; a brand-new placement is never ordered; leftovers are always `false`. Builds on M2 feature 11 (`docs/milestones/02-dishes-and-ingredients/11-override-indicator-and-reset.md`: chip marker `data-override`, `OverrideStatus` in the panel) and M1 feature 13 (chip note `N adag · <cook>`).

## Goal

Show on the plan which placements were ordered in the Kifli (feature 5 marks them), and let the user clear the marker on one placement so the next shopping plan includes it again. Keep every other slot save from dropping the flags.

## Non-goals

- Any backend change.
- Setting the marker from the UI (only feature 5's cart fill sets it), or an undo after clearing.
- A warning before a servings or override change on an ordered placement (decided: none; the panel's status note says it beforehand, see Behavior).
- Showing when or in which cart it was ordered.
- Any change to the shopping page (it reads the plan fresh on every load).

## Behavior

### Chip marker (`EntryChip` in `PlanPage.tsx`)

- A dish chip (`data-kind="dish"`) whose entry has `ordered === true` renders `<span data-ordered>` with text `✓ megrendelve`: the `✓` in its own `<span aria-hidden="true">`, then a space and `megrendelve` (lowercase). `textContent` is exactly `✓ megrendelve`; the chip's accessible name ends with `megrendelve` (the check mark is not read out). Wording follows the shopping page (`már megrendelted`, `megjelölve megrendeltként`).
- `ordered` `false` or absent: no such element; the chip's text is unchanged (`textContent === title` without a note or override).
- Leftovers chips never show it, even if the data says `ordered: true` (the server never does; the leftovers branch simply does not render it).
- A chip of an unknown dish (`Ismeretlen étel`) shows it when the data says so (same as the override marker).
- Child order: title `span` (still `firstElementChild`), note `small` (if any), **ordered marker**, override marker `data-override` (if any; it stays `lastElementChild`, as M2 feature 11's test pins). The marker is a `span`, so `chip.querySelector("small")` still returns the note.
- Classes: `whitespace-nowrap text-xs font-medium text-green-700` (green-700 on white ≈ 5:1; green = done, amber stays for the override warning).
- Past days show it like any other day (no date condition).

### Layout at 390px

No chip class changes: the chip is already `inline-flex max-w-full flex-wrap items-center gap-x-2 gap-y-0.5 break-words rounded-2xl` (M2 feature 11), so it wraps only between its parts, and every part except the title is `whitespace-nowrap`. `✓ megrendelve` at `text-xs` is about 80px wide; in the 390px plan the chip column is about 200px wide, so:

- title + marker (short title such as `Lecsó`): one line;
- a long title, or title + note + marker + override marker (the worst case: `Paprikás csirke` / `6 adag · Anna` / `✓ megrendelve` / `módosított hozzávalók`): each part on its own line at most, never wrapping inside a part, never wider than the row. The marker adds at most one line, and only when the line before it is full; nothing else on the chip changes.

"Not worse" means: no horizontal page scroll, every chip inside its row, the marker on one line (height ≤ 20px) and inside the chip, and a chip without the marker exactly as before.

### Panel status (`DishPanel`, normal mode)

When the dish is known and the entry exists (the condition that shows the servings stepper) **and** `entry.ordered === true`, directly after the `Étel szerkesztése` link and **before** the servings stepper, show a block:

- `<p class="mt-2 text-sm text-green-700">Megrendelve a Kifliről, a következő bevásárlásból kimarad.</p>`
- `<p class="mt-1 text-xs text-gray-500">Ha az adagot vagy a hozzávalókat módosítod, újra bekerül a bevásárlásba.</p>`
- button **`Megrendelt jelölés törlése`**: `inline-flex min-h-10 items-center text-sm text-green-700 underline disabled:opacity-40` (the reset-button style of M2 feature 11), `disabled` while the slot is saving (`busy`).

Decision on placement: above the stepper, so the note that a servings or ingredient change clears the marker is read before those controls. Unordered placement, leftovers panel, unknown dish: no block. In the override editor (edit mode) the block is not shown (the editor replaces the controls, as for `OverrideStatus`); it returns after `Mégse` or a save without a change (which sends nothing). A save that changes the list clears the marker on the server, so the block does not return (see "Other saves keep the flags").

Decision on warning: no confirmation and no pre-change warning for servings/override changes. The hint line above is the only notice; after the PUT the marker is simply gone (the server decides, the client renders its reply).

### Clearing

1. `Megrendelt jelölés törlése` saves at once through the page's normal `save()`; **no confirmation**. Why: nothing the user built is lost; the worst outcome of a stray tap is that the dish shows up again on the next shopping review, which lists every line with its dishes before anything goes to the cart. M2 feature 11 confirmed its reset because a hand-made list was thrown away; that does not apply here.
2. Body: `withoutOrdered(cachedSlot, dish)`: this dish's placement copied with `ordered: false` (explicit, servings/cook/override kept), every other entry copied unchanged (their `ordered` included), `not_cooking: false`. Cached slot read at click time (`slots.get(key)`, as servings/cook do).
3. While it saves: the usual slot `busy` state; the chip, the clear button, stepper, cook buttons and editor button are disabled; a second click sends nothing.
4. Success: the slot the server returns is stored (`store`): the chip loses its marker, the panel (still open) loses the block; the other placements keep theirs. Survives a reload. The next shopping plan includes the placement (backend feature 4; not asserted in the frontend tests beyond the PUT body).
5. Failure: page alert `A változást nem sikerült menteni.`; cached slot unchanged, so marker, block and (enabled) button stay.
6. Closing the sheet mid-save: the PUT still finishes and updates the chip, as every `save()`.

### Other saves keep the flags

All slot helpers copy entries with a spread, so the cached `ordered` values go back on every save:

- cook change (`withCook`), adding a dish (`withPlacement`), removing another (`withoutPlacement`), adding/removing leftovers: every other placement's flag is sent back unchanged; the server keeps it, the markers stay. A cook change keeps the changed placement's flag too.
- New entries (`withPlacement`, `withLeftover`) carry **no** `ordered` key (the server treats absent as `false`).
- Servings (`withServings`) and override (`withIngredients`, editor save or reset) on an ordered placement: the client still sends `ordered: true` for it; the server clears it because servings/override changed; the page stores the server's slot, so the marker and the block disappear after the response. Other placements keep theirs.

Decision: helpers never add an `ordered` key to an entry that lacks one (only `withoutOrdered` writes `ordered: false`). So existing tests whose fixtures have no `ordered` key send exactly the bodies they assert today; no existing test changes.

## Design

### `frontend/src/api/types.ts`

`PlanEntry` gets `ordered?: boolean;` after `ingredients` (optional: existing literals and fixtures stay valid; responses always carry it). Comment: `// M3 feature 3: part of a cart the app filled. The server keeps it only when sent back unchanged.`

### `frontend/src/lib/picker.ts`

Add (after `withIngredients`):

```ts
// M3 feature 10: docs/milestones/03-kifli-order/10-ordered-marker-in-the-plan.md
export function withoutOrdered(slot: PlanSlot | undefined, dish: number): PlanSlotIn {
  const entries = (slot?.entries ?? []).map((e) => (!e.leftover && e.dish === dish ? { ...e, ordered: false } : { ...e }));
  return { not_cooking: false, entries };
}
```

No other helper changes; they must keep copying with `{ ...e }` (the new tests pin that each keeps `ordered`).

### `frontend/src/pages/PlanPage.tsx`

- `EntryChip`: between the note `small` and the `data-override` span:
  ```tsx
  {entry.ordered === true && (
    <span data-ordered className="whitespace-nowrap text-xs font-medium text-green-700">
      <span aria-hidden="true">✓</span> megrendelve
    </span>
  )}
  ```
- `const clearOrdered = (sh: SlotSheet, dish: number) => void save(sh.date, sh.meal.id, withoutOrdered(slots.get(slotKey(sh.date, sh.meal.id)), dish));` (next to `resetIngredients`; the sheet is not closed), import `withoutOrdered`, pass `onClearOrdered={() => clearOrdered(sheet, sheet.dish)}` to `DishPanel`.

### `frontend/src/components/plan/DishPanel.tsx`

New prop `onClearOrdered: () => void` (comment `// clears the ordered marker (M3 feature 10)`). Inside the `dish && entry` fragment, before `<ServingsStepper …/>`, render a small local `OrderedStatus({ busy, onClear })` when `entry.ordered === true` (markup per Behavior; no local state, no confirmation).

### `docs/hungarian-ui.md`

- **Plan dish panel** bullet: add: for an ordered placement, above the servings, `Megrendelve a Kifliről, a következő bevásárlásból kimarad.`, `Ha az adagot vagy a hozzávalókat módosítod, újra bekerül a bevásárlásba.` and the button `Megrendelt jelölés törlése` (milestone 3 feature 10, no confirmation).
- **Plan chip marker** bullet: add: an ordered placement shows `✓ megrendelve` (the ✓ hidden from screen readers) after the note and before `módosított hozzávalók` (milestone 3 feature 10).

## Test plan

New, already in place (vitest, mocked `fetch`):

- `frontend/src/lib/picker.ordered.test.ts` (10 tests): `withoutOrdered` (explicit `false` on that placement only, servings/cook/override kept, others' flags kept, no key added to keyless entries, not mutating, leftovers of the same dish untouched, no placement → nothing added); every other helper (`withPlacement`, `withoutPlacement`, `withLeftover`, `withoutLeftover`, `withCook`, `withServings`, `withIngredients`, `withoutUnknownCooks`) keeps `ordered` on the entries it copies, sends it back on the changed one, and adds new entries without the key. The 7 pinning tests pass already (the helpers spread); the 3 `withoutOrdered` tests fail with `withoutOrdered is not a function`.
- `frontend/src/pages/PlanPage.ordered.test.tsx` (13 tests). In-memory backend whose PUT applies the server rule (keeps `ordered` only for `ordered: true` + same dish stored in the slot + same effective servings (null = 4) + same override as JSON; leftovers `false`) and echoes every key (`ingredients ?? null`, `ordered`). Covers: chip marker present/absent (`false`, missing key, leftovers with `true`), text, `aria-hidden` ✓, accessible name, `span` not `small`; child order with note and override marker, override still last, `whitespace-nowrap`/`text-xs`, chip `flex-wrap`; past day (`?tol=2030-03-04&ig=2030-03-08`, Tegnap) chip and panel; panel status texts, button `min-h-10`, before the `Adag` group, none for unordered or leftovers; clear → exact PUT body, panel stays, block and marker gone, override and other flag kept, survives remount, no confirmation; busy state and double click; PUT 500 → alert and everything kept; cook change, adding a dish (picker, new entry without `ordered`), removing another dish keep flags and markers; servings `Több` and override reset send `ordered: true` and the marker goes after the reply.

Run now: `cd frontend && npx vitest run` → **15 failed, 620 passed (635 tests in 55 files)**. The 15: 3 `withoutOrdered` (not a function) and 12 page tests (no `[data-ordered]`, no status text/button; with the marker absent the "flags kept" tests fail on their marker assertions). The leftovers-panel test passes already. A throwaway implementation following this spec made all 635 pass and `npx tsc -b` clean; it was removed.

Existing tests: **none change.** Their fixtures and mock echoes have no `ordered` key, the helpers add none, and the marker renders only for `ordered === true`, so exact PUT bodies, chip `textContent`, `firstElementChild`, `small` and M2 feature 11's `lastElementChild` assertions all hold.

## Acceptance criteria

- [ ] `cd frontend && npx vitest run` passes: **635 tests in 55 files**. No test file edited.
- [ ] `cd frontend && npm run build` passes (includes `tsc -b`). (No frontend lint config; nothing to compare.)
- [ ] `cd backend && uv run pytest` still passes: 422 tests (no backend change).
- [ ] `git diff --stat` touches only `frontend/src/api/types.ts`, `frontend/src/lib/picker.ts`, `frontend/src/pages/PlanPage.tsx`, `frontend/src/components/plan/DishPanel.tsx`, `docs/hungarian-ui.md`, this spec's and the README's `Status:` lines.
- [ ] Greps outside tests: `grep -rn "data-ordered" frontend/src --include=*.tsx | grep -v "\.test\."` → exactly the chip span in `PlanPage.tsx`; `grep -rn "withoutOrdered" frontend/src | grep -v "\.test\."` → its definition in `picker.ts` and the import and call in `PlanPage.tsx`; `grep -rn "ordered: true" frontend/src | grep -v "\.test\."` → nothing (the client never sets the flag).
- [ ] Manual check below passes at 390px and 1280px.

### Manual check

No backend runs: every `/api/` request is mocked in the browser. Never touch `backend/data/app.db`, `backend/data/kifli_auth.json` or the real Kifli cart (the mock answers every Kifli route; nothing reaches Kifli). Use port `4791` (not 8000; check with `lsof -nP -iTCP:4791 -sTCP:LISTEN`, pick another free port if busy and use it throughout).

1. `cd frontend && npm run build && npx vite preview --port 4791 --strictPort` (terminal A). `U = "http://localhost:4791"` (use `localhost`, not `127.0.0.1`).
2. In the scratchpad: `mkdir -p <scratchpad>/pw && cd <scratchpad>/pw && npm i playwright-core`; write one script there and run it with `node`, with the sandbox disabled. `chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" })`.
3. Dates from the real clock in the script: `iso(n)` = local date `n` days from today as `YYYY-MM-DD`; `T = iso(0)`, `Y = iso(-1)`, `D1 = iso(1)`. Don't run across midnight. `md(iso)` = `new Intl.DateTimeFormat("hu-HU", {month:"short", day:"numeric", timeZone:"UTC"}).format(new Date(iso + "T00:00:00Z"))`. Open `U + "/?tol=" + Y + "&ig=" + iso(3)`.
4. Mock, per page, before navigating: `page.route("**/*", route => { const u = new URL(route.request().url()); if (!u.pathname.startsWith("/api/")) return route.continue(); … })`. Count requests by method + pathname (`page.on("request")`). Shapes:
   - `GET /api/settings/meals` → `[{"id":"reggeli","name":"Reggeli"},{"id":"ebed","name":"Ebéd"},{"id":"vacsora","name":"Vacsora"}]`
   - `GET /api/settings/team` → `[{"id":"me","name":"Én"},{"id":"p_anna","name":"Anna"}]`
   - `GET /api/recipes` → three summaries, each `{id, title, servings: 4, ingredient_count: 1, updated_at: "2030-01-01T00:00:00Z", meals: [], side: "none"}`: `1 "Paprikás csirke"`, `2 "Lecsó"`, `3 "Rizs"`.
   - `GET /api/plan?start&end` → the slots of an in-script store whose `date` is in range. A slot is `{date, meal, not_cooking: false, entries}`; an entry is `{leftover, dish, servings, cook, ingredients, ordered}` with every key present. Seed:
     - `T|ebed`: `{leftover:false, dish:1, servings:6, cook:"p_anna", ingredients:[{"name":"Csirkemell","amount":40,"unit":"dkg","source":"home","kifli_product":null}], ordered:true}`, `{leftover:false, dish:2, servings:null, cook:null, ingredients:null, ordered:true}`, `{leftover:true, dish:3, servings:null, cook:null, ingredients:null, ordered:false}`
     - `T|vacsora`: `{leftover:false, dish:3, servings:null, cook:null, ingredients:null, ordered:false}`
     - `Y|vacsora`: `{leftover:false, dish:2, servings:null, cook:null, ingredients:null, ordered:true}`
     - `D1|ebed`: `{leftover:false, dish:1, servings:null, cook:null, ingredients:null, ordered:true}`
   - `PUT /api/plan/{date}/{meal}` → parse the body, log it, and answer with the slot built by the server rule: for each entry, `ingredients = leftover ? null : (ingredients ?? null)`; `ordered = !leftover && body ordered === true && the stored slot has a non-leftover entry of the same dish && (stored.servings ?? 4) === (servings ?? 4) && JSON.stringify(stored.ingredients ?? null) === JSON.stringify(ingredients ?? null)`; store it (delete when not cooking is false and entries empty) and return `{date, meal, not_cooking, entries}`.
   - `GET /api/kifli/status` → `{"connected":true}`; any other `/api/` request → abort and log (a logged abort fails the check).
   After each step wait until the PUT count stops changing (poll every 100ms until unchanged for 500ms).
5. Helpers: `card(iso)` = `[data-testid=plan-days] > section` whose `aria-label` ends with `, ${md(iso)}`; `row(iso, meal)` = its `role=group` named `meal`; `chip(iso, meal, title)` = that row's `[data-kind=dish]` containing `title`; `mk(c)` = `c.locator("[data-ordered]")`; `dlg` = `role=dialog`. After each step: `document.documentElement.scrollWidth <= innerWidth`; every dish chip's box inside its row's box (±1px); an open dialog fits the viewport width; a screenshot into the scratchpad.

**390px** (`{width: 390, height: 844}`), fresh page:

- a. `mk(chip(T,"Ebéd","Paprikás csirke"))` text `✓ megrendelve`, box inside the chip, height ≤ 20; the chip's children read `Paprikás csirke` / `6 adag · Anna` / `✓ megrendelve` / `módosított hozzávalók`. `chip(T,"Ebéd","Lecsó")` has the marker; the leftovers chip `Maradék: Rizs` and `chip(T,"Vacsora","Rizs")` have none; `chip(Y,"Vacsora","Lecsó")` (past day) and `chip(D1,"Ebéd","Paprikás csirke")` have it. Screenshot the T card.
- b. Open `chip(T,"Ebéd","Paprikás csirke")`: dialog shows `Megrendelve a Kifliről, a következő bevásárlásból kimarad.`, the hint line, and `Megrendelt jelölés törlése` (box height ≥ 40) above the `Adag` group. Click `Ki főzi?` → `Én`: one PUT whose body has `ordered: true` on dish 1 and dish 2; after it the status is still shown and both T-Ebéd chips keep the marker. Close.
- c. Open `chip(T,"Ebéd","Lecsó")`, click `Megrendelt jelölés törlése`: one PUT, body entries in order: dish 1 with `ordered: true` (servings 6, the override), dish 2 with `ordered: false`, the leftovers entry with `ordered: false`; no confirmation appears; the status disappears, the dialog stays open. Close: Lecsó has no marker, Paprikás csirke keeps it.
- d. Open `chip(D1,"Ebéd","Paprikás csirke")`, click `Több`: the PUT body has `servings: 5, ordered: true`; after the reply the status is gone and the chip has no marker.
- e. `page.reload()`: markers on T Paprikás csirke and Y Lecsó only.

**1280px** (`{width: 1280, height: 800}`), fresh page, fresh seed: repeat a, b and c with the same expectations.

Totals: 390px 3 PUTs, 1280px 2 PUTs; no aborted request. Then stop the preview server.
