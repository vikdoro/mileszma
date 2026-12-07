// Spec: docs/milestones/02-dishes-and-ingredients/09-opening-the-editor-from-a-placement.md,
// docs/milestones/03-kifli-order/08-dishes-without-ingredients-on-the-review.md (shopping paths)
import { describe, expect, it } from "vitest";
import { backTarget, planPath, rangeFromSearch } from "./planLink";

const q = (s: string) => new URLSearchParams(s);
const PLAN = { to: "/?tol=2030-03-10&ig=2030-03-16", label: "Vissza a tervhez" };
const LIST = { to: "/etelek", label: "Vissza az ételekhez" };
const SHOP = { to: "/bevasarlas?tol=2030-03-10&ig=2030-03-16", label: "Vissza a bevásárláshoz" };

describe("planPath", () => {
  it("puts the range in tol and ig", () => {
    expect(planPath({ start: "2030-03-10", end: "2030-03-16" })).toBe("/?tol=2030-03-10&ig=2030-03-16");
    expect(planPath({ start: "2030-12-31", end: "2030-12-31" })).toBe("/?tol=2030-12-31&ig=2030-12-31");
  });
});

describe("rangeFromSearch", () => {
  it("reads a valid range, one day and 31 days included", () => {
    expect(rangeFromSearch(q("tol=2030-03-10&ig=2030-03-16"))).toEqual({ start: "2030-03-10", end: "2030-03-16" });
    expect(rangeFromSearch(q("?ig=2030-03-10&tol=2030-03-10"))).toEqual({ start: "2030-03-10", end: "2030-03-10" });
    expect(rangeFromSearch(q("tol=2030-12-20&ig=2031-01-19"))).toEqual({ start: "2030-12-20", end: "2031-01-19" });
    expect(rangeFromSearch(q("tol=2020-01-01&ig=2020-01-05&x=1"))).toEqual({ start: "2020-01-01", end: "2020-01-05" });
  });

  it("is null when a date is missing or empty", () => {
    expect(rangeFromSearch(q(""))).toBeNull();
    expect(rangeFromSearch(q("tol=2030-03-10"))).toBeNull();
    expect(rangeFromSearch(q("ig=2030-03-10"))).toBeNull();
    expect(rangeFromSearch(q("tol=&ig=2030-03-10"))).toBeNull();
  });

  it("is null for anything that is not a real YYYY-MM-DD date", () => {
    expect(rangeFromSearch(q("tol=2030-3-10&ig=2030-03-16"))).toBeNull();
    expect(rangeFromSearch(q("tol=2030-03-10&ig=holnap"))).toBeNull();
    expect(rangeFromSearch(q("tol=2030-02-30&ig=2030-03-02"))).toBeNull();
    expect(rangeFromSearch(q("tol=2030-03-10&ig=2030-13-01"))).toBeNull();
    expect(rangeFromSearch(q("tol=2030-03-10T00:00&ig=2030-03-16"))).toBeNull();
  });

  it("is null when the end is before the start or the range is longer than 31 days", () => {
    expect(rangeFromSearch(q("tol=2030-03-10&ig=2030-03-09"))).toBeNull();
    expect(rangeFromSearch(q("tol=2030-12-20&ig=2031-01-20"))).toBeNull();
  });
});

describe("backTarget", () => {
  it("goes back to the plan path carried in state.from", () => {
    expect(backTarget({ from: "/?tol=2030-03-10&ig=2030-03-16" })).toEqual(PLAN);
    expect(backTarget({ from: "/" })).toEqual({ to: "/", label: "Vissza a tervhez" });
  });

  // Added by M3 feature 8.
  it("goes back to the shopping path carried in state.from", () => {
    expect(backTarget({ from: "/bevasarlas?tol=2030-03-10&ig=2030-03-16" })).toEqual(SHOP);
    expect(backTarget({ from: "/bevasarlas" })).toEqual({ to: "/bevasarlas", label: "Vissza a bevásárláshoz" });
  });

  // Changed by M3 feature 8: a shopping path is no longer a fallback case; other look-alikes still are.
  it("falls back to the dish list without a usable plan or shopping path", () => {
    for (const state of [
      undefined,
      null,
      "/?tol=2030-03-10&ig=2030-03-16",
      {},
      { from: 5 },
      { from: "" },
      { from: "//evil.example/?tol=1" },
      { from: "/\\evil.example" },
      { from: "https://evil.example/" },
      { from: "javascript:alert(1)" },
      { from: "/etelek" },
      { from: "/bevasarlas/1" },
      { from: "/bevasarlasok?tol=2030-03-10" },
      { from: "//bevasarlas?tol=2030-03-10" },
      { from: "bevasarlas?tol=2030-03-10" },
    ]) {
      expect(backTarget(state)).toEqual(LIST);
    }
  });
});
