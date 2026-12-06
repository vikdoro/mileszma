// Spec: docs/milestones/01-meal-planner/16-progress-summary.md
import type { PlanSlot, SettingItem } from "../api/types";

export interface PlanProgress {
  planned: number; // slots in the range that are not cooking or have at least one entry
  total: number; // days × meals
  dishes: number; // distinct dish ids among placements (leftovers excluded)
}

export function isPlanned(slot: PlanSlot | undefined): boolean {
  return !!slot && (slot.not_cooking || slot.entries.length > 0);
}

// slots: PlanPage's cache keyed `${date}|${meal}`. Looks up days × meals, so slots outside them are ignored.
export function planProgress(slots: Map<string, PlanSlot>, days: string[], meals: SettingItem[]): PlanProgress {
  let planned = 0;
  const dishIds = new Set<number>();
  for (const date of days) {
    for (const meal of meals) {
      const slot = slots.get(`${date}|${meal.id}`);
      if (!slot || !isPlanned(slot)) continue;
      planned += 1;
      if (slot.not_cooking) continue;
      for (const entry of slot.entries) if (!entry.leftover && entry.dish !== null) dishIds.add(entry.dish);
    }
  }
  return { planned, total: days.length * meals.length, dishes: dishIds.size };
}

export function progressLabel(p: PlanProgress): string {
  return `${p.planned} / ${p.total} étkezés megtervezve · ${p.dishes} különböző étel`;
}
