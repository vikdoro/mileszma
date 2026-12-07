// Spec: docs/milestones/03-kifli-order/06-shopping-page-for-a-range.md
import { describe, expect, it } from "vitest";
import { SHOPPING_PATH, defaultShoppingRange, navShoppingPath, shoppingPath, shoppingRangeFromPlan, withFirstDay } from "./shoppingLink";

const TODAY = "2030-03-06";
const r = (start: string, end: string) => ({ start, end });

describe("shoppingPath", () => {
  it("is /bevasarlas with the range in tol and ig", () => {
    expect(SHOPPING_PATH).toBe("/bevasarlas");
    expect(shoppingPath(r("2030-03-06", "2030-03-12"))).toBe("/bevasarlas?tol=2030-03-06&ig=2030-03-12");
    expect(shoppingPath(r("2030-12-31", "2030-12-31"))).toBe("/bevasarlas?tol=2030-12-31&ig=2030-12-31");
  });
});

describe("shoppingRangeFromPlan", () => {
  it("starts today when today is inside the plan range", () => {
    expect(shoppingRangeFromPlan(r("2030-03-04", "2030-03-10"), TODAY)).toEqual(r(TODAY, "2030-03-10"));
  });

  it("keeps the range when today is its first day", () => {
    expect(shoppingRangeFromPlan(r(TODAY, "2030-03-10"), TODAY)).toEqual(r(TODAY, "2030-03-10"));
  });

  it("is just today when today is the plan's last day", () => {
    expect(shoppingRangeFromPlan(r("2030-03-01", TODAY), TODAY)).toEqual(r(TODAY, TODAY));
  });

  it("keeps a plan range that is wholly in the future", () => {
    expect(shoppingRangeFromPlan(r("2030-03-10", "2030-03-16"), TODAY)).toEqual(r("2030-03-10", "2030-03-16"));
  });

  it("keeps a plan range that is wholly in the past", () => {
    expect(shoppingRangeFromPlan(r("2030-02-20", "2030-02-24"), TODAY)).toEqual(r("2030-02-20", "2030-02-24"));
  });
});

describe("defaultShoppingRange", () => {
  it("is today through today + 4", () => {
    expect(defaultShoppingRange(TODAY)).toEqual(r(TODAY, "2030-03-10"));
    expect(defaultShoppingRange("2030-12-30")).toEqual(r("2030-12-30", "2031-01-03"));
  });
});

describe("withFirstDay", () => {
  it("keeps the end when the new start is not after it", () => {
    expect(withFirstDay(r("2030-03-06", "2030-03-10"), "2030-03-08")).toEqual(r("2030-03-08", "2030-03-10"));
    expect(withFirstDay(r("2030-03-06", "2030-03-10"), "2030-03-10")).toEqual(r("2030-03-10", "2030-03-10"));
  });

  it("allows a past start and keeps the end", () => {
    expect(withFirstDay(r("2030-03-06", "2030-03-10"), "2030-03-01")).toEqual(r("2030-03-01", "2030-03-10"));
  });

  it("moves the end up to the start when the start passes it", () => {
    expect(withFirstDay(r("2030-03-06", "2030-03-10"), "2030-03-14")).toEqual(r("2030-03-14", "2030-03-14"));
  });

  it("clips the end so the range is at most 31 days", () => {
    expect(withFirstDay(r("2030-03-06", "2030-03-10"), "2030-02-01")).toEqual(r("2030-02-01", "2030-03-03"));
    // exactly 31 days is kept
    expect(withFirstDay(r("2030-03-06", "2030-03-10"), "2030-02-08")).toEqual(r("2030-02-08", "2030-03-10"));
  });
});

describe("navShoppingPath", () => {
  it("on the plan with a range, links to today through the end of that range", () => {
    expect(navShoppingPath("/", "?tol=2030-03-04&ig=2030-03-10", TODAY)).toBe("/bevasarlas?tol=2030-03-06&ig=2030-03-10");
    expect(navShoppingPath("/", "tol=2030-03-10&ig=2030-03-16", TODAY)).toBe("/bevasarlas?tol=2030-03-10&ig=2030-03-16");
  });

  it("on the plan without a valid range, uses the default plan range", () => {
    expect(navShoppingPath("/", "", TODAY)).toBe("/bevasarlas?tol=2030-03-06&ig=2030-03-10");
    expect(navShoppingPath("/", "?tol=2030-03-10&ig=2030-03-01", TODAY)).toBe("/bevasarlas?tol=2030-03-06&ig=2030-03-10");
  });

  it("on the shopping page, keeps its own range", () => {
    expect(navShoppingPath("/bevasarlas", "?tol=2030-03-01&ig=2030-03-03", TODAY)).toBe("/bevasarlas?tol=2030-03-01&ig=2030-03-03");
    expect(navShoppingPath("/bevasarlas", "", TODAY)).toBe("/bevasarlas");
    expect(navShoppingPath("/bevasarlas", "?tol=bad&ig=2030-03-03", TODAY)).toBe("/bevasarlas");
  });

  it("elsewhere, is the bare shopping path", () => {
    expect(navShoppingPath("/etelek", "", TODAY)).toBe("/bevasarlas");
    expect(navShoppingPath("/etelek/5", "?tol=2030-03-04&ig=2030-03-10", TODAY)).toBe("/bevasarlas");
  });
});
