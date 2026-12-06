// Spec: docs/milestones/01-meal-planner/09-dish-picker-add-and-remove.md
// newDishTitle / newDishBody: docs/milestones/01-meal-planner/10-new-dish-from-the-picker.md
// notCookingLabel / notCookingSlot: docs/milestones/01-meal-planner/11-not-cooking.md
// leftoversLabel / withLeftover / withoutLeftover / recentDishes / leftoverReason: docs/milestones/01-meal-planner/12-leftovers.md
// stepServings / withServings / withCook / placementNote: docs/milestones/01-meal-planner/13-servings-and-cook-per-placement.md
// withoutUnknownCooks: docs/milestones/01-meal-planner/15-team-setting-ui.md
import { describe, expect, it } from "vitest";
import type { PlanEntry, PlanSlot } from "../api/types";
import {
  DEFAULT_SERVINGS,
  LEFTOVER_DAYS,
  leftoverReason,
  leftoversLabel,
  matchDishes,
  newDishBody,
  newDishTitle,
  normalizeTitle,
  notCookingLabel,
  notCookingSlot,
  placementNote,
  recentDishes,
  SERVINGS_MAX,
  stepServings,
  withCook,
  withServings,
  withLeftover,
  withPlacement,
  withoutLeftover,
  withoutPlacement,
  withoutUnknownCooks,
} from "./picker";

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

describe("leftoversLabel", () => {
  it("is singular for a team of one and plural for two or more", () => {
    expect(leftoversLabel(1)).toBe("Maradékot eszem");
    expect(leftoversLabel(2)).toBe("Maradékot eszünk");
    expect(leftoversLabel(5)).toBe("Maradékot eszünk");
  });
});

describe("withLeftover", () => {
  it("adds a leftovers entry with or without a dish to an empty or missing slot", () => {
    expect(withLeftover(undefined, null)).toEqual({ not_cooking: false, entries: [leftover(null)] });
    expect(withLeftover(slot([]), 2)).toEqual({ not_cooking: false, entries: [leftover(2)] });
  });

  it("appends after the existing entries, keeps their overrides and does not mutate the input", () => {
    const s = slot([place(1, { servings: 6, cook: "p_anna" }), leftover(null)]);
    expect(withLeftover(s, 2)).toEqual({
      not_cooking: false,
      entries: [place(1, { servings: 6, cook: "p_anna" }), leftover(null), leftover(2)],
    });
    expect(s.entries).toHaveLength(2);
  });

  it("does not add the same leftovers entry twice, but does next to a placement of the dish", () => {
    expect(withLeftover(slot([leftover(null)]), null)).toEqual({ not_cooking: false, entries: [leftover(null)] });
    expect(withLeftover(slot([leftover(2)]), 2)).toEqual({ not_cooking: false, entries: [leftover(2)] });
    expect(withLeftover(slot([leftover(2)]), null)).toEqual({ not_cooking: false, entries: [leftover(2), leftover(null)] });
    expect(withLeftover(slot([place(2)]), 2)).toEqual({ not_cooking: false, entries: [place(2), leftover(2)] });
  });

  it("clears not cooking", () => {
    expect(withLeftover(slot([], true), null)).toEqual({ not_cooking: false, entries: [leftover(null)] });
  });
});

describe("withoutLeftover", () => {
  it("removes only the leftovers entry of that dish (null is its own value) and keeps the rest in order", () => {
    const s = slot([place(2), leftover(2), leftover(null), place(1, { servings: 3 })]);
    expect(withoutLeftover(s, 2)).toEqual({ not_cooking: false, entries: [place(2), leftover(null), place(1, { servings: 3 })] });
    expect(withoutLeftover(s, null)).toEqual({ not_cooking: false, entries: [place(2), leftover(2), place(1, { servings: 3 })] });
    expect(s.entries).toHaveLength(4);
  });

  it("gives an empty slot when the last entry goes, and is a no-op otherwise", () => {
    expect(withoutLeftover(slot([leftover(null)]), null)).toEqual({ not_cooking: false, entries: [] });
    expect(withoutLeftover(slot([place(1)]), 1)).toEqual({ not_cooking: false, entries: [place(1)] });
    expect(withoutLeftover(undefined, null)).toEqual({ not_cooking: false, entries: [] });
  });
});

describe("recentDishes", () => {
  const MEAL_ORDER = ["reggeli", "tizorai", "ebed", "uzsonna", "vacsora"];
  const at = (date: string, meal: string, entries: PlanEntry[], not_cooking = false): PlanSlot => ({ date, meal, not_cooking, entries });
  const TARGET = { date: "2030-03-06", meal: "vacsora" };

  it("lists dishes placed in the previous 7 days and earlier the same day, most recent first, each once", () => {
    expect(LEFTOVER_DAYS).toBe(7);
    const plan = [
      at("2030-03-03", "vacsora", [place(1)]),
      at("2030-02-27", "ebed", [place(5)]), // exactly 7 days before: in
      at("2030-02-26", "vacsora", [place(4)]), // 8 days before: out
      at("2030-03-05", "reggeli", [place(1)]),
      at("2030-03-05", "ebed", [place(2), place(3, { servings: 2 })]),
      at("2030-03-06", "ebed", [place(6)]), // same day, earlier meal
    ];
    expect(recentDishes(plan, TARGET, MEAL_ORDER)).toEqual([
      { dish: 6, days: 0 },
      { dish: 2, days: 1 },
      { dish: 3, days: 1 },
      { dish: 1, days: 1 },
      { dish: 5, days: 7 },
    ]);
  });

  it("ignores the target slot, later meals the same day, future days, leftovers entries and not-cooking slots", () => {
    const plan = [
      at("2030-03-06", "vacsora", [place(1)]), // the target itself
      at("2030-03-06", "uzsonna", [leftover(2), leftover(null)]),
      at("2030-03-07", "reggeli", [place(3)]),
      at("2030-03-05", "vacsora", [], true),
    ];
    expect(recentDishes(plan, TARGET, MEAL_ORDER)).toEqual([]);
    // For a breakfast target, nothing on the same day comes before it.
    expect(recentDishes([at("2030-03-06", "reggeli", [place(4)]), at("2030-03-05", "vacsora", [place(5)])], { date: "2030-03-06", meal: "reggeli" }, MEAL_ORDER)).toEqual([
      { dish: 5, days: 1 },
    ]);
  });

  it("skips same-day slots whose meal is not in the meal order, and honours a custom window", () => {
    const plan = [at("2030-03-06", "brunch", [place(1)]), at("2030-03-04", "ebed", [place(2)]), at("2030-03-03", "ebed", [place(3)])];
    expect(recentDishes(plan, TARGET, MEAL_ORDER)).toEqual([
      { dish: 2, days: 2 },
      { dish: 3, days: 3 },
    ]);
    expect(recentDishes(plan, TARGET, MEAL_ORDER, 2)).toEqual([{ dish: 2, days: 2 }]);
  });
});

describe("leftoverReason", () => {
  it("says when the dish was planned, relative to the slot's date", () => {
    expect(leftoverReason(0)).toBe("aznap");
    expect(leftoverReason(1)).toBe("előző nap");
    expect(leftoverReason(2)).toBe("2 napja");
    expect(leftoverReason(7)).toBe("7 napja");
  });
});

describe("stepServings", () => {
  it("adds the step and stays within 1 and SERVINGS_MAX", () => {
    expect(SERVINGS_MAX).toBe(99);
    expect(stepServings(4, 1)).toBe(5);
    expect(stepServings(4, -1)).toBe(3);
    expect(stepServings(1, -1)).toBe(1);
    expect(stepServings(99, 1)).toBe(99);
  });
});

describe("withServings", () => {
  it("sets the servings of that placement only, keeping every other entry and field, without mutating", () => {
    const s = slot([place(1, { cook: "p_anna" }), leftover(2), place(2, { servings: 6 })]);
    const before = structuredClone(s);
    expect(withServings(s, 1, 6, 4)).toEqual({
      not_cooking: false,
      entries: [place(1, { servings: 6, cook: "p_anna" }), leftover(2), place(2, { servings: 6 })],
    });
    expect(s).toEqual(before);
  });
  it("stores null for the dish default or a reset, and leaves a slot without that placement unchanged", () => {
    const s = slot([place(1, { servings: 6 }), leftover(1)]);
    expect(withServings(s, 1, 4, 4).entries).toEqual([place(1), leftover(1)]);
    expect(withServings(s, 1, null, 4).entries).toEqual([place(1), leftover(1)]);
    expect(withServings(s, 3, 2, 4).entries).toEqual([place(1, { servings: 6 }), leftover(1)]);
    expect(withServings(undefined, 1, 2, 4)).toEqual({ not_cooking: false, entries: [] });
  });
});

describe("withCook", () => {
  it("sets the cook of that placement only; the main user is stored as null", () => {
    const s = slot([place(1, { servings: 6 }), place(2, { cook: "p_anna" })]);
    const before = structuredClone(s);
    expect(withCook(s, 1, "p_anna", "me").entries).toEqual([place(1, { servings: 6, cook: "p_anna" }), place(2, { cook: "p_anna" })]);
    expect(withCook(s, 2, "me", "me")).toEqual({ not_cooking: false, entries: [place(1, { servings: 6 }), place(2)] });
    expect(withCook(s, 5, "p_anna", "me").entries).toEqual(s.entries);
    expect(s).toEqual(before);
  });
});

describe("placementNote", () => {
  const TEAM = [
    { id: "me", name: "Én" },
    { id: "p_anna", name: "Anna" },
  ];
  it("shows servings that differ from the dish default and a cook other than the main user", () => {
    expect(placementNote(place(1), 4, TEAM)).toBe("");
    expect(placementNote(place(1, { servings: 6 }), 4, TEAM)).toBe("6 adag");
    expect(placementNote(place(1, { cook: "p_anna" }), 4, TEAM)).toBe("Anna");
    expect(placementNote(place(1, { servings: 2, cook: "p_anna" }), 4, TEAM)).toBe("2 adag · Anna");
  });
  it("hides servings equal to the current default, the main user and a cook no longer in the team", () => {
    expect(placementNote(place(1, { servings: 4 }), 4, TEAM)).toBe("");
    expect(placementNote(place(1, { cook: "me" }), 4, TEAM)).toBe("");
    expect(placementNote(place(1, { cook: "p_gone" }), 4, TEAM)).toBe("");
    expect(placementNote(place(1, { servings: 4, cook: "p_anna" }), undefined, TEAM)).toBe("4 adag · Anna");
  });
});

describe("withoutUnknownCooks", () => {
  const TEAM = [
    { id: "me", name: "Én" },
    { id: "p_anna", name: "Anna" },
  ];
  const entry = (dish: number | null, cook: string | null, leftover = false): PlanEntry => ({ leftover, dish, servings: null, cook });

  it("sets the cook of every entry whose cook is not in the team to null, and leaves the rest alone", () => {
    const a: PlanSlot = { date: "2030-03-01", meal: "ebed", not_cooking: false, entries: [entry(1, "p_bela"), entry(2, "p_anna"), entry(3, null)] };
    const b: PlanSlot = { date: "2030-03-02", meal: "vacsora", not_cooking: false, entries: [entry(4, "me")] };
    const slots = new Map([
      ["2030-03-01|ebed", a],
      ["2030-03-02|vacsora", b],
    ]);
    const out = withoutUnknownCooks(slots, TEAM);
    expect(out).not.toBe(slots);
    expect([...out.keys()]).toEqual(["2030-03-01|ebed", "2030-03-02|vacsora"]);
    expect(out.get("2030-03-01|ebed")!.entries).toEqual([entry(1, null), entry(2, "p_anna"), entry(3, null)]);
    expect(out.get("2030-03-02|vacsora")).toEqual(b);
    expect(a.entries[0].cook).toBe("p_bela"); // input not mutated
  });

  it("returns an equal map when every cook is known", () => {
    const s: PlanSlot = { date: "2030-03-01", meal: "ebed", not_cooking: false, entries: [entry(1, "me"), entry(null, null, true)] };
    const slots = new Map([["2030-03-01|ebed", s]]);
    expect(withoutUnknownCooks(slots, TEAM)).toEqual(slots);
  });
});
