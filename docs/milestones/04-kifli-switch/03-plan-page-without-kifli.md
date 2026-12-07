# Plan page without Kifli

Status: done

Milestone 4, feature 3. Feature list and milestone decisions: `docs/milestones/04-kifli-switch/README.md`. Plan: `docs/plan.md` (Milestone 4). Builds on feature 2 (`02-navigation-and-dish-list-without-kifli.md`, done): components read the switch with `useKifliEnabled()` from `frontend/src/lib/kifliSwitch.tsx`, which is `true` (on) without a provider. Ordered markers as they are today: `docs/milestones/03-kifli-order/10-ordered-marker-in-the-plan.md`. Wording: `docs/hungarian-ui.md`.

## Goal

With Kifli off, the plan page shows nothing about Kifli or shopping: no `Bevásárlás tervezése` button, no `✓ megrendelve` chip marker, and no ordered status block (`Megrendelve a Kifliről…`, its hint and `Megrendelt jelölés törlése`) in the dish panel. Ordered markers already stored stay on their placements, because every slot save keeps sending them back, so they show again when Kifli is turned on. With it on, the page is as it is today.

## Non-goals

- Ingredient rows and the one-occasion override editor's rows, product search, product card and connect prompt (feature 4). The panel's `Hozzávalók ennél az alkalomnál` button and the override editor stay as they are in this feature.
- Any change to `lib/picker.ts`, the API types or the backend. The server's ordered rule is unchanged with Kifli off (backend feature 1).
- Clearing or hiding markers in the data. They are hidden on screen only.
- The menu, the dish list and the shopping route (feature 2, done).

## Behavior

"Off" means the component reads `useKifliEnabled() === false`.

### Header

- Off: no `Bevásárlás tervezése` link. The header still has the date range bar, `Étkezések (N)` and `Csapat (N)` in the same row markup. No request to `/api/kifli/…` or `/api/shopping/…`.
- On: the link is there with the same `href` as today (`shoppingPath(shoppingRangeFromPlan(range, today))`).

### Chips

- Off: a dish chip never renders the `[data-ordered]` span, whatever `entry.ordered` says. An ordered placement's chip is identical to an unordered one: same classes, same children (title `span`, note `small` if any, override marker `[data-override]` if any, still last), `textContent` and accessible name without `megrendelve`.
- On: unchanged (marker after the note, before the override marker).
- Leftovers chips: never a marker, as today.

### Dish panel (`DishPanel`, normal mode)

- Off: no `OrderedStatus` block for an ordered placement. The panel then reads exactly like an unordered placement's panel: title, `Étel szerkesztése`, servings stepper, cook choice (2+ people), `Hozzávalók ennél az alkalomnál`, override status if any, `Eltávolítás innen`.
- On: unchanged.
- The leftovers panel and the dish picker have no Kifli or shopping wording today; they stay as they are (pinned by a test). The meals and team sheets have none either.

### Saves keep the markers

No change in the save code. Every slot helper copies entries with a spread, so a save with Kifli off sends each stored `ordered` value back unchanged:

- cook change, adding a dish, removing another dish, adding or removing a leftover: each remaining placement's `ordered` goes back as stored, and the server keeps `true`.
- **Decision:** a servings change or an override save/reset on an ordered placement clears its marker on the server, as it does with Kifli on (the client still sends `ordered: true`; the server's rule drops it because the order no longer matches what is planned). Kifli off doesn't freeze the marker; it only hides it. Why: the marker means "this placement as planned is already in an order"; after the amount changes it isn't, whichever way the switch is set. No test changes this; it follows from the backend rule.
- `clearOrdered` and `onClearOrdered` stay wired; with Kifli off nothing on screen calls them.

## Design

Every component reads the switch itself with `useKifliEnabled()` (feature 2's rule). No new props.

### `frontend/src/pages/PlanPage.tsx`

- `import { useKifliEnabled } from "../lib/kifliSwitch";`
- `PlanPage`: `const kifli = useKifliEnabled();` and render the `Bevásárlás tervezése` `Link` only when `kifli`. Nothing else in the header changes.
- `EntryChip`: `const kifli = useKifliEnabled();` and render the `[data-ordered]` span only when `kifli && entry.ordered === true`. Call the hook before the leftovers early return (hooks rule).

### `frontend/src/components/plan/DishPanel.tsx`

- `import { useKifliEnabled } from "../../lib/kifliSwitch";`
- `DishPanel`: `const kifli = useKifliEnabled();` at the top (before the `editing` early return), and render `<OrderedStatus …/>` only when `kifli && entry.ordered === true`. `OrderedStatus` itself doesn't change.

### `docs/hungarian-ui.md`

- Line with "the plan header link `Bevásárlás tervezése`": add "(only with Kifli on)".
- **Plan dish panel** bullet: after the ordered status sentence, add "Only with Kifli on (milestone 4 feature 3)."
- **Plan chip marker** bullet: after the `✓ megrendelve` sentence, add "Only with Kifli on; the marker stays stored while it's off (milestone 4 feature 3)."

## Test plan

New file `frontend/src/pages/PlanPage.kifliOff.test.tsx` (9 tests). `PlanPage` inside `KifliSwitchContext.Provider` with `false` or `true`, fetch stubbed with an in-memory backend that applies the server's ordered rule (same as `PlanPage.ordered.test.tsx`) and records every URL:

- Header off: no `Bevásárlás tervezése`; `Étkezések (3)` and `Csapat (2)` present; page text has no `/kifli|bevásárl|megrendel|kosár/i`; no `/api/kifli` or `/api/shopping` request.
- Chips off: ordered chip has no `[data-ordered]`, text and accessible name are the title, same class as an unordered chip; with note and override the children are title, note, override marker (override last).
- Panel off: no status, hint or clear button; no Kifli wording; stepper, cook choice and ingredients button present; the panel's markup equals that of the same dish unordered in another meal; no PUT.
- Picker and leftovers panel off: no Kifli wording, no Kifli/shopping request.
- Saves off: cook change sends `ordered: true` back on both ordered placements and `false` on the leftover (exact body), store keeps them; adding a dish and removing another keep the remaining flag; a marker kept while off shows on the chip when the page is rendered again with the provider on.
- On (explicit provider): button with today's `href`, chip marker, panel status, hint and clear button.

Existing tests are not edited. They render without a provider, so they stay on and keep passing.

Run now: `cd frontend && npx vitest run` → **5 failed, 670 passed (675 tests in 59 files)**, all 5 in the new file (header, both chip tests, panel, cook-change test: the marker or status is still on screen with Kifli off). The 4 that pass already pin behaviour that must not change (picker/leftovers wording, add/remove flags, off→on marker, on view). A throwaway implementation following this spec made all 675 pass and `npx tsc -b` clean; it was removed.

## Acceptance criteria

- [ ] `cd frontend && npx vitest run` passes: 675 tests in 59 files, no test file edited. Known intermittent test, not part of this feature: `PlanPage.newDish.test.tsx` › "saving from the editor places the new dish in the slot it was started from". If only that one fails and it passes on rerun, report it as such and leave it alone.
- [ ] `cd frontend && npm run build` passes (includes `tsc -b`).
- [ ] `cd backend && uv run pytest` still passes (464 tests; no backend change).
- [ ] `git diff --stat` touches only `frontend/src/pages/PlanPage.tsx`, `frontend/src/components/plan/DishPanel.tsx`, `docs/hungarian-ui.md`, and the `Status:` lines of this spec and the README.
- [ ] `grep -rn "useKifliEnabled" frontend/src/pages/PlanPage.tsx frontend/src/components/plan/DishPanel.tsx` shows the import and one call in each of `PlanPage`, `EntryChip`, `DishPanel`. `grep -rn "getConfig\|\"/config\"" frontend/src | grep -v '\.test\.'` still shows only `api/client.ts` and `lib/kifliSwitch.tsx`.

### Manual check

Don't use port 8000 or the real database (the user's own backend may be on 8000). A backend started with `KIFLI_ENABLED=1` still uses the real `backend/data/kifli_auth.json` even with `KIFLI_APP_DB` set, so in step 7 only look; never press anything that fills the cart. Use the fixed folder `/tmp/kifli-m4-f3` (literal path; don't build it from a variable or `$(…)`).

1. `lsof -nP -iTCP:8765 -iTCP:5199 -sTCP:LISTEN` prints nothing. `mkdir -p /tmp/kifli-m4-f3`.
2. Off: `cd backend && KIFLI_APP_DB=/tmp/kifli-m4-f3/app.db uv run uvicorn app.main:app --port 8765`; in another shell `cd frontend && KIFLI_API_PROXY=http://localhost:8765 npx vite --port 5199 --strictPort`.
3. Seed:
   - `curl -s -X POST localhost:8765/api/recipes -H 'Content-Type: application/json' -d '{"title":"Paprikás csirke","servings":4}'` and the same for `Lecsó` (ids 1 and 2 in a fresh DB; use the returned ids).
   - `curl -s -X PUT localhost:8765/api/settings/team -H 'Content-Type: application/json' -d '[{"id":"me","name":"Én"},{"name":"Anna"}]'`
   - `curl -s -X PUT localhost:8765/api/plan/2030-03-06/ebed -H 'Content-Type: application/json' -d '{"not_cooking":false,"entries":[{"leftover":false,"dish":1,"servings":null,"cook":null},{"leftover":false,"dish":2,"servings":null,"cook":null}]}'`
   - Mark both ordered (only a cart fill sets it through the API): `sqlite3 /tmp/kifli-m4-f3/app.db "UPDATE plan_entries SET ordered=1 WHERE date='2030-03-06' AND meal_id='ebed'"`. Check: `curl -s 'localhost:8765/api/plan?start=2030-03-06&end=2030-03-06'` shows `"ordered":true` twice.
4. Open `http://localhost:5199/?tol=2030-03-04&ig=2030-03-10` at 375 px and at 1280 px: no `Bevásárlás tervezése`, no `megrendelve` on the 2030-03-06 Ebéd chips, and no Kifli or shopping wording anywhere on the page. Open `Paprikás csirke`: no `Megrendelve…` block; the panel shows `Adag`, `Ki főzi?`, `Hozzávalók ennél az alkalomnál`, `Eltávolítás innen`. The Network tab has no `/api/kifli/…` or `/api/shopping/…` request.
5. In that panel click `Anna` under `Ki főzi?`. Then `curl -s 'localhost:8765/api/plan?start=2030-03-06&end=2030-03-06'`: both entries still `"ordered":true`, dish 1 has `"cook"` set to Anna's id.
6. Stop the backend only.
7. On: `cd backend && KIFLI_ENABLED=1 KIFLI_APP_DB=/tmp/kifli-m4-f3/app.db uv run uvicorn app.main:app --port 8765`, reload the page: `Bevásárlás tervezése` is back, both chips show `✓ megrendelve`, and the Paprikás csirke panel shows `Megrendelve a Kifliről, a következő bevásárlásból kimarad.` Don't open the shopping page, connect to Kifli or press anything that fills the cart.
8. Stop both servers; `rm -rf /tmp/kifli-m4-f3`.
