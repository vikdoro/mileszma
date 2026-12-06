# Suggestion function

Status: done

Milestone 1, feature 5. Plan: `docs/plan.md` (Suggestions, Sides in suggestions). Feature list: `docs/milestones/01-meal-planner/README.md`. Uses the dish shape from feature 2 (`02-dish-fields-meals-and-side.md`) and the slot shape from feature 3 (`03-meal-plan-api.md`). UI reference for how it is used: `suggest()` and `openPicker()` in `prototypes/meal-plan/index.html`.

## Goal

A pure TypeScript function that, given the dishes, the plan and a target slot (date + meal), returns the dishes to suggest in that slot, ranked so the dish whose nearest appearance in the plan (past or planned) is furthest from the target date comes first. A second helper cuts the ranked list into pages for the picker's shuffle button. Feature 9 calls both; nothing calls them yet. Kept as one function so it can be replaced by a cleverer engine later.

## Non-goals

- Any UI, API client function or data fetching. The caller (feature 9) loads dishes and a plan range and passes them in.
- Deciding which date range of the plan the caller loads. The function uses whatever slots it is given.
- The "previous 7 days first" ordering for the leftovers dish choice (feature 12).
- Search over all dishes (feature 9).
- Labels such as "10 napja volt"; the function returns the numbers the label needs.
- Randomness. "Shuffle" means the next page; output is deterministic.

## Behavior

### Inputs

- `dishes`: dish objects with at least `id`, `title`, `meals` (meal ids; empty = every meal) and `side` (`"none" | "is_side" | "needs_side"`). `RecipeSummary` and `Recipe` from `src/api/types.ts` both qualify.
- `plan`: `PlanSlot[]` as returned by `GET /api/plan` (any order, any range; may include or omit the target slot).
- `target`: `{ date: "YYYY-MM-DD", meal: string }`.
- `limit`: max number of results, default `SUGGEST_POOL` = 9.

### Output

`Suggestion<D>[]`, best first, at most `limit` long. Each item:

- `dish`: the caller's own dish object (same reference, not a copy).
- `distance`: whole days between the target date and the dish's nearest appearance, `>= 0`, or `null` if the dish appears nowhere in `plan` (outside the target slot).
- `offset`: the signed day count from the target date to that appearance (negative = in the past, positive = planned ahead, 0 = same date), or `null` with `distance`. When a past and a future appearance are equally near, the past one is reported (`offset = -distance`).

### Appearances

- Every slot in `plan` except the target slot itself (same `date` and `meal`) counts.
- An entry counts as an appearance of its `dish` if `dish` is not `null`: placements and leftovers entries naming a dish both count. Leftovers entries without a dish and not-cooking slots count for nothing.
- Another meal on the target date gives distance 0.
- Entries naming a dish id not in `dishes` are ignored.
- Day counts are calendar days between ISO dates, independent of time zone and DST (compute from `Date.UTC(y, m - 1, d)`, never `new Date("YYYY-MM-DD")` mixed with local time and never the current clock).

### Which dishes are candidates

1. **Not already in the target slot**: a dish named by any entry of the target slot (placement or leftovers entry) is never returned.
2. **Suits the meal**: `meals` is empty or includes `target.meal`. Others are dropped; there is no fallback to unsuitable dishes when none fit (the prototype has one; the real app doesn't, search covers that case).
3. **Side mode**: the target slot "needs a side" when one of its entries names a dish with `side: "needs_side"` and none names a dish with `side: "is_side"` (entries of either kind, placement or leftovers, count; ids not in `dishes` are ignored). Then the candidates are only `is_side` dishes. Otherwise `is_side` dishes are excluded and every other side value is a candidate.

### Ranking

1. `distance` descending, with `null` (never used) above every number.
2. Ties: `title` with `localeCompare(other, "hu")` ascending.
3. Then `id` ascending.

Then cut to `limit`.

### Paging

`suggestionPage(list, page, size = SUGGEST_PAGE_SIZE)` with `SUGGEST_PAGE_SIZE` = 3:

- Pages are consecutive slices of `size`; the last one may be shorter.
- `page` wraps: page `n` is page `n mod pageCount` (so the shuffle button can just increment).
- An empty list gives `[]` for any page.
- Generic over the item type; does not mutate the list.

### Purity

Neither function mutates its arguments, reads the clock or touches anything outside its arguments.

## Design

### `frontend/src/api/types.ts` (already added by the spec, keep as is)

```ts
export interface PlanEntry { leftover: boolean; dish: number | null; servings: number | null; cook: string | null; }
export interface PlanSlot { date: string; meal: string; not_cooking: boolean; entries: PlanEntry[]; }
```

They mirror the feature 3 response. Feature 8 will use them for the client.

### `frontend/src/lib/suggest.ts` (stub exists; replace the bodies)

```ts
export type SuggestDish = Pick<RecipeSummary, "id" | "title" | "meals" | "side">;
export interface SlotRef { date: string; meal: string; }
export interface Suggestion<D extends SuggestDish = SuggestDish> { dish: D; distance: number | null; offset: number | null; }
export const SUGGEST_PAGE_SIZE = 3;
export const SUGGEST_POOL = 9;
export function suggest<D extends SuggestDish>(dishes: D[], plan: PlanSlot[], target: SlotRef, limit = SUGGEST_POOL): Suggestion<D>[];
export function suggestionPage<T>(suggestions: T[], page: number, size = SUGGEST_PAGE_SIZE): T[];
```

Suggested approach: one pass over `plan` building `Map<dishId, offset>` keeping the smallest `|offset|` (past wins ties); a `Map` from id to dish for the side checks; filter; sort with the comparator above; `slice(0, limit)`. A small private `dayNumber(iso)` helper (`Date.UTC(...) / 86_400_000`) for day counts.

Decisions:

- **Pool of 9, pages of 3**, as in the prototype, so the shuffle button cycles through the best nine. The constants live here so feature 9 doesn't hard-code them.
- **Leftovers count both ways** (appearance and side mode) because the plan says a leftovers entry naming a dish counts as that dish having featured on that day, and eating leftover paprikás still wants a side.
- **Dishes in the slot as leftovers are excluded too**: the API allows a fresh placement next to leftovers of the same dish, but suggesting it is noise; search still allows it.
- **Title tie-break** so that a fresh database (all dishes never used) shows dishes alphabetically, not in creation order.
- **Generic dish type** so feature 9 gets back the same objects it passed in (with `servings` etc.).

## Test plan

`frontend/src/lib/suggest.test.ts` (vitest), 24 tests, all on fixed 2020 dates:

- Ranking (11): never used > ten days ago > yesterday, with `distance`/`offset`; planned future days count; nearest of several appearances; past wins an equal past/future tie; another meal on the same date is distance 0; leftovers with a dish count, leftovers without a dish and not-cooking slots don't; day counts across a month end, leap day, year end and both 2020 EU DST changes; tie-break by Hungarian title then id; unknown dish ids in the plan ignored; empty dish list; returns the caller's objects and doesn't mutate inputs.
- Limit (2): default 9; custom limit applied after ranking, and a limit above the count returns everything.
- Filtering (3): dishes in the target slot (placement or leftovers) never returned; meal filter with empty list = every meal; no fallback when nothing suits.
- Sides (4): sides absent from ordinary suggestions; only meal-suited sides, ranked, when the slot has a "needs a side" dish and no side; ordinary again once a side is in; a leftovers entry of a "needs a side" dish triggers side mode.
- Paging (4): pages of 3 with a short last page; wrap-around; custom size; empty list.

Run before the change (with the throwing stub): `cd frontend && npx vitest run` → the 24 tests in `suggest.test.ts` fail with `Error: not implemented`; the other 44 tests pass. `npm run build` passes.

## Acceptance criteria

- [ ] `cd frontend && npx vitest run` passes: 68 tests, including all 24 in `src/lib/suggest.test.ts`, with no test changed.
- [ ] `cd frontend && npm run build` passes (type check included).
- [ ] With a seeded history, a dish last eaten ten days ago ranks above one eaten yesterday, and a never-used dish ranks first (test "ranks a never-used dish first…").
- [ ] Dishes already in the slot are never returned; dishes whose meal list excludes the meal are filtered out, and an empty meal list matches every meal (filtering tests).
- [ ] "Is a side" dishes are absent from ordinary suggestions and are the only suggestions for a slot holding a "needs a side" dish without a side (sides tests).
- [ ] `suggest.ts` imports only types; no `Date.now()`, `new Date()` without arguments, `Math.random` or module-level state.
- [ ] No manual check: the feature has no UI or endpoint; the tests are the check.
