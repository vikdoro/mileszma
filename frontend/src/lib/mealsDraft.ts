// Draft list for the meals sheet. Spec: docs/milestones/01-meal-planner/14-meals-setting-ui.md
import { ApiError } from "../api/client";
import type { SettingItem, SettingItemIn } from "../api/types";
import { dayInfo } from "./dates";

export interface DraftMeal {
  key: string; // stable React key: the id for a saved meal, a generated "new-<n>" for a new one
  id: string | null; // null for a meal added in this draft
  name: string; // as typed (not trimmed)
}

export interface BlockedMeal {
  id: string;
  name: string;
  dates: string[]; // ISO dates, ascending
}

export const NAME_REQUIRED = "Minden étkezésnek kell név.";

const MAX_DATES = 3;

let newCounter = 0;

export function draftFrom(meals: SettingItem[]): DraftMeal[] {
  return meals.map((m) => ({ key: m.id, id: m.id, name: m.name }));
}

export function addMeal(draft: DraftMeal[]): DraftMeal[] {
  newCounter += 1;
  return [...draft, { key: `new-${newCounter}`, id: null, name: "" }];
}

export function removeMeal(draft: DraftMeal[], index: number): DraftMeal[] {
  return draft.filter((_, i) => i !== index);
}

export function moveMeal(draft: DraftMeal[], index: number, delta: -1 | 1): DraftMeal[] {
  const to = index + delta;
  if (index < 0 || index >= draft.length || to < 0 || to >= draft.length) return [...draft];
  const next = [...draft];
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}

export function toBody(draft: DraftMeal[]): SettingItemIn[] {
  return draft.map((m) => ({ id: m.id, name: m.name.trim() }));
}

export function draftError(draft: DraftMeal[]): string | null {
  return draft.some((m) => m.name.trim() === "") ? NAME_REQUIRED : null;
}

export function blockedMeals(err: unknown): BlockedMeal[] | null {
  if (!(err instanceof ApiError) || err.status !== 409) return null;
  const detail = err.detail as { code?: unknown; items?: unknown } | null;
  if (!detail || typeof detail !== "object" || detail.code !== "meal_in_use" || !Array.isArray(detail.items)) return null;
  return detail.items as BlockedMeal[];
}

export function restoreBlocked(draft: DraftMeal[], original: SettingItem[], blocked: BlockedMeal[]): DraftMeal[] {
  let next = [...draft];
  for (const meal of original) {
    const b = blocked.find((x) => x.id === meal.id);
    if (!b || next.some((m) => m.id === b.id)) continue;
    const at = Math.min(original.indexOf(meal), next.length);
    next = [...next.slice(0, at), { key: b.id, id: b.id, name: b.name }, ...next.slice(at)];
  }
  return next;
}

export function blockedText(dates: string[]): string {
  const day = (d: string) => dayInfo(d, d).monthDay;
  const shown = dates.slice(0, MAX_DATES).map(day).join(", ");
  const rest = dates.length - MAX_DATES;
  return `Nem törölhető, mert be van tervezve: ${shown}${rest > 0 ? ` és még ${rest} napon.` : ""}`;
}
