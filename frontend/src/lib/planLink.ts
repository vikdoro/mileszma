// The plan's date range in the URL, and where the dish editor goes back to.
// Spec: docs/milestones/02-dishes-and-ingredients/09-opening-the-editor-from-a-placement.md
import { MAX_DAYS, addDays, rangeLength } from "./dates";
import type { DateRange } from "./dates";

export interface BackTarget {
  to: string;
  label: string;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const isRealDate = (s: string | null): s is string => s !== null && ISO_DATE.test(s) && addDays(s, 0) === s;

// `/?tol=<start>&ig=<end>`
export function planPath(range: DateRange): string {
  return `/?tol=${range.start}&ig=${range.end}`;
}

// The range in `?tol=&ig=`, or null when either is missing or the pair is not a valid range.
export function rangeFromSearch(params: URLSearchParams): DateRange | null {
  const start = params.get("tol");
  const end = params.get("ig");
  if (!isRealDate(start) || !isRealDate(end) || end < start) return null;
  const range = { start, end };
  return rangeLength(range) <= MAX_DAYS ? range : null;
}

// Where the editor's back link, save and delete go: the plan path in `state.from` when it is one, else the dish list.
export function backTarget(state: unknown): BackTarget {
  const from = typeof state === "object" && state !== null ? (state as { from?: unknown }).from : undefined;
  if (typeof from === "string" && (from === "/" || from.startsWith("/?"))) return { to: from, label: "Vissza a tervhez" };
  return { to: "/etelek", label: "Vissza az ételekhez" };
}
