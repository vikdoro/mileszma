// Review screen helpers: the local mirror of the planner's pack overrides and the uses grouped by dish.
// Spec: docs/milestones/03-kifli-order/07-review-screen.md
import type { ShoppingLine, ShoppingPlan } from "../api/types";
import { dayInfo } from "./dates";

export const MAX_PACKS = 99;

export type PackOverrides = Record<number, number>;

export interface DishUse {
  recipeId: number;
  title: string;
  dates: string[]; // distinct ISO dates, ascending
}

const round2 = (x: number): number => Math.round(x * 100) / 100;

// A whole number from the text (capped at MAX_PACKS), or null when the text is not one.
export function parsePacks(text: string): number | null {
  const t = text.trim();
  if (!/^\d+$/.test(t)) return null;
  return Math.min(Number.parseInt(t, 10), MAX_PACKS);
}

// The planner's rule for a hand-picked pack count, applied to the plan the backend sent.
export function applyPacks<T extends ShoppingPlan>(plan: T, overrides: PackOverrides): T {
  let changed = false;
  const lines = plan.lines.map((line) => {
    const packs = overrides[line.product_id];
    if (packs === undefined) return line;
    changed = true;
    const leftover = line.leftover !== null && line.pack ? round2(packs * line.pack.amount - line.required) : line.leftover;
    return { ...line, packs, cost: round2(packs * line.price), leftover };
  });
  if (!changed) return plan;
  return { ...plan, lines, total_cost: round2(lines.reduce((sum, l) => sum + l.cost, 0)) };
}

// The overrides map with one product's count set; only real changes are kept in the map.
export function withPackOverride(
  overrides: PackOverrides,
  plan: ShoppingPlan,
  productId: number,
  packs: number,
): PackOverrides {
  const line = plan.lines.find((l) => l.product_id === productId);
  if (!line) return overrides;
  const next = { ...overrides };
  const clamped = Math.min(Math.max(packs, 0), MAX_PACKS);
  if (clamped === line.packs) delete next[productId];
  else next[productId] = clamped;
  return next;
}

// The dishes that use a product, in first-seen order, each with its distinct ascending dates.
export function groupUses(uses: ShoppingLine["uses"]): DishUse[] {
  const byRecipe = new Map<number, DishUse>();
  for (const u of uses) {
    let dish = byRecipe.get(u.recipe_id);
    if (!dish) {
      dish = { recipeId: u.recipe_id, title: u.recipe_title, dates: [] };
      byRecipe.set(u.recipe_id, dish);
    }
    if (u.date && !dish.dates.includes(u.date)) dish.dates.push(u.date);
  }
  const dishes = [...byRecipe.values()];
  for (const d of dishes) d.dates.sort();
  return dishes;
}

export function usesText(use: DishUse): string {
  if (use.dates.length === 0) return use.title;
  return `${use.title}: ${datesText(use.dates)}`;
}

// The days in the short Hungarian form (`márc. 8., márc. 10.`), in the order given.
// Spec: docs/milestones/03-kifli-order/08-dishes-without-ingredients-on-the-review.md
export function datesText(dates: string[]): string {
  return dates.map((d) => dayInfo(d, d).monthDay).join(", ");
}
