import { describe, expect, it } from "vitest";
import type { PlanEntry, PlanSlot, Side } from "../api/types";
import { SUGGEST_PAGE_SIZE, SUGGEST_POOL, suggest, suggestionPage, suggestionReason, type SuggestDish } from "./suggest";

// Fixed far-past dates keep these tests independent of the clock.
const TARGET = { date: "2020-03-15", meal: "ebed" };

function dish(id: number, title: string, opts: { meals?: string[]; side?: Side } = {}): SuggestDish {
  return { id, title, meals: opts.meals ?? [], side: opts.side ?? "none" };
}
const place = (d: number): PlanEntry => ({ leftover: false, dish: d, servings: null, cook: null });
const left = (d: number | null): PlanEntry => ({ leftover: true, dish: d, servings: null, cook: null });
const slot = (date: string, meal: string, ...entries: PlanEntry[]): PlanSlot => ({ date, meal, not_cooking: false, entries });
const ids = (s: { dish: { id: number } }[]) => s.map((x) => x.dish.id);

describe("suggest: ranking by nearest appearance", () => {
  it("ranks a never-used dish first, then one eaten ten days ago, then one eaten yesterday", () => {
    const dishes = [dish(1, "Gulyás"), dish(2, "Lecsó"), dish(3, "Rakott krumpli")];
    const plan = [slot("2020-03-14", "ebed", place(1)), slot("2020-03-05", "vacsora", place(2))];
    const out = suggest(dishes, plan, TARGET);
    expect(ids(out)).toEqual([3, 2, 1]);
    expect(out.map((s) => [s.distance, s.offset])).toEqual([
      [null, null],
      [10, -10],
      [1, -1],
    ]);
  });

  it("counts planned future days as well as past ones", () => {
    const dishes = [dish(1, "Gulyás"), dish(2, "Lecsó")];
    const plan = [slot("2020-03-17", "ebed", place(1)), slot("2020-03-10", "ebed", place(2))];
    const out = suggest(dishes, plan, TARGET);
    expect(ids(out)).toEqual([2, 1]);
    expect(out[1]).toMatchObject({ distance: 2, offset: 2 });
  });

  it("uses the nearest of several appearances", () => {
    const dishes = [dish(1, "Gulyás"), dish(2, "Lecsó")];
    const plan = [
      slot("2020-02-24", "ebed", place(1)),
      slot("2020-03-17", "vacsora", place(1)),
      slot("2020-03-10", "ebed", place(2)),
    ];
    const out = suggest(dishes, plan, TARGET);
    expect(ids(out)).toEqual([2, 1]);
    expect(out[1]).toMatchObject({ distance: 2, offset: 2 });
  });

  it("reports the past appearance when a past and a future one are equally near", () => {
    const plan = [slot("2020-03-18", "ebed", place(1)), slot("2020-03-12", "ebed", place(1))];
    expect(suggest([dish(1, "Gulyás")], plan, TARGET)[0]).toMatchObject({ distance: 3, offset: -3 });
  });

  it("counts another meal on the same date as distance 0", () => {
    const dishes = [dish(1, "Gulyás"), dish(2, "Lecsó")];
    const plan = [slot("2020-03-15", "vacsora", place(1)), slot("2020-03-14", "ebed", place(2))];
    const out = suggest(dishes, plan, TARGET);
    expect(ids(out)).toEqual([2, 1]);
    expect(out[1]).toMatchObject({ distance: 0, offset: 0 });
  });

  it("counts a leftovers entry naming a dish, and ignores leftovers without a dish and not-cooking slots", () => {
    const dishes = [dish(1, "Gulyás"), dish(2, "Lecsó")];
    const plan: PlanSlot[] = [
      slot("2020-03-14", "vacsora", left(1)),
      slot("2020-03-13", "ebed", left(null)),
      { date: "2020-03-14", meal: "ebed", not_cooking: true, entries: [] },
    ];
    const out = suggest(dishes, plan, TARGET);
    expect(ids(out)).toEqual([2, 1]);
    expect(out[0]).toMatchObject({ distance: null, offset: null });
    expect(out[1]).toMatchObject({ distance: 1, offset: -1 });
  });

  it("counts days correctly across months, a leap day, a year end and a DST change", () => {
    const cases: [string, string, number][] = [
      ["2020-03-01", "2020-02-28", 2],
      ["2020-01-01", "2019-12-31", 1],
      ["2020-03-30", "2020-03-28", 2],
      ["2020-10-26", "2020-10-24", 2],
    ];
    for (const [target, eaten, distance] of cases) {
      const out = suggest([dish(1, "Gulyás")], [slot(eaten, "ebed", place(1))], { date: target, meal: "vacsora" });
      expect(out[0]).toMatchObject({ distance, offset: -distance });
    }
  });

  it("breaks ties by title in Hungarian order, then by id", () => {
    const dishes = [dish(4, "Zöldborsó"), dish(2, "Csusza"), dish(3, "Árpagyöngy"), dish(1, "Csusza")];
    expect(ids(suggest(dishes, [], TARGET))).toEqual([3, 1, 2, 4]);
  });

  it("ignores plan entries naming dishes that are not in the list", () => {
    const plan = [slot("2020-03-14", "ebed", place(99), place(1))];
    expect(ids(suggest([dish(1, "Gulyás"), dish(2, "Lecsó")], plan, TARGET))).toEqual([2, 1]);
  });

  it("returns an empty list when there are no dishes", () => {
    expect(suggest([], [slot("2020-03-14", "ebed", place(1))], TARGET)).toEqual([]);
  });

  it("returns the caller's dish objects and leaves the inputs unchanged", () => {
    const dishes = [{ ...dish(1, "Gulyás"), servings: 4 }, { ...dish(2, "Lecsó"), servings: 2 }];
    const plan = [slot("2020-03-14", "ebed", place(1))];
    const before = JSON.stringify([dishes, plan]);
    const out = suggest(dishes, plan, TARGET);
    expect(out[0].dish).toBe(dishes[1]);
    expect(out[0].dish.servings).toBe(2);
    expect(JSON.stringify([dishes, plan])).toBe(before);
  });
});

describe("suggest: limit", () => {
  const many = Array.from({ length: 12 }, (_, i) => dish(i + 1, `Étel ${String(i + 1).padStart(2, "0")}`));

  it("returns at most SUGGEST_POOL (9) dishes by default", () => {
    expect(SUGGEST_POOL).toBe(9);
    expect(suggest(many, [], TARGET)).toHaveLength(9);
  });

  it("applies a custom limit after ranking", () => {
    const plan = [slot("2020-03-14", "ebed", place(1), place(2))];
    expect(ids(suggest(many, plan, TARGET, 3))).toEqual([3, 4, 5]);
    expect(suggest(many, [], TARGET, 20)).toHaveLength(12);
  });
});

describe("suggest: filtering", () => {
  it("never returns a dish already in the target slot, as a placement or a leftovers entry", () => {
    const dishes = [dish(1, "Gulyás"), dish(2, "Lecsó"), dish(3, "Rakott krumpli")];
    const plan = [slot("2020-03-15", "ebed", place(1), left(2))];
    expect(ids(suggest(dishes, plan, TARGET))).toEqual([3]);
  });

  it("keeps dishes whose meals include the target meal or are empty, and drops the rest", () => {
    const dishes = [
      dish(1, "Gulyás", { meals: ["ebed", "vacsora"] }),
      dish(2, "Zabkása", { meals: ["reggeli"] }),
      dish(3, "Lecsó"),
      dish(4, "Rántotta", { meals: ["reggeli", "vacsora"] }),
    ];
    expect(ids(suggest(dishes, [], TARGET))).toEqual([1, 3]);
  });

  it("returns nothing, with no fallback, when no dish suits the meal", () => {
    expect(suggest([dish(1, "Zabkása", { meals: ["reggeli"] })], [], TARGET)).toEqual([]);
  });
});

describe("suggest: sides", () => {
  const dishes = [
    dish(1, "Rakott krumpli"),
    dish(2, "Paprikás csirke", { side: "needs_side" }),
    dish(3, "Kuszkusz", { side: "is_side" }),
    dish(4, "Rizs", { side: "is_side" }),
    dish(5, "Nokedli", { side: "is_side", meals: ["vacsora"] }),
  ];

  it("leaves sides out of ordinary suggestions", () => {
    expect(ids(suggest(dishes, [], TARGET))).toEqual([2, 1]);
    expect(ids(suggest(dishes, [slot("2020-03-15", "ebed", place(1))], TARGET))).toEqual([2]);
  });

  it("offers only sides, ranked the same way and meal-filtered, when the slot has a dish needing a side and no side", () => {
    const plan = [slot("2020-03-15", "ebed", place(2)), slot("2020-03-14", "vacsora", place(3))];
    const out = suggest(dishes, plan, TARGET);
    expect(ids(out)).toEqual([4, 3]);
    expect(out[1]).toMatchObject({ distance: 1, offset: -1 });
  });

  it("goes back to ordinary suggestions once the slot holds a side", () => {
    const plan = [slot("2020-03-15", "ebed", place(2), place(3))];
    expect(ids(suggest(dishes, plan, TARGET))).toEqual([1]);
  });

  it("treats a leftovers entry naming a dish that needs a side like a placement", () => {
    const plan = [slot("2020-03-15", "ebed", left(2))];
    expect(ids(suggest(dishes, plan, TARGET))).toEqual([3, 4]);
  });
});

describe("suggestionPage", () => {
  const seven = ["a", "b", "c", "d", "e", "f", "g"];

  it("returns pages of SUGGEST_PAGE_SIZE (3) items", () => {
    expect(SUGGEST_PAGE_SIZE).toBe(3);
    expect(suggestionPage(seven, 0)).toEqual(["a", "b", "c"]);
    expect(suggestionPage(seven, 1)).toEqual(["d", "e", "f"]);
    expect(suggestionPage(seven, 2)).toEqual(["g"]);
  });

  it("wraps around past the last page", () => {
    expect(suggestionPage(seven, 3)).toEqual(["a", "b", "c"]);
    expect(suggestionPage(seven, 5)).toEqual(["g"]);
  });

  it("accepts a custom page size", () => {
    expect(suggestionPage(seven, 1, 4)).toEqual(["e", "f", "g"]);
    expect(suggestionPage(seven, 2, 4)).toEqual(["a", "b", "c", "d"]);
  });

  it("returns an empty page for an empty list", () => {
    expect(suggestionPage([], 0)).toEqual([]);
    expect(suggestionPage([], 4)).toEqual([]);
  });
});

// Feature 9: docs/milestones/01-meal-planner/09-dish-picker-add-and-remove.md
describe("suggestionReason", () => {
  it("explains a suggestion by its offset in days", () => {
    expect(suggestionReason(null)).toBe("még nem volt");
    expect(suggestionReason(0)).toBe("aznap is van");
    expect(suggestionReason(-1)).toBe("1 napja volt");
    expect(suggestionReason(-10)).toBe("10 napja volt");
    expect(suggestionReason(1)).toBe("1 nap múlva lesz");
    expect(suggestionReason(14)).toBe("14 nap múlva lesz");
  });
});
