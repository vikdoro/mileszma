// Suggestions for a meal-plan slot. Spec: docs/milestones/01-meal-planner/05-suggestion-function.md
import type { PlanSlot, RecipeSummary } from "../api/types";

export type SuggestDish = Pick<RecipeSummary, "id" | "title" | "meals" | "side">;

export interface SlotRef {
  date: string; // YYYY-MM-DD
  meal: string;
}

export interface Suggestion<D extends SuggestDish = SuggestDish> {
  dish: D;
  distance: number | null;
  offset: number | null;
}

export const SUGGEST_PAGE_SIZE = 3;
export const SUGGEST_POOL = 9;

const DAY_MS = 86_400_000;

// Whole days since the epoch for an ISO date; UTC so time zones and DST don't matter.
function dayNumber(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / DAY_MS;
}

export function suggest<D extends SuggestDish>(
  dishes: D[],
  plan: PlanSlot[],
  target: SlotRef,
  limit: number = SUGGEST_POOL,
): Suggestion<D>[] {
  const byId = new Map<number, D>(dishes.map((d) => [d.id, d]));
  const targetDay = dayNumber(target.date);

  // Nearest appearance of each dish outside the target slot; the past wins an equal tie.
  const nearest = new Map<number, number>();
  const inTarget = new Set<number>();
  let needsSide = false;
  let hasSide = false;
  for (const slot of plan) {
    const isTarget = slot.date === target.date && slot.meal === target.meal;
    const offset = dayNumber(slot.date) - targetDay;
    for (const entry of slot.entries) {
      if (entry.dish === null) continue;
      if (isTarget) {
        inTarget.add(entry.dish);
        const side = byId.get(entry.dish)?.side;
        if (side === "needs_side") needsSide = true;
        if (side === "is_side") hasSide = true;
        continue;
      }
      if (!byId.has(entry.dish)) continue;
      const best = nearest.get(entry.dish);
      if (
        best === undefined ||
        Math.abs(offset) < Math.abs(best) ||
        (Math.abs(offset) === Math.abs(best) && offset < best)
      ) {
        nearest.set(entry.dish, offset);
      }
    }
  }
  const sideMode = needsSide && !hasSide;

  return dishes
    .filter(
      (d) =>
        !inTarget.has(d.id) &&
        (d.meals.length === 0 || d.meals.includes(target.meal)) &&
        (sideMode ? d.side === "is_side" : d.side !== "is_side"),
    )
    .map((dish): Suggestion<D> => {
      const offset = nearest.get(dish.id);
      return offset === undefined
        ? { dish, distance: null, offset: null }
        : { dish, distance: Math.abs(offset), offset };
    })
    .sort((a, b) => {
      if (a.distance !== b.distance) {
        if (a.distance === null) return -1;
        if (b.distance === null) return 1;
        return b.distance - a.distance;
      }
      return a.dish.title.localeCompare(b.dish.title, "hu") || a.dish.id - b.dish.id;
    })
    .slice(0, limit);
}

export function suggestionPage<T>(suggestions: T[], page: number, size: number = SUGGEST_PAGE_SIZE): T[] {
  if (suggestions.length === 0 || size < 1) return [];
  const pageCount = Math.ceil(suggestions.length / size);
  const index = ((page % pageCount) + pageCount) % pageCount;
  return suggestions.slice(index * size, (index + 1) * size);
}

// Why a suggestion is offered, from its offset in days (null: never used).
// Spec: docs/milestones/01-meal-planner/09-dish-picker-add-and-remove.md
export function suggestionReason(offset: number | null): string {
  if (offset === null) return "még nem volt";
  if (offset === 0) return "aznap is van";
  return offset < 0 ? `${-offset} napja volt` : `${offset} nap múlva lesz`;
}
