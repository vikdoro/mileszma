// Spec: docs/milestones/01-meal-planner/16-progress-summary.md
import { describe, expect, it } from "vitest";
import type { PlanEntry, PlanSlot } from "../api/types";
import { isPlanned, planProgress, progressLabel } from "./progress";

const MEALS = [
  { id: "reggeli", name: "Reggeli" },
  { id: "ebed", name: "Ebéd" },
  { id: "vacsora", name: "Vacsora" },
];
const DAYS = ["2030-03-06", "2030-03-07"];

const place = (dish: number | null): PlanEntry => ({ leftover: false, dish, servings: null, cook: null });
const leftover = (dish: number | null): PlanEntry => ({ leftover: true, dish, servings: null, cook: null });
const slot = (date: string, meal: string, entries: PlanEntry[], not_cooking = false): PlanSlot => ({ date, meal, not_cooking, entries });
const cache = (...slots: PlanSlot[]) => new Map(slots.map((s) => [`${s.date}|${s.meal}`, s]));

describe("isPlanned", () => {
  it("is true for not cooking, a placement or a leftovers entry, false for missing or empty slots", () => {
    expect(isPlanned(undefined)).toBe(false);
    expect(isPlanned(slot("2030-03-06", "ebed", []))).toBe(false);
    expect(isPlanned(slot("2030-03-06", "ebed", [], true))).toBe(true);
    expect(isPlanned(slot("2030-03-06", "ebed", [place(1)]))).toBe(true);
    expect(isPlanned(slot("2030-03-06", "ebed", [leftover(null)]))).toBe(true);
  });
});

describe("planProgress", () => {
  it("is all zero planned with an empty cache; total is days × meals", () => {
    expect(planProgress(new Map(), DAYS, MEALS)).toEqual({ planned: 0, total: 6, dishes: 0 });
  });

  it("counts planned slots and distinct placement dish ids", () => {
    const slots = cache(
      slot("2030-03-06", "ebed", [place(1), place(2)]),
      slot("2030-03-06", "vacsora", [], true),
      slot("2030-03-07", "reggeli", [place(1)]),
    );
    expect(planProgress(slots, DAYS, MEALS)).toEqual({ planned: 3, total: 6, dishes: 2 });
  });

  it("counts a leftovers-only slot as planned but not its dish", () => {
    const slots = cache(slot("2030-03-06", "ebed", [place(1)]), slot("2030-03-07", "ebed", [leftover(6), leftover(null)]));
    expect(planProgress(slots, DAYS, MEALS)).toEqual({ planned: 2, total: 6, dishes: 1 });
  });

  it("ignores slots outside the days and slots of meals not in the setting", () => {
    const slots = cache(
      slot("2030-03-05", "ebed", [place(4)]),
      slot("2030-03-08", "ebed", [place(5)]),
      slot("2030-03-06", "ejfel", [place(7)]),
      slot("2030-03-06", "reggeli", [place(3)]),
    );
    expect(planProgress(slots, DAYS, MEALS)).toEqual({ planned: 1, total: 6, dishes: 1 });
  });

  it("ignores the entries of a not cooking slot and a placement without a dish id", () => {
    const slots = cache(slot("2030-03-06", "ebed", [place(9)], true), slot("2030-03-07", "ebed", [place(null)]));
    expect(planProgress(slots, DAYS, MEALS)).toEqual({ planned: 2, total: 6, dishes: 0 });
  });

  it("counts a dish id that is not in the dish list (distinct ids, not titles)", () => {
    const slots = cache(slot("2030-03-06", "ebed", [place(999)]), slot("2030-03-07", "ebed", [place(999)]));
    expect(planProgress(slots, DAYS, MEALS).dishes).toBe(1);
  });

  it("is zero total with no days or no meals", () => {
    expect(planProgress(new Map(), [], MEALS)).toEqual({ planned: 0, total: 0, dishes: 0 });
    expect(planProgress(new Map(), DAYS, [])).toEqual({ planned: 0, total: 0, dishes: 0 });
  });
});

describe("progressLabel", () => {
  it("writes the Hungarian sentence", () => {
    expect(progressLabel({ planned: 3, total: 25, dishes: 2 })).toBe("3 / 25 étkezés megtervezve · 2 különböző étel");
    expect(progressLabel({ planned: 0, total: 5, dishes: 0 })).toBe("0 / 5 étkezés megtervezve · 0 különböző étel");
  });
});
