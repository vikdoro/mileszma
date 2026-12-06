// Spec: docs/milestones/01-meal-planner/09-dish-picker-add-and-remove.md
// newDishTitle / newDishBody: docs/milestones/01-meal-planner/10-new-dish-from-the-picker.md
// notCookingLabel / notCookingSlot: docs/milestones/01-meal-planner/11-not-cooking.md
import { describe, expect, it } from "vitest";
import type { PlanEntry, PlanSlot } from "../api/types";
import { DEFAULT_SERVINGS, matchDishes, newDishBody, newDishTitle, normalizeTitle, notCookingLabel, notCookingSlot, withPlacement, withoutPlacement } from "./picker";

const dish = (id: number, title: string, meals: string[] = []) => ({ id, title, meals });
const DISHES = [
  dish(1, "Rizs"),
  dish(2, "Gulyásleves"),
  dish(3, "Palacsinta", ["reggeli", "uzsonna"]),
  dish(4, "Pörkölt", ["ebed", "vacsora"]),
  dish(5, "Lecsó"),
  dish(6, "Ántivirág", ["reggeli"]),
];
const titles = (ds: { title: string }[]) => ds.map((d) => d.title);

const place = (dish: number, over: Partial<PlanEntry> = {}): PlanEntry => ({ leftover: false, dish, servings: null, cook: null, ...over });
const leftover = (dish: number | null): PlanEntry => ({ leftover: true, dish, servings: null, cook: null });
const slot = (entries: PlanEntry[], not_cooking = false): PlanSlot => ({ date: "2030-03-06", meal: "ebed", not_cooking, entries });

describe("normalizeTitle", () => {
  it("lowercases, strips accents and trims", () => {
    expect(normalizeTitle("  Gulyásleves ")).toBe("gulyasleves");
    expect(normalizeTitle("PÖRKÖLT")).toBe("porkolt");
    expect(normalizeTitle("Tűzről pattant ŐSZ")).toBe("tuzrol pattant osz");
  });
});

describe("matchDishes", () => {
  it("with an empty query returns every dish, split into fit and rest, each in Hungarian title order", () => {
    const m = matchDishes(DISHES, "", "ebed");
    expect(titles(m.fit)).toEqual(["Gulyásleves", "Lecsó", "Pörkölt", "Rizs"]);
    expect(titles(m.rest)).toEqual(["Ántivirág", "Palacsinta"]);
    expect(titles(matchDishes(DISHES, "   ", "reggeli").fit)).toEqual(["Ántivirág", "Gulyásleves", "Lecsó", "Palacsinta", "Rizs"]);
  });

  it("matches a substring ignoring case and accents, in either the query or the title", () => {
    expect(titles(matchDishes(DISHES, "GULYAS", "ebed").fit)).toEqual(["Gulyásleves"]);
    expect(titles(matchDishes(DISHES, "pörk", "ebed").fit)).toEqual(["Pörkölt"]);
    expect(titles(matchDishes(DISHES, "lev", "ebed").fit)).toEqual(["Gulyásleves"]);
    const m = matchDishes(DISHES, "a", "ebed");
    expect(titles(m.fit)).toEqual(["Gulyásleves"]);
    expect(titles(m.rest)).toEqual(["Ántivirág", "Palacsinta"]);
  });

  it("returns empty lists when nothing matches, and the caller's objects", () => {
    expect(matchDishes(DISHES, "zzz", "ebed")).toEqual({ fit: [], rest: [] });
    expect(matchDishes(DISHES, "rizs", "ebed").fit[0]).toBe(DISHES[0]);
  });
});

describe("withPlacement", () => {
  it("adds a placement without overrides to an empty or missing slot", () => {
    expect(withPlacement(undefined, 4)).toEqual({ not_cooking: false, entries: [place(4)] });
    expect(withPlacement(slot([]), 4)).toEqual({ not_cooking: false, entries: [place(4)] });
  });

  it("appends after the existing entries and keeps their overrides and leftovers", () => {
    const s = slot([leftover(1), place(2, { servings: 6, cook: "p_anna" })]);
    expect(withPlacement(s, 3)).toEqual({
      not_cooking: false,
      entries: [leftover(1), place(2, { servings: 6, cook: "p_anna" }), place(3)],
    });
    expect(s.entries).toHaveLength(2); // input not mutated
  });

  it("does not add a dish that is already placed, but does next to a leftovers entry of it", () => {
    expect(withPlacement(slot([place(2)]), 2)).toEqual({ not_cooking: false, entries: [place(2)] });
    expect(withPlacement(slot([leftover(2)]), 2)).toEqual({ not_cooking: false, entries: [leftover(2), place(2)] });
  });

  it("clears not cooking", () => {
    expect(withPlacement(slot([], true), 2)).toEqual({ not_cooking: false, entries: [place(2)] });
  });
});

describe("withoutPlacement", () => {
  it("removes the placement of the dish and keeps everything else in order", () => {
    const s = slot([place(1), leftover(2), place(2, { servings: 3 }), leftover(null)]);
    expect(withoutPlacement(s, 2)).toEqual({ not_cooking: false, entries: [place(1), leftover(2), leftover(null)] });
    expect(s.entries).toHaveLength(4);
  });

  it("gives an empty slot when the last entry goes, and is a no-op for a dish not placed", () => {
    expect(withoutPlacement(slot([place(1)]), 1)).toEqual({ not_cooking: false, entries: [] });
    expect(withoutPlacement(slot([place(1)]), 9)).toEqual({ not_cooking: false, entries: [place(1)] });
    expect(withoutPlacement(undefined, 1)).toEqual({ not_cooking: false, entries: [] });
  });
});

describe("newDishTitle", () => {
  it("offers the trimmed query unless it is empty or equals a dish title ignoring case, accents and spaces", () => {
    expect(newDishTitle(DISHES, "")).toBeNull();
    expect(newDishTitle(DISHES, "   ")).toBeNull();
    expect(newDishTitle(DISHES, "Lecsó")).toBeNull();
    expect(newDishTitle(DISHES, "  LECSO ")).toBeNull();
    expect(newDishTitle(DISHES, "antivirag")).toBeNull();
    expect(newDishTitle(DISHES, "  Halászlé  ")).toBe("Halászlé");
    // A partial match is still a different name.
    expect(newDishTitle(DISHES, "Lecs")).toBe("Lecs");
    expect(newDishTitle(DISHES, "rizses hús")).toBe("rizses hús");
    expect(newDishTitle([], "Rizs")).toBe("Rizs");
  });
});

describe("newDishBody", () => {
  it("is a dish with only a name and the default servings", () => {
    expect(DEFAULT_SERVINGS).toBe(4);
    expect(newDishBody("Halászlé")).toEqual({
      title: "Halászlé",
      servings: 4,
      steps: [],
      notes: "",
      ingredients: [],
      meals: [],
      side: "none",
    });
  });
});

describe("notCookingLabel", () => {
  it("is singular for a team of one and plural for two or more", () => {
    expect(notCookingLabel(1)).toBe("Nem főzök");
    expect(notCookingLabel(2)).toBe("Nem főzünk");
    expect(notCookingLabel(5)).toBe("Nem főzünk");
  });
});

describe("notCookingSlot", () => {
  it("marks a slot not cooking with no entries, or empties it, as a fresh object each time", () => {
    expect(notCookingSlot(true)).toEqual({ not_cooking: true, entries: [] });
    expect(notCookingSlot(false)).toEqual({ not_cooking: false, entries: [] });
    expect(notCookingSlot(true)).not.toBe(notCookingSlot(true));
  });
});
