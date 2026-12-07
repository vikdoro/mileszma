// Spec: docs/milestones/03-kifli-order/10-ordered-marker-in-the-plan.md
import { describe, expect, it } from "vitest";
import type { Ingredient, PlanEntry, PlanSlot } from "../api/types";
import {
  withCook,
  withIngredients,
  withLeftover,
  withPlacement,
  withServings,
  withoutLeftover,
  withoutOrdered,
  withoutPlacement,
  withoutUnknownCooks,
} from "./picker";

const SALT: Ingredient = { name: "Só", amount: null, unit: null, source: "home", kifli_product: null };

const place = (dish: number, over: Partial<PlanEntry> = {}): PlanEntry => ({ leftover: false, dish, servings: null, cook: null, ...over });
const leftover = (dish: number | null, over: Partial<PlanEntry> = {}): PlanEntry => ({ leftover: true, dish, servings: null, cook: null, ...over });
const slot = (entries: PlanEntry[]): PlanSlot => ({ date: "2030-03-06", meal: "ebed", not_cooking: false, entries });

describe("withoutOrdered", () => {
  it("sends ordered: false on that dish's placement only, keeping its servings, cook and override and every other entry as it is", () => {
    const s = slot([
      place(1, { servings: 6, cook: "p_anna", ingredients: [SALT], ordered: true }),
      place(2, { ordered: true }),
      leftover(1, { ingredients: null, ordered: false }),
      place(3),
    ]);
    const body = withoutOrdered(s, 1);
    expect(body).toEqual({
      not_cooking: false,
      entries: [
        place(1, { servings: 6, cook: "p_anna", ingredients: [SALT], ordered: false }),
        place(2, { ordered: true }),
        leftover(1, { ingredients: null, ordered: false }),
        place(3),
      ],
    });
    expect(body.entries[3]).not.toHaveProperty("ordered"); // no key added to entries that had none
    // New objects: the cached slot is not mutated.
    expect(body.entries[0]).not.toBe(s.entries[0]);
    expect(s.entries[0].ordered).toBe(true);
  });

  it("writes an explicit false even when the entry had no ordered key", () => {
    const body = withoutOrdered(slot([place(1)]), 1);
    expect(body.entries[0]).toHaveProperty("ordered", false);
  });

  it("adds nothing when the slot has no such placement (a leftovers entry of that dish is not one)", () => {
    expect(withoutOrdered(slot([leftover(1)]), 1)).toEqual({ not_cooking: false, entries: [leftover(1)] });
    expect(withoutOrdered(undefined, 1)).toEqual({ not_cooking: false, entries: [] });
  });
});

// The backend keeps a flag only when the client sends it back (03-ordered-markers-on-placements.md), so
// every slot helper must copy `ordered` of the entries it does not touch, and never mark a new entry ordered.
describe("the slot helpers send ordered back unchanged", () => {
  const s = slot([place(1, { ordered: true }), place(2, { servings: 6, ordered: true }), leftover(3, { ordered: false })]);

  it("withPlacement keeps the flags and adds the new placement without one", () => {
    const body = withPlacement(s, 4);
    expect(body.entries.slice(0, 3)).toEqual(s.entries);
    expect(body.entries[3]).toEqual(place(4));
    expect(body.entries[3]).not.toHaveProperty("ordered");
  });

  it("withoutPlacement keeps the flags of the rest", () => {
    expect(withoutPlacement(s, 1).entries).toEqual([s.entries[1], s.entries[2]]);
  });

  it("withLeftover keeps the flags and adds the leftovers entry without one", () => {
    const body = withLeftover(s, 5);
    expect(body.entries.slice(0, 3)).toEqual(s.entries);
    expect(body.entries[3]).not.toHaveProperty("ordered");
  });

  it("withoutLeftover keeps the flags of the rest", () => {
    expect(withoutLeftover(s, 3).entries).toEqual([s.entries[0], s.entries[1]]);
  });

  it("withCook keeps every flag, the changed placement's too (a cook change keeps the marker)", () => {
    expect(withCook(s, 1, "p_anna", "me").entries).toEqual([place(1, { cook: "p_anna", ordered: true }), s.entries[1], s.entries[2]]);
  });

  it("withServings and withIngredients send the changed placement's flag back too: the server decides that it clears", () => {
    expect(withServings(s, 2, 8, 4).entries).toEqual([s.entries[0], place(2, { servings: 8, ordered: true }), s.entries[2]]);
    expect(withIngredients(s, 1, [SALT]).entries).toEqual([place(1, { ingredients: [SALT], ordered: true }), s.entries[1], s.entries[2]]);
    expect(withIngredients(s, 1, null).entries[0]).toEqual(place(1, { ingredients: null, ordered: true }));
  });

  it("withoutUnknownCooks keeps the flags", () => {
    const m = new Map([["2030-03-06|ebed", slot([place(1, { cook: "p_gone", ordered: true })])]]);
    expect(withoutUnknownCooks(m, [{ id: "me", name: "Én" }]).get("2030-03-06|ebed")!.entries).toEqual([place(1, { ordered: true })]);
  });
});
