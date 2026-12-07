// Pure helpers for the dish picker and dish panel.
// Spec: docs/milestones/01-meal-planner/09-dish-picker-add-and-remove.md
import { diffDays } from "./dates";
import type { Ingredient, PlanEntry, PlanSlot, PlanSlotIn, RecipeIn, RecipeSummary, SettingItem } from "../api/types";

export type PickerDish = Pick<RecipeSummary, "id" | "title" | "meals">;

export interface DishMatches<D extends PickerDish> {
  fit: D[]; // dishes that suit the meal (empty meals list = every meal)
  rest: D[]; // all other dishes
}

export function normalizeTitle(s: string): string {
  return s.trim().normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("hu");
}

const byTitle = (a: PickerDish, b: PickerDish) => a.title.localeCompare(b.title, "hu") || a.id - b.id;

export function matchDishes<D extends PickerDish>(dishes: D[], query: string, meal: string): DishMatches<D> {
  const q = normalizeTitle(query);
  const hits = dishes.filter((d) => normalizeTitle(d.title).includes(q));
  const fits = (d: D) => d.meals.length === 0 || d.meals.includes(meal);
  return {
    fit: hits.filter(fits).sort(byTitle),
    rest: hits.filter((d) => !fits(d)).sort(byTitle),
  };
}

export function withPlacement(slot: PlanSlot | undefined, dish: number): PlanSlotIn {
  const entries = (slot?.entries ?? []).map((e) => ({ ...e }));
  if (!entries.some((e) => !e.leftover && e.dish === dish)) {
    entries.push({ leftover: false, dish, servings: null, cook: null });
  }
  return { not_cooking: false, entries };
}

export function withoutPlacement(slot: PlanSlot | undefined, dish: number): PlanSlotIn {
  const entries = (slot?.entries ?? []).filter((e) => e.leftover || e.dish !== dish).map((e) => ({ ...e }));
  return { not_cooking: false, entries };
}

// Feature 10: docs/milestones/01-meal-planner/10-new-dish-from-the-picker.md
export const DEFAULT_SERVINGS = 4;

export function newDishTitle(dishes: PickerDish[], query: string): string | null {
  const t = query.trim();
  if (t === "") return null;
  const n = normalizeTitle(t);
  return dishes.some((d) => normalizeTitle(d.title) === n) ? null : t;
}

export function newDishBody(title: string): RecipeIn {
  return { title, servings: DEFAULT_SERVINGS, steps: [], notes: "", ingredients: [], meals: [], side: "none" };
}

// Feature 11: docs/milestones/01-meal-planner/11-not-cooking.md
export function notCookingLabel(teamSize: number): string {
  return "Nem kell főzni";
}

export function notCookingSlot(on: boolean): PlanSlotIn {
  return { not_cooking: on, entries: [] };
}

// Feature 12: docs/milestones/01-meal-planner/12-leftovers.md
export const LEFTOVER_DAYS = 7;

export interface RecentDish {
  dish: number;
  days: number; // whole days before the target date; 0 = an earlier meal on the same day
}

export function leftoversLabel(teamSize: number): string {
  return "Maradék";
}

export function withLeftover(slot: PlanSlot | undefined, dish: number | null): PlanSlotIn {
  const entries = (slot?.entries ?? []).map((e) => ({ ...e }));
  if (!entries.some((e) => e.leftover && e.dish === dish)) {
    entries.push({ leftover: true, dish, servings: null, cook: null });
  }
  return { not_cooking: false, entries };
}

export function withoutLeftover(slot: PlanSlot | undefined, dish: number | null): PlanSlotIn {
  const entries = (slot?.entries ?? []).filter((e) => !e.leftover || e.dish !== dish).map((e) => ({ ...e }));
  return { not_cooking: false, entries };
}

export function recentDishes(plan: PlanSlot[], target: { date: string; meal: string }, mealOrder: string[], days: number = LEFTOVER_DAYS): RecentDish[] {
  const targetRank = mealOrder.indexOf(target.meal);
  const found: { dish: number; days: number; rank: number; index: number }[] = [];
  plan.forEach((slot, index) => {
    if (slot.not_cooking) return;
    const ago = diffDays(slot.date, target.date);
    const rank = mealOrder.indexOf(slot.meal);
    if (ago === 0) {
      if (rank < 0 || targetRank < 0 || rank >= targetRank) return;
    } else if (ago < 1 || ago > days) return;
    slot.entries.forEach((e, i) => {
      if (!e.leftover && e.dish !== null) found.push({ dish: e.dish, days: ago, rank, index: index * 1000 + i });
    });
  });
  found.sort((a, b) => a.days - b.days || b.rank - a.rank || a.index - b.index);
  const seen = new Set<number>();
  const out: RecentDish[] = [];
  for (const f of found) {
    if (seen.has(f.dish)) continue;
    seen.add(f.dish);
    out.push({ dish: f.dish, days: f.days });
  }
  return out;
}

export function leftoverReason(days: number): string {
  return days === 0 ? "aznap" : days === 1 ? "előző nap" : `${days} napja`;
}

// Feature 13: docs/milestones/01-meal-planner/13-servings-and-cook-per-placement.md
export const SERVINGS_MAX = 99;

export function stepServings(current: number, delta: number): number {
  return Math.min(SERVINGS_MAX, Math.max(1, current + delta));
}

export function withServings(slot: PlanSlot | undefined, dish: number, servings: number | null, dishDefault: number): PlanSlotIn {
  const entries = (slot?.entries ?? []).map((e) =>
    !e.leftover && e.dish === dish ? { ...e, servings: servings === dishDefault ? null : servings } : { ...e },
  );
  return { not_cooking: false, entries };
}

export function withCook(slot: PlanSlot | undefined, dish: number, cook: string, mainUser: string): PlanSlotIn {
  const entries = (slot?.entries ?? []).map((e) =>
    !e.leftover && e.dish === dish ? { ...e, cook: cook === mainUser ? null : cook } : { ...e },
  );
  return { not_cooking: false, entries };
}

export function placementNote(entry: PlanEntry, dishServings: number | undefined, team: SettingItem[]): string {
  const parts: string[] = [];
  if (entry.servings !== null && entry.servings !== dishServings) parts.push(`${entry.servings} adag`);
  if (entry.cook !== null && entry.cook !== team[0]?.id) {
    const name = team.find((m) => m.id === entry.cook)?.name;
    if (name) parts.push(name);
  }
  return parts.join(" · ");
}

// Feature 15: after a team save that removed people, clear the cook of cached entries whose cook left the team.
export function withoutUnknownCooks(slots: Map<string, PlanSlot>, team: SettingItem[]): Map<string, PlanSlot> {
  const ids = new Set(team.map((t) => t.id));
  const next = new Map<string, PlanSlot>();
  for (const [key, slot] of slots) {
    const stale = slot.entries.some((e) => e.cook !== null && !ids.has(e.cook));
    next.set(key, stale ? { ...slot, entries: slot.entries.map((e) => (e.cook !== null && !ids.has(e.cook) ? { ...e, cook: null } : e)) } : slot);
  }
  return next;
}

// Feature 10 (M2): docs/milestones/02-dishes-and-ingredients/10-ingredient-override-for-one-occasion.md
// Feature 11 (M2): `null` clears the override (docs/milestones/02-dishes-and-ingredients/11-override-indicator-and-reset.md).
export function withIngredients(slot: PlanSlot | undefined, dish: number, ingredients: Ingredient[] | null): PlanSlotIn {
  const entries = (slot?.entries ?? []).map((e) => (!e.leftover && e.dish === dish ? { ...e, ingredients } : { ...e }));
  return { not_cooking: false, entries };
}

// M3 feature 10: docs/milestones/03-kifli-order/10-ordered-marker-in-the-plan.md
export function withoutOrdered(slot: PlanSlot | undefined, dish: number): PlanSlotIn {
  const entries = (slot?.entries ?? []).map((e) => (!e.leftover && e.dish === dish ? { ...e, ordered: false } : { ...e }));
  return { not_cooking: false, entries };
}
