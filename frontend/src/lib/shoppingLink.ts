// The shopping page's range in the URL and the links that open it.
// Spec: docs/milestones/03-kifli-order/06-shopping-page-for-a-range.md
import { MAX_DAYS, addDays, defaultRange, diffDays } from "./dates";
import type { DateRange } from "./dates";
import { rangeFromSearch } from "./planLink";

export const SHOPPING_PATH = "/bevasarlas";

// `/bevasarlas?tol=<start>&ig=<end>`
export function shoppingPath(range: DateRange): string {
  return `${SHOPPING_PATH}?tol=${range.start}&ig=${range.end}`;
}

// Today through the end of the plan range when today is inside it, else the plan range itself.
export function shoppingRangeFromPlan(plan: DateRange, today: string): DateRange {
  return plan.start <= today && today <= plan.end ? { start: today, end: plan.end } : plan;
}

export function defaultShoppingRange(today: string): DateRange {
  return shoppingRangeFromPlan(defaultRange(today), today);
}

// A new first day keeps the end, unless that would be before it or make the range longer than MAX_DAYS.
export function withFirstDay(range: DateRange, start: string): DateRange {
  if (range.end < start) return { start, end: start };
  if (diffDays(start, range.end) + 1 > MAX_DAYS) return { start, end: addDays(start, MAX_DAYS - 1) };
  return { start, end: range.end };
}

// Where the nav's `Bevásárlás` link goes from the current location.
export function navShoppingPath(pathname: string, search: string, today: string): string {
  const range = rangeFromSearch(new URLSearchParams(search));
  if (pathname === "/") return shoppingPath(shoppingRangeFromPlan(range ?? defaultRange(today), today));
  if (pathname === SHOPPING_PATH && range) return shoppingPath(range);
  return SHOPPING_PATH;
}
