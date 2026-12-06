// Spec: docs/milestones/01-meal-planner/14-meals-setting-ui.md
import { describe, expect, it } from "vitest";
import { ApiError } from "../api/client";
import {
  NAME_REQUIRED,
  addMeal,
  blockedMeals,
  blockedText,
  draftError,
  draftFrom,
  moveMeal,
  removeMeal,
  restoreBlocked,
  toBody,
} from "./mealsDraft";
import type { DraftMeal } from "./mealsDraft";

const MEALS = [
  { id: "reggeli", name: "Reggeli" },
  { id: "tizorai", name: "Tízórai" },
  { id: "ebed", name: "Ebéd" },
  { id: "uzsonna", name: "Uzsonna" },
  { id: "vacsora", name: "Vacsora" },
];
const ids = (d: DraftMeal[]) => d.map((m) => m.id);

describe("draftFrom", () => {
  it("copies the meals in order, keyed by id", () => {
    expect(draftFrom(MEALS.slice(0, 2))).toEqual([
      { key: "reggeli", id: "reggeli", name: "Reggeli" },
      { key: "tizorai", id: "tizorai", name: "Tízórai" },
    ]);
  });
});

describe("addMeal", () => {
  it("appends an empty new meal with a key unlike every other key", () => {
    const once = addMeal(draftFrom(MEALS));
    const twice = addMeal(once);
    expect(twice).toHaveLength(7);
    expect(twice[5]).toMatchObject({ id: null, name: "" });
    expect(twice[6]).toMatchObject({ id: null, name: "" });
    expect(new Set(twice.map((m) => m.key)).size).toBe(7);
    expect(once).toHaveLength(6); // not mutated
  });
});

describe("removeMeal", () => {
  it("removes the meal at the index without touching the input", () => {
    const d = draftFrom(MEALS);
    expect(ids(removeMeal(d, 1))).toEqual(["reggeli", "ebed", "uzsonna", "vacsora"]);
    expect(d).toHaveLength(5);
  });
});

describe("moveMeal", () => {
  it("swaps with the neighbour above or below", () => {
    const d = draftFrom(MEALS);
    expect(ids(moveMeal(d, 4, -1))).toEqual(["reggeli", "tizorai", "ebed", "vacsora", "uzsonna"]);
    expect(ids(moveMeal(d, 0, 1))).toEqual(["tizorai", "reggeli", "ebed", "uzsonna", "vacsora"]);
    expect(ids(d)).toEqual(MEALS.map((m) => m.id));
  });

  it("does nothing past either end", () => {
    const d = draftFrom(MEALS);
    expect(ids(moveMeal(d, 0, -1))).toEqual(ids(d));
    expect(ids(moveMeal(d, 4, 1))).toEqual(ids(d));
  });
});

describe("toBody", () => {
  it("sends ids of kept meals, null for new ones, and trimmed names", () => {
    const d: DraftMeal[] = [
      { key: "ebed", id: "ebed", name: "  Ebéd " },
      { key: "new-1", id: null, name: " Éjféli nasi" },
    ];
    expect(toBody(d)).toEqual([
      { id: "ebed", name: "Ebéd" },
      { id: null, name: "Éjféli nasi" },
    ]);
  });
});

describe("draftError", () => {
  it("is null for a valid draft", () => {
    expect(draftError(draftFrom(MEALS))).toBeNull();
  });

  it("asks for a name when one is empty or only spaces", () => {
    expect(draftError(addMeal(draftFrom(MEALS)))).toBe(NAME_REQUIRED);
    expect(draftError([{ key: "ebed", id: "ebed", name: "   " }])).toBe(NAME_REQUIRED);
    expect(NAME_REQUIRED).toBe("Minden étkezésnek kell név.");
  });
});

describe("blockedMeals", () => {
  const items = [{ id: "ebed", name: "Ebéd", dates: ["2030-03-06", "2030-03-09"] }];

  it("reads the items of a 409 meal_in_use", () => {
    expect(blockedMeals(new ApiError(409, { code: "meal_in_use", items }))).toEqual(items);
  });

  it("is null for any other error", () => {
    expect(blockedMeals(new ApiError(409, { code: "cook_in_use", items }))).toBeNull();
    expect(blockedMeals(new ApiError(422, "unknown_id"))).toBeNull();
    expect(blockedMeals(new ApiError(500, "Internal Server Error"))).toBeNull();
    expect(blockedMeals(new TypeError("Failed to fetch"))).toBeNull();
  });
});

describe("restoreBlocked", () => {
  it("puts each blocked meal back at its original index, clamped to the end, with its stored name", () => {
    // Removed Tízórai and Vacsora, moved Reggeli to the end.
    const draft = moveMeal(moveMeal(draftFrom([MEALS[0], MEALS[2], MEALS[3]]), 0, 1), 1, 1);
    expect(ids(draft)).toEqual(["ebed", "uzsonna", "reggeli"]);
    const out = restoreBlocked(draft, MEALS, [
      { id: "tizorai", name: "Tízórai", dates: ["2030-03-06"] },
      { id: "vacsora", name: "Vacsora", dates: ["2030-03-07"] },
    ]);
    expect(ids(out)).toEqual(["ebed", "tizorai", "uzsonna", "reggeli", "vacsora"]);
    expect(out[1]).toEqual({ key: "tizorai", id: "tizorai", name: "Tízórai" });
    expect(out[4]).toEqual({ key: "vacsora", id: "vacsora", name: "Vacsora" });
  });

  it("leaves a blocked meal that is already in the draft alone", () => {
    const draft = draftFrom(MEALS);
    expect(restoreBlocked(draft, MEALS, [{ id: "ebed", name: "Ebéd", dates: ["2030-03-06"] }])).toEqual(draft);
  });
});

describe("blockedText", () => {
  it("lists the dates", () => {
    expect(blockedText(["2030-03-06", "2030-03-09"])).toBe("Nem törölhető, mert be van tervezve: márc. 6., márc. 9.");
    expect(blockedText(["2030-12-24"])).toBe("Nem törölhető, mert be van tervezve: dec. 24.");
  });

  it("lists at most three dates and counts the rest", () => {
    expect(blockedText(["2030-03-06", "2030-03-07", "2030-03-08", "2030-03-10", "2030-04-01"])).toBe(
      "Nem törölhető, mert be van tervezve: márc. 6., márc. 7., márc. 8. és még 2 napon.",
    );
  });
});
