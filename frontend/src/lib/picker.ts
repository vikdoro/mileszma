// Pure helpers for the dish picker and dish panel.
// Spec: docs/milestones/01-meal-planner/09-dish-picker-add-and-remove.md
import type { PlanSlot, PlanSlotIn, RecipeIn, RecipeSummary } from "../api/types";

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
  return teamSize >= 2 ? "Nem főzünk" : "Nem főzök";
}

export function notCookingSlot(on: boolean): PlanSlotIn {
  return { not_cooking: on, entries: [] };
}
