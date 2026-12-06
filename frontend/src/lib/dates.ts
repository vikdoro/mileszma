// Date helpers for the plan view. Spec: docs/milestones/01-meal-planner/08-plan-view-and-date-range.md
// Pure functions on ISO dates (YYYY-MM-DD). Arithmetic is done in UTC, so the machine's time zone
// and daylight saving never shift a date.

export const MAX_DAYS = 31;
export const PRESETS = [3, 5, 7, 14] as const;

export interface DateRange {
  start: string; // YYYY-MM-DD, inclusive
  end: string; // YYYY-MM-DD, inclusive
}

export interface DayInfo {
  date: string;
  weekday: string;
  monthDay: string;
  rel: "Ma" | "Holnap" | "Tegnap" | null;
  title: string;
  isToday: boolean;
  isWeekend: boolean;
}

const DAY_MS = 86_400_000;

const weekdayFormat = new Intl.DateTimeFormat("hu-HU", { weekday: "long", timeZone: "UTC" });
const monthDayFormat = new Intl.DateTimeFormat("hu-HU", { month: "short", day: "numeric", timeZone: "UTC" });

function toUtc(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

function fromUtc(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function todayIso(now: Date = new Date()): string {
  const y = String(now.getFullYear()).padStart(4, "0");
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function addDays(iso: string, n: number): string {
  return fromUtc(toUtc(iso) + n * DAY_MS);
}

export function diffDays(from: string, to: string): number {
  return Math.round((toUtc(to) - toUtc(from)) / DAY_MS);
}

export function rangeLength(range: DateRange): number {
  return diffDays(range.start, range.end) + 1;
}

export function rangeDays(range: DateRange): string[] {
  return Array.from({ length: rangeLength(range) }, (_, i) => addDays(range.start, i));
}

export function defaultRange(today: string): DateRange {
  return { start: today, end: addDays(today, 4) };
}

export function withPreset(range: DateRange, days: number): DateRange {
  return { start: range.start, end: addDays(range.start, days - 1) };
}

export function withStart(range: DateRange, start: string): DateRange {
  return { start, end: addDays(start, rangeLength(range) - 1) };
}

export function withEnd(range: DateRange, end: string): DateRange {
  const days = diffDays(range.start, end) + 1;
  if (days < 1) return { start: range.start, end: range.start };
  return { start: range.start, end: addDays(range.start, Math.min(days, MAX_DAYS) - 1) };
}

export function fromToday(range: DateRange, today: string): DateRange {
  return withStart(range, today);
}

export function dayInfo(iso: string, today: string): DayInfo {
  const date = new Date(toUtc(iso));
  const weekday = weekdayFormat.format(date);
  const offset = diffDays(today, iso);
  const rel = offset === 0 ? "Ma" : offset === 1 ? "Holnap" : offset === -1 ? "Tegnap" : null;
  const dow = date.getUTCDay();
  return {
    date: iso,
    weekday,
    monthDay: monthDayFormat.format(date),
    rel,
    title: rel ? `${rel} · ${weekday}` : weekday,
    isToday: offset === 0,
    isWeekend: dow === 0 || dow === 6,
  };
}
