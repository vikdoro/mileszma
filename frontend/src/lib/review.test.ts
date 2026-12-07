// Spec: docs/milestones/03-kifli-order/07-review-screen.md
import { describe, expect, it } from "vitest";
import type { RangeShoppingPlan, ShoppingLine } from "../api/types";
import { MAX_PACKS, applyPacks, datesText, groupUses, parsePacks, usesText, withPackOverride } from "./review";

function line(over: Partial<ShoppingLine> = {}): ShoppingLine {
  return {
    product_id: 75933,
    name: "Tarka görög joghurt",
    image_url: null,
    price: 515,
    textual_amount: "400 g",
    pack: { amount: 400, unit: "g" },
    required: 500,
    unit: "g",
    packs: 2,
    leftover: 300,
    cost: 1030,
    warnings: [],
    uses: [],
    ...over,
  };
}

const CHEESE = line({ product_id: 3, name: "Sajt", pack: null, required: 150, packs: 1, leftover: null, price: 990, cost: 990,
  warnings: ["unknown_pack_size"] });
const FLOUR = line({ product_id: 4, name: "Liszt", pack: { amount: 1000, unit: "g" }, required: 0, packs: 1, leftover: null,
  price: 399.5, cost: 399.5, warnings: ["unit_mismatch"] });

const PLAN: RangeShoppingPlan = {
  lines: [line(), CHEESE, FLOUR],
  home_items: [{ name: "Só", amount: null, unit: null, recipe_titles: ["Tzatziki"] }],
  total_cost: 2419.5,
  dishes_without_ingredients: [{ dish_id: 9, title: "Rakott krumpli", dates: ["2030-03-08"] }],
  skipped_ordered: [],
};

const use = (recipe_id: number, recipe_title: string, date: string | null, amount = 100) => ({
  recipe_id, recipe_title, ingredient_name: "joghurt", amount, unit: "g" as const, date,
});

describe("parsePacks", () => {
  it("accepts whole numbers from 0", () => {
    expect(parsePacks("0")).toBe(0);
    expect(parsePacks("3")).toBe(3);
    expect(parsePacks(" 12 ")).toBe(12);
    expect(parsePacks("007")).toBe(7);
  });

  it("caps at MAX_PACKS", () => {
    expect(MAX_PACKS).toBe(99);
    expect(parsePacks("99")).toBe(99);
    expect(parsePacks("150")).toBe(99);
  });

  it("rejects anything else", () => {
    for (const t of ["", " ", "-1", "2.5", "2,5", "1e2", "abc", "3a"]) expect(parsePacks(t)).toBeNull();
  });
});

describe("applyPacks", () => {
  it("returns the plan unchanged without overrides", () => {
    expect(applyPacks(PLAN, {})).toEqual(PLAN);
  });

  it("replaces packs and recalculates cost, leftover and the total", () => {
    const out = applyPacks(PLAN, { 75933: 3 });
    expect(out.lines[0]).toEqual({ ...line(), packs: 3, cost: 1545, leftover: 700 });
    expect(out.lines[1]).toEqual(CHEESE);
    expect(out.total_cost).toBe(1545 + 990 + 399.5);
  });

  it("allows 0: cost 0 and a negative leftover (a shortfall)", () => {
    const out = applyPacks(PLAN, { 75933: 0 });
    expect(out.lines[0]).toMatchObject({ packs: 0, cost: 0, leftover: -500 });
    expect(out.total_cost).toBe(990 + 399.5);
  });

  it("gives a shortfall when the override is below the need", () => {
    expect(applyPacks(PLAN, { 75933: 1 }).lines[0]).toMatchObject({ packs: 1, cost: 515, leftover: -100 });
  });

  it("keeps the leftover unknown when it was unknown (unknown pack or unit mismatch)", () => {
    const out = applyPacks(PLAN, { 3: 2, 4: 0 });
    expect(out.lines[1]).toMatchObject({ packs: 2, cost: 1980, leftover: null });
    expect(out.lines[2]).toMatchObject({ packs: 0, cost: 0, leftover: null });
    expect(out.total_cost).toBe(1030 + 1980);
  });

  it("rounds cost, leftover and the total to 2 decimals", () => {
    const odd = line({ product_id: 7, price: 0.1, pack: { amount: 0.1, unit: "g" }, required: 0.2, packs: 2, leftover: 0, cost: 0.2 });
    const out = applyPacks({ ...PLAN, lines: [odd], total_cost: 0.2 }, { 7: 3 });
    expect(out.lines[0]).toMatchObject({ packs: 3, cost: 0.3, leftover: 0.1 });
    expect(out.total_cost).toBe(0.3);
  });

  it("ignores overrides for products not in the plan and keeps the other fields", () => {
    const out = applyPacks(PLAN, { 123: 5 });
    expect(out.lines).toEqual(PLAN.lines);
    expect(out.total_cost).toBe(2419.5);
    expect(out.home_items).toEqual(PLAN.home_items);
    expect(out.dishes_without_ingredients).toEqual(PLAN.dishes_without_ingredients);
  });

  it("does not change the plan it was given", () => {
    const copy = structuredClone(PLAN);
    applyPacks(PLAN, { 75933: 0, 3: 4 });
    expect(PLAN).toEqual(copy);
  });
});

describe("withPackOverride", () => {
  it("records a pack count that differs from the plan's", () => {
    expect(withPackOverride({}, PLAN, 75933, 3)).toEqual({ 75933: 3 });
    expect(withPackOverride({ 3: 2 }, PLAN, 75933, 0)).toEqual({ 3: 2, 75933: 0 });
  });

  it("drops the override when it is set back to the plan's count", () => {
    expect(withPackOverride({ 75933: 3, 3: 2 }, PLAN, 75933, 2)).toEqual({ 3: 2 });
  });

  it("clamps to 0..MAX_PACKS", () => {
    expect(withPackOverride({}, PLAN, 75933, -1)).toEqual({ 75933: 0 });
    expect(withPackOverride({}, PLAN, 75933, 500)).toEqual({ 75933: 99 });
  });

  it("ignores a product that is not in the plan and does not change its input", () => {
    const before = { 3: 2 };
    expect(withPackOverride(before, PLAN, 123, 4)).toEqual({ 3: 2 });
    withPackOverride(before, PLAN, 75933, 4);
    expect(before).toEqual({ 3: 2 });
  });
});

describe("groupUses", () => {
  it("groups by dish in first-seen order with distinct ascending dates", () => {
    const uses = [
      use(1, "Gulyásleves", "2030-03-10"),
      use(2, "Tzatziki", "2030-03-08"),
      use(1, "Gulyásleves", "2030-03-08"),
      use(1, "Gulyásleves", "2030-03-10", 50),
      use(2, "Tzatziki", "2030-03-12"),
    ];
    expect(groupUses(uses)).toEqual([
      { recipeId: 1, title: "Gulyásleves", dates: ["2030-03-08", "2030-03-10"] },
      { recipeId: 2, title: "Tzatziki", dates: ["2030-03-08", "2030-03-12"] },
    ]);
  });

  it("leaves out missing dates", () => {
    expect(groupUses([use(1, "Gulyásleves", null), { ...use(1, "Gulyásleves", null), date: undefined }])).toEqual([
      { recipeId: 1, title: "Gulyásleves", dates: [] },
    ]);
  });

  it("gives nothing for no uses", () => {
    expect(groupUses([])).toEqual([]);
  });
});

describe("usesText", () => {
  it("writes the dish and its days in the short Hungarian form", () => {
    expect(usesText({ recipeId: 1, title: "Gulyásleves", dates: ["2030-03-08", "2030-03-10"] })).toBe(
      "Gulyásleves: márc. 8., márc. 10.",
    );
    expect(usesText({ recipeId: 1, title: "Gulyásleves", dates: ["2026-12-10"] })).toBe("Gulyásleves: dec. 10.");
  });

  it("writes only the dish without dates", () => {
    expect(usesText({ recipeId: 1, title: "Gulyásleves", dates: [] })).toBe("Gulyásleves");
  });
});

// Added by M3 feature 8 (docs/milestones/03-kifli-order/08-dishes-without-ingredients-on-the-review.md).
describe("datesText", () => {
  it("writes the days in the short Hungarian form, in the order given", () => {
    expect(datesText(["2030-03-08", "2030-03-10"])).toBe("márc. 8., márc. 10.");
    expect(datesText(["2026-12-31", "2027-01-02"])).toBe("dec. 31., jan. 2.");
    expect(datesText(["2030-03-08"])).toBe("márc. 8.");
  });

  it("is empty without days", () => {
    expect(datesText([])).toBe("");
  });
});
