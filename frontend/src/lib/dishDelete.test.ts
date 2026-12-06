// Spec: docs/milestones/02-dishes-and-ingredients/08-deleting-a-dish-in-the-ui.md
import { describe, expect, it } from "vitest";
import { ApiError } from "../api/client";
import { dishInUseDates, dishInUseText } from "./dishDelete";

const inUse = (dates: unknown, code = "dish_in_use") => new ApiError(409, { code, items: [{ id: 7, name: "Gulyás", dates }] });

describe("dishInUseDates", () => {
  it("returns the blocking dates of a 409 dish_in_use", () => {
    expect(dishInUseDates(inUse(["2026-12-10", "2026-12-12"]))).toEqual(["2026-12-10", "2026-12-12"]);
  });

  it("is null for anything else", () => {
    expect(dishInUseDates(inUse(["2026-12-10"], "meal_in_use"))).toBeNull();
    expect(dishInUseDates(inUse([]))).toBeNull();
    expect(dishInUseDates(inUse("2026-12-10"))).toBeNull();
    expect(dishInUseDates(new ApiError(409, { code: "dish_in_use", items: [] }))).toBeNull();
    expect(dishInUseDates(new ApiError(409, { code: "dish_in_use" }))).toBeNull();
    expect(dishInUseDates(new ApiError(409, "conflict"))).toBeNull();
    expect(dishInUseDates(new ApiError(409, null))).toBeNull();
    expect(dishInUseDates(new ApiError(404, "recipe_not_found"))).toBeNull();
    expect(dishInUseDates(new ApiError(500, { code: "dish_in_use", items: [{ id: 7, name: "G", dates: ["2026-12-10"] }] }))).toBeNull();
    expect(dishInUseDates(new TypeError("Failed to fetch"))).toBeNull();
    expect(dishInUseDates(null)).toBeNull();
  });
});

describe("dishInUseText", () => {
  it("lists up to three dates as the meals sheet does, then says what to do", () => {
    expect(dishInUseText(["2026-12-10", "2026-12-12"])).toBe(
      "Nem törölhető, mert be van tervezve: dec. 10., dec. 12. Előbb vedd ki a tervből.",
    );
    expect(dishInUseText(["2026-12-31"])).toBe("Nem törölhető, mert be van tervezve: dec. 31. Előbb vedd ki a tervből.");
  });

  it("counts the dates beyond the third", () => {
    expect(dishInUseText(["2026-12-10", "2026-12-11", "2026-12-12", "2026-12-20", "2027-01-03"])).toBe(
      "Nem törölhető, mert be van tervezve: dec. 10., dec. 11., dec. 12. és még 2 napon. Előbb vedd ki a tervből.",
    );
  });
});
