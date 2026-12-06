// Spec: docs/milestones/02-dishes-and-ingredients/10-ingredient-override-for-one-occasion.md
import { describe, expect, it } from "vitest";
import type { Ingredient, PlanEntry, PlanSlot } from "../api/types";
import { withCook, withIngredients, withLeftover, withPlacement, withServings, withoutLeftover, withoutPlacement, withoutUnknownCooks } from "./picker";

const SALT: Ingredient = { name: "Só", amount: null, unit: null, source: "home", kifli_product: null };
const RICE: Ingredient = { name: "Rizs", amount: 200, unit: "g", source: "home", kifli_product: null };
const OV: Ingredient[] = [SALT, RICE];

const place = (dish: number, over: Partial<PlanEntry> = {}): PlanEntry => ({ leftover: false, dish, servings: null, cook: null, ...over });
const leftover = (dish: number | null): PlanEntry => ({ leftover: true, dish, servings: null, cook: null });
const slot = (entries: PlanEntry[], not_cooking = false): PlanSlot => ({ date: "2030-03-06", meal: "ebed", not_cooking, entries });

describe("withIngredients", () => {
  it("sets the override on the matching placement only and copies the others unchanged", () => {
    const s = slot([place(1, { servings: 6 }), leftover(2), place(2, { cook: "p_anna" })]);
    const body = withIngredients(s, 2, OV);
    expect(body).toEqual({
      not_cooking: false,
      entries: [place(1, { servings: 6 }), leftover(2), place(2, { cook: "p_anna", ingredients: OV })],
    });
    // New objects: the cached slot is not mutated.
    expect(body.entries[0]).not.toBe(s.entries[0]);
    expect(s.entries[2]).toEqual(place(2, { cook: "p_anna" }));
  });

  it("keeps an empty list as [] (not null)", () => {
    const body = withIngredients(slot([place(1)]), 1, []);
    expect(body.entries[0].ingredients).toEqual([]);
  });

  it("replaces an existing override and keeps another placement's override", () => {
    const s = slot([place(1, { ingredients: [SALT] }), place(2, { ingredients: [RICE] })]);
    expect(withIngredients(s, 1, OV).entries).toEqual([place(1, { ingredients: OV }), place(2, { ingredients: [RICE] })]);
  });

  it("adds nothing when the slot has no such placement", () => {
    expect(withIngredients(slot([leftover(1)]), 1, OV)).toEqual({ not_cooking: false, entries: [leftover(1)] });
    expect(withIngredients(undefined, 1, OV)).toEqual({ not_cooking: false, entries: [] });
  });
});

describe("existing slot helpers keep an override", () => {
  const s = slot([place(1, { ingredients: OV }), place(2, { cook: "p_gone" }), leftover(null)]);

  it("withServings / withCook on the overridden placement and on another one", () => {
    expect(withServings(s, 1, 6, 4).entries[0]).toEqual(place(1, { servings: 6, ingredients: OV }));
    expect(withServings(s, 2, 6, 4).entries[0]).toEqual(place(1, { ingredients: OV }));
    expect(withCook(s, 1, "p_anna", "me").entries[0]).toEqual(place(1, { cook: "p_anna", ingredients: OV }));
    expect(withCook(s, 2, "p_anna", "me").entries[0]).toEqual(place(1, { ingredients: OV }));
  });

  it("withPlacement / withoutPlacement / withLeftover / withoutLeftover", () => {
    const added = withPlacement(s, 3).entries;
    expect(added[0]).toEqual(place(1, { ingredients: OV }));
    // A new placement carries no override key at all.
    expect(added[3]).toEqual({ leftover: false, dish: 3, servings: null, cook: null });
    expect("ingredients" in added[3]).toBe(false);
    expect(withoutPlacement(s, 2).entries).toEqual([place(1, { ingredients: OV }), leftover(null)]);
    const withLeft = withLeftover(s, 2).entries;
    expect(withLeft[0]).toEqual(place(1, { ingredients: OV }));
    expect("ingredients" in withLeft[3]).toBe(false);
    expect(withoutLeftover(s, null).entries).toEqual([place(1, { ingredients: OV }), place(2, { cook: "p_gone" })]);
  });

  it("withoutUnknownCooks", () => {
    const next = withoutUnknownCooks(new Map([["k", s]]), [{ id: "me", name: "Én" }]);
    expect(next.get("k")!.entries).toEqual([place(1, { ingredients: OV }), place(2), leftover(null)]);
  });
});
