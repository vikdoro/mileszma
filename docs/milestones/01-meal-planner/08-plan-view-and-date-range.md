# 8. Plan view and date range

Status: done

## Goal

Replace the placeholder plan page at `/` with the real, read-only plan view from the prototype (`prototypes/meal-plan/index.html`, "Napló" variant): one card per day, one row per meal from the meals setting, real Hungarian dates with weekday names, "Ma" / "Holnap" / "Tegnap", today highlighted. A range bar picks the start and end date, with presets of 3, 5, 7 and 14 days and a "Mától" button. Saved slots from `GET /api/plan` show in their cards and rows: placed dishes as chips with their overrides, leftovers entries visibly different, and "not cooking" slots as a label.

## Non-goals

- Any editing of the plan: no "+" button, no picker, no chip panel, no "not cooking" toggle (features 9–13). Chips are plain, non-interactive elements in this feature.
- The meals and team sheets (features 14, 15) and the progress summary footer (feature 16).
- The "Terv törlése" and "Bevásárlás tervezése" buttons of the prototype.
- Keeping the chosen range across reloads (URL or storage). Every open starts with five days from today.
- Dish colour dots (the prototype's `--c` dots have no data behind them; a neutral dot is fine, or none).
- Backend changes. All endpoints exist (`GET /api/settings/meals`, `GET /api/settings/team`, `GET /api/recipes`, `GET /api/plan`).
- Refactoring `lib/suggest.ts` to use the new date helpers.

## Behavior

### Today

- "Today" is the browser's local calendar date, as `YYYY-MM-DD`. `PlanPage` takes an optional `today?: string` prop; when it is missing it uses `todayIso()` (local date of `new Date()`). Tests always pass a fixed far date (`2030-03-06`, a Wednesday). `App.tsx` renders `<PlanPage />` without the prop.

### Range

- The range is `{ start, end }`, ISO dates, `start <= end`, inclusive, at most `MAX_DAYS = 31` days.
- Default on mount: `start = today`, `end = today + 4` (five days).
- Range bar, in this order (wraps on a phone):
  - `<input type="date" aria-label="Első nap">` with value `start`, a `–` separator, `<input type="date" aria-label="Utolsó nap">` with value `end` and `min={start}`.
  - Preset buttons `3 nap`, `5 nap`, `7 nap`, `14 nap`. A preset sets `end = start + n - 1` and keeps `start`. The button whose `n` equals the current number of days has `aria-pressed="true"`, the others `aria-pressed="false"` (with a custom 9-day range none is pressed).
  - Button `Mától`: `start = today`, keeps the number of days.
- Changing `Első nap` moves the window: the new start keeps the current number of days (`end = newStart + days - 1`). Earlier (past) dates are allowed.
- Changing `Utolsó nap`: `end = newEnd`; an end before `start` gives a one-day range (`end = start`); more than 31 days is clamped to `start + 30`.
- An empty input value (the user cleared the field) is ignored; the range stays.

### Data loading

- On mount, in parallel: `GET /api/settings/meals`, `GET /api/settings/team`, `GET /api/recipes`.
- For the current range: `GET /api/plan?start=<start>&end=<end>`, again whenever the range changes.
- Slots are kept in a cache keyed by `date|meal`. A plan response for a range replaces every cached slot whose date is inside that range. Cards render from the cache, so a range change shows the cards of the new range at once (already known slots included) and fills in when the response arrives.
- A plan response for a range that is no longer the current range is still merged into the cache (it is correct data) but must not cause an error or a wrong display.
- While meals, team or dishes are not loaded yet: the range bar and `Betöltés…` show, no cards.
- If any request fails: show `A tervet nem sikerült betölteni.` (a `role="alert"` element). The `<h1>` and range bar stay.

### Page

- `<h1>Étkezésterv</h1>` stays (pinned by `App.test.tsx`). The range bar sits next to it on desktop and below it on a phone.
- The cards container has `data-testid="plan-days"`; one card per day of the range, in date order.

### Day card

- A `<section>` with `aria-label` = `"<title>, <monthDay>"`, where
  - `weekday` = `Intl.DateTimeFormat("hu-HU", { weekday: "long", timeZone: "UTC" })` of the date (`szerda`),
  - `monthDay` = `Intl.DateTimeFormat("hu-HU", { month: "short", day: "numeric", timeZone: "UTC" })` (`márc. 6.`),
  - `rel` = `Ma` (today), `Holnap` (today + 1), `Tegnap` (today − 1), otherwise none,
  - `title` = `"<rel> · <weekday>"` when there is a `rel`, else `weekday`.
  - Examples with today 2030-03-06: `Ma · szerda, márc. 6.`, `Holnap · csütörtök, márc. 7.`, `Tegnap · kedd, márc. 5.`, `hétfő, márc. 4.`.
- Header: `title` in bold (CSS `capitalize`, so the text node stays lowercase), `monthDay` muted, and on the right a counter `"<planned>/<meals>"`, where `planned` counts this day's rows that are not cooking or have at least one entry. Full days (`planned == meals`) show the counter in the accent colour.
- Today's card: `aria-current="date"` and the accent-soft header background (`#e7f2e5` in the prototype). No other card has `aria-current`. Weekend headers get a faint tint.
- One row per meal, in the meals setting order: `<div role="group" aria-label="<meal name>">` with the meal name on the left (fixed ~74px column, muted; fainter when the row is empty) and the row content.

### Row content

- **Not cooking** (`not_cooking: true`): italic, faint text `Nem főzök` with one team member, `Nem főzünk` with two or more.
- **Entries**, in API order, as wrapping pill chips (`rounded-full`, border, white background, like `.dish` in the prototype). Each chip has `data-kind="dish"` (placement) or `data-kind="leftover"`.
  - Placement chip text: the dish title, then, if there are overrides, a small muted part: `"<servings> adag"` when `servings` is not `null`, and the cook's team name when `cook` is not `null` and in the team, joined by ` · `. Example textContent: `Gulyásleves6 adag · Anna` (title and small part are separate elements; tests match by element text). No small part when there are no overrides.
  - Leftovers chip: dashed border, muted/italic look (a different `className` from a placement chip), no overrides; its exact `textContent` is `Maradék: <dish title>`, or `Maradék` when `dish` is `null`.
  - A placement chip without overrides has exactly the dish title as `textContent`; the overrides part is its own element whose text is exactly e.g. `6 adag · Anna`, `3 adag` or `Anna`.
  - A dish id not in the dish list shows `Ismeretlen étel` as its title. A cook id not in the team shows no cook.
- **Empty** (no stored slot): only the meal name.

### Layout

- One column at 390px; cards side by side on wider screens. Use a CSS grid with `grid-cols-[repeat(auto-fill,minmax(310px,1fr))]` (prototype: `minmax(310px, 1fr)`), `gap` ~14px, `items-start`. With `main`'s `px-4` at 390px the content is 358px, so auto-fill gives exactly one column; at 1280px desktop (`max-w-6xl`) it gives three.
- No horizontal page scroll at 390px: long dish titles wrap inside the chip (`max-w-full`, `break-words`), the range bar wraps (`flex-wrap`).
- Rows have `min-h-11` (44px).

## Design

### `frontend/src/lib/dates.ts` (new, pure; a stub with these signatures that throws `not implemented` is already in place)

```ts
export const MAX_DAYS = 31;
export const PRESETS = [3, 5, 7, 14] as const;

export interface DateRange { start: string; end: string } // ISO, inclusive

export function todayIso(now?: Date): string;               // local Y-M-D of `now` (default new Date())
export function addDays(iso: string, n: number): string;     // UTC arithmetic, DST-safe
export function diffDays(from: string, to: string): number;  // to - from in whole days
export function rangeDays(range: DateRange): string[];       // every date start..end
export function rangeLength(range: DateRange): number;       // diffDays + 1

export function defaultRange(today: string): DateRange;               // today .. today+4
export function withPreset(range: DateRange, days: number): DateRange; // keep start
export function withStart(range: DateRange, start: string): DateRange; // keep length
export function withEnd(range: DateRange, end: string): DateRange;     // end<start → 1 day; clamp to MAX_DAYS
export function fromToday(range: DateRange, today: string): DateRange; // start=today, keep length

export interface DayInfo {
  date: string;
  weekday: string;   // "szerda"
  monthDay: string;  // "márc. 6."
  rel: "Ma" | "Holnap" | "Tegnap" | null;
  title: string;     // "Ma · szerda" or "szerda"
  isToday: boolean;
  isWeekend: boolean;
}
export function dayInfo(iso: string, today: string): DayInfo;
```

Reason: date logic separate from React and testable with any "today"; UTC formatting so the machine's time zone never shifts a date.

### `frontend/src/api/client.ts`

Add (types `SettingItem`, `PlanSlot` exist in `types.ts`):

```ts
getTeam: () => request<SettingItem[]>("GET", "/settings/team"),
getPlan: (start: string, end: string) =>
  request<PlanSlot[]>("GET", `/plan?start=${start}&end=${end}`),
```

The URL must be exactly `/api/plan?start=YYYY-MM-DD&end=YYYY-MM-DD` (tests match it).

### `frontend/src/pages/PlanPage.tsx` (rewrite)

- `export function PlanPage({ today }: { today?: string } = {})`.
- State: `range`, `meals`, `team`, `dishes` (from `listRecipes`, a `Map<number, RecipeSummary>`), slot cache `Map<string, PlanSlot>`, `error`.
- Split into small components in the same file or `frontend/src/components/plan/` (`RangeBar`, `DayCard`, `EntryChip`), whichever stays readable. Tailwind classes only; colours follow the prototype (accent `green-700`/`#2f7d32`, accent-soft `#e7f2e5` or `green-50`, lines `gray-200`).
- No interactive elements inside cards (feature 9 adds them).

### Strings (add nothing else visible)

`Étkezésterv`, `Első nap`, `Utolsó nap`, `3 nap`, `5 nap`, `7 nap`, `14 nap`, `Mától`, `Ma`, `Holnap`, `Tegnap`, `Betöltés…`, `A tervet nem sikerült betölteni.`, `Nem főzök`, `Nem főzünk`, `<n> adag`, `Maradék`, `Maradék: <title>`, `Ismeretlen étel`.

## Test plan

- `frontend/src/lib/dates.test.ts` (new, 17 tests): `todayIso` uses the local date; `addDays` across month/year ends and DST dates; `diffDays`; `rangeDays`/`rangeLength`; `defaultRange`; `withPreset`; `withStart` keeps the length and allows past dates; `withEnd` normal, before start, clamped at 31; `fromToday`; `dayInfo` for Ma/Holnap/Tegnap/plain/weekend and the Hungarian weekday and month abbreviation.
- `frontend/src/pages/PlanPage.test.tsx` (new, 15 tests), `fetch` stubbed, `today="2030-03-06"`:
  - five cards from today by default, with titles/aria-labels, today's `aria-current="date"`, `5 nap` pressed, inputs' values, and the plan request URL;
  - five meal rows per card in settings order, with renamed meals;
  - `14 nap` shows 14 cards and requests the new range; `3 nap`;
  - an earlier `Első nap` keeps five days and shows past days (`Tegnap`, plain weekday);
  - `Utolsó nap` changes the length; before start → one day; beyond 31 → clamped;
  - `Mától` returns to today with the length kept;
  - slots in the right card and row: placements, servings and cook overrides on the chip, main cook not shown;
  - leftovers chips (`data-kind="leftover"`, `Maradék: …` and `Maradék`) vs `data-kind="dish"`;
  - not cooking label with one and with two team members;
  - day counter `planned/meals`;
  - unknown dish id → `Ismeretlen étel`;
  - error alert when the plan request fails;
  - the grid container uses the auto-fill column class.
- `frontend/src/App.test.tsx` (unchanged) must keep passing: `/` still has the `Étkezésterv` heading and no "recept" text, with the plan requests answered by 404.

## Acceptance criteria

- [ ] `cd frontend && npx vitest run` passes: 131 tests in 11 files (99 existing + 17 + 15), with no test changed.
- [ ] `cd frontend && npm run build` passes (type check included).
- [ ] No backend file changed (`git status backend` clean apart from ignored files).
- [ ] Manual, on a copy of the real database (dishes 1 "Bread" and 2 "majom", the five default meals, team `[{"id":"me","name":"Én"}]`). Check the ports are free first: `lsof -nP -iTCP:8767 -sTCP:LISTEN` and `lsof -nP -iTCP:5182 -sTCP:LISTEN` print nothing (8000 is taken by an unrelated process; pick other ports if busy). Run from the repo root.
  1. `mkdir -p backend/data/scratch && cp backend/data/app.db backend/data/scratch/kifli-plan-view.db`
  2. `cd backend && KIFLI_APP_DB=data/scratch/kifli-plan-view.db uv run uvicorn app.main:app --host 127.0.0.1 --port 8767`
  3. Seed slots (another terminal, macOS `date`):
     ```sh
     T=$(date +%F); T1=$(date -v+1d +%F); Y=$(date -v-1d +%F)
     H='content-type: application/json'; B=http://127.0.0.1:8767/api
     curl -s -X PUT -H "$H" -d '[{"id":"me","name":"Én"},{"name":"Anna"}]' $B/settings/team
     A=$(curl -s $B/settings/team | python3 -c 'import json,sys; print(json.load(sys.stdin)[1]["id"])')
     curl -s -X PUT -H "$H" -d "{\"entries\":[{\"dish\":1,\"servings\":6},{\"dish\":2,\"cook\":\"$A\"}]}" $B/plan/$T/ebed
     curl -s -X PUT -H "$H" -d '{"entries":[{"leftover":true,"dish":1},{"leftover":true}]}' $B/plan/$T1/ebed
     curl -s -X PUT -H "$H" -d '{"not_cooking":true}' $B/plan/$T/vacsora
     curl -s -X PUT -H "$H" -d '{"entries":[{"dish":2}]}' $B/plan/$Y/reggeli
     ```
  4. `cd frontend && KIFLI_API_PROXY=http://127.0.0.1:8767 npx vite --host 127.0.0.1 --port 5182 --strictPort`
  5. Open `http://127.0.0.1:5182/` at 390×844: five cards in one column, the first `Ma · <weekday>` with a green header and counter `2/5`; its Ebéd row shows chips `Bread` + `6 adag` and `majom` + `Anna`; Vacsora shows `Nem főzünk`. Tomorrow's Ebéd shows two dashed chips `Maradék: Bread` and `Maradék`. No horizontal scroll (`document.documentElement.scrollWidth <= 390` in the console).
  6. Click `14 nap` (e.g. `[...document.querySelectorAll('button')].find(b => b.textContent === '14 nap').click()`): 14 cards. Set `Első nap` to yesterday (type the date into the field): the first card is `Tegnap · …` with `majom` in Reggeli, 14 days shown. Click `Mától`: back to today first.
  7. At 1280×800: three cards per row, side by side.
  8. Stop both servers; `rm backend/data/scratch/kifli-plan-view.db`.
