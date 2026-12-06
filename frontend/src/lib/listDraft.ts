// Draft list shared by the meals sheet (feature 14) and the team sheet (feature 15).
// Spec: docs/milestones/01-meal-planner/15-team-setting-ui.md
import { ApiError } from "../api/client";
import type { SettingItem, SettingItemIn } from "../api/types";
import { dayInfo } from "./dates";

export interface DraftItem {
  key: string; // stable React key: the id for a saved item, a generated "new-<n>" for a new one
  id: string | null; // null for an item added in this draft
  name: string; // as typed (not trimmed)
}

export interface BlockedItem {
  id: string;
  name: string;
  dates: string[]; // ISO dates, ascending
}

export type InUseCode = "meal_in_use" | "cook_in_use";

const MAX_DATES = 3;

let newCounter = 0;

export function draftFrom(items: SettingItem[]): DraftItem[] {
  return items.map((m) => ({ key: m.id, id: m.id, name: m.name }));
}

export function addItem(draft: DraftItem[]): DraftItem[] {
  newCounter += 1;
  return [...draft, { key: `new-${newCounter}`, id: null, name: "" }];
}

export function removeItem(draft: DraftItem[], index: number): DraftItem[] {
  return draft.filter((_, i) => i !== index);
}

export function moveItem(draft: DraftItem[], index: number, delta: -1 | 1): DraftItem[] {
  const to = index + delta;
  if (index < 0 || index >= draft.length || to < 0 || to >= draft.length) return [...draft];
  const next = [...draft];
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}

export function toBody(draft: DraftItem[]): SettingItemIn[] {
  return draft.map((m) => ({ id: m.id, name: m.name.trim() }));
}

export function hasEmptyName(draft: DraftItem[]): boolean {
  return draft.some((m) => m.name.trim() === "");
}

export function blockedItems(err: unknown, code: InUseCode): BlockedItem[] | null {
  if (!(err instanceof ApiError) || err.status !== 409) return null;
  const detail = err.detail as { code?: unknown; items?: unknown } | null;
  if (!detail || typeof detail !== "object" || detail.code !== code || !Array.isArray(detail.items)) return null;
  return detail.items as BlockedItem[];
}

export function restoreBlocked(draft: DraftItem[], original: SettingItem[], blocked: BlockedItem[]): DraftItem[] {
  let next = [...draft];
  for (const item of original) {
    const b = blocked.find((x) => x.id === item.id);
    if (!b || next.some((m) => m.id === b.id)) continue;
    const at = Math.min(original.indexOf(item), next.length);
    next = [...next.slice(0, at), { key: b.id, id: b.id, name: b.name }, ...next.slice(at)];
  }
  return next;
}

export function blockedText(prefix: string, dates: string[]): string {
  const day = (d: string) => dayInfo(d, d).monthDay;
  const shown = dates.slice(0, MAX_DATES).map(day).join(", ");
  const rest = dates.length - MAX_DATES;
  return `${prefix}: ${shown}${rest > 0 ? ` és még ${rest} napon.` : ""}`;
}

export function removedAny(before: SettingItem[], after: SettingItem[]): boolean {
  return before.some((m) => !after.some((s) => s.id === m.id));
}
