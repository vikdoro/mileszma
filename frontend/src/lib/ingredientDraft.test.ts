// Spec: docs/milestones/02-dishes-and-ingredients/05-responsive-dish-editor-layout.md
import { describe, expect, it } from "vitest";
import type { Ingredient, KifliProduct } from "../api/types";
import {
  UNITS,
  draftLabel,
  emptyDraft,
  fromDraft,
  ingredientError,
  ingredientsError,
  toDraft,
} from "./ingredientDraft";
import type { IngredientDraft } from "./ingredientDraft";

const YOGHURT: KifliProduct = {
  product_id: 75933,
  name: "Tarka görög joghurt",
  price: 515,
  image_url: null,
  description: null,
  textual_amount: "400 g",
  pack: { amount: 400, unit: "g" },
  in_stock: true,
};

function draft(over: Partial<IngredientDraft> = {}): IngredientDraft {
  return { key: 1, name: "Liszt", amount: "500", unit: "g", source: "home", kifli_product: null, ...over };
}

describe("UNITS", () => {
  it("lists the eight units in the editor's order", () => {
    expect(UNITS).toEqual(["g", "dkg", "kg", "ml", "cl", "dl", "l", "pcs"]);
  });
});

describe("emptyDraft", () => {
  it("is an unnamed home ingredient in grams with no amount", () => {
    const d = emptyDraft();
    expect(d).toMatchObject({ name: "", amount: "", unit: "g", source: "home", kifli_product: null });
    expect(typeof d.key).toBe("number");
  });

  it("gives every draft a key unlike the others, shared with toDraft", () => {
    const keys = [
      emptyDraft().key,
      emptyDraft().key,
      toDraft({ name: "Só", amount: null, unit: null, source: "home", kifli_product: null }).key,
      emptyDraft().key,
    ];
    expect(new Set(keys).size).toBe(4);
  });
});

describe("toDraft", () => {
  it("turns a stored amount into text and keeps the rest", () => {
    const i: Ingredient = { name: "Joghurt", amount: 1.5, unit: "dl", source: "kifli", kifli_product: YOGHURT };
    expect(toDraft(i)).toMatchObject({ name: "Joghurt", amount: "1.5", unit: "dl", source: "kifli", kifli_product: YOGHURT });
  });

  it("shows a missing amount and unit as empty text", () => {
    expect(toDraft({ name: "Só", amount: null, unit: null, source: "home", kifli_product: null })).toMatchObject({
      name: "Só",
      amount: "",
      unit: "",
      source: "home",
      kifli_product: null,
    });
  });
});

describe("fromDraft", () => {
  it("parses the amount, accepting a decimal comma", () => {
    expect(fromDraft(draft({ amount: "1,5", unit: "kg" }))).toEqual({
      name: "Liszt",
      amount: 1.5,
      unit: "kg",
      source: "home",
      kifli_product: null,
    });
  });

  it("sends no amount and no unit when the amount is blank", () => {
    expect(fromDraft(draft({ amount: "  ", unit: "g" }))).toMatchObject({ amount: null, unit: null });
  });

  it("sends no unit when none is chosen", () => {
    expect(fromDraft(draft({ amount: "2", unit: "" }))).toMatchObject({ amount: 2, unit: null });
  });

  it("keeps the product only for a Kifli ingredient", () => {
    expect(fromDraft(draft({ source: "kifli", kifli_product: YOGHURT })).kifli_product).toEqual(YOGHURT);
    expect(fromDraft(draft({ source: "home", kifli_product: YOGHURT })).kifli_product).toBeNull();
  });

  it("round-trips a stored ingredient unchanged", () => {
    const stored: Ingredient[] = [
      { name: "Liszt", amount: 500, unit: "g", source: "home", kifli_product: null },
      { name: "Joghurt", amount: 2.5, unit: "dl", source: "kifli", kifli_product: YOGHURT },
      { name: "Só", amount: null, unit: null, source: "home", kifli_product: null },
      { name: "Tojás", amount: 3, unit: "pcs", source: "home", kifli_product: null },
    ];
    expect(stored.map((i) => fromDraft(toDraft(i)))).toEqual(stored);
  });

  it("does not change the draft it is given", () => {
    const d = Object.freeze(draft({ amount: "1,5" }));
    fromDraft(d);
    expect(d.amount).toBe("1,5");
  });
});

describe("draftLabel", () => {
  it("is the trimmed name, or the numbered fallback when the name is blank", () => {
    expect(draftLabel(draft({ name: "  Liszt " }), 0)).toBe("Liszt");
    expect(draftLabel(draft({ name: "" }), 0)).toBe("1. hozzávaló");
    expect(draftLabel(draft({ name: "   " }), 2)).toBe("3. hozzávaló");
  });
});

describe("ingredientError", () => {
  it("accepts valid home and Kifli ingredients", () => {
    expect(ingredientError(draft())).toBeNull();
    expect(ingredientError(draft({ amount: "", unit: "" }))).toBeNull();
    expect(ingredientError(draft({ amount: "0,5", unit: "kg" }))).toBeNull();
    expect(ingredientError(draft({ source: "kifli", kifli_product: YOGHURT }))).toBeNull();
  });

  it("needs a name", () => {
    expect(ingredientError(draft({ name: "  " }))).toBe("Minden hozzávalónak kell név.");
  });

  it("needs an amount above zero, naming the trimmed ingredient", () => {
    expect(ingredientError(draft({ name: " Liszt ", amount: "0" }))).toBe("Liszt: a mennyiség legyen 0-nál nagyobb.");
    expect(ingredientError(draft({ amount: "-1" }))).toBe("Liszt: a mennyiség legyen 0-nál nagyobb.");
    expect(ingredientError(draft({ amount: "sok" }))).toBe("Liszt: a mennyiség legyen 0-nál nagyobb.");
  });

  it("needs a unit when there is an amount", () => {
    expect(ingredientError(draft({ amount: "2", unit: "" }))).toBe("Liszt: válassz mértékegységet.");
  });

  it("needs an amount and a product for a Kifli ingredient", () => {
    expect(ingredientError(draft({ source: "kifli", amount: "", kifli_product: YOGHURT }))).toBe(
      "Liszt: a Kifliről rendelt hozzávalóhoz mennyiség kell.",
    );
    expect(ingredientError(draft({ source: "kifli", kifli_product: null }))).toBe("Liszt: válassz Kifli terméket.");
  });

  it("reports the first problem in the rules' order", () => {
    expect(ingredientError(draft({ name: "", amount: "0" }))).toBe("Minden hozzávalónak kell név.");
    expect(ingredientError(draft({ source: "kifli", amount: "", kifli_product: null }))).toBe(
      "Liszt: a Kifliről rendelt hozzávalóhoz mennyiség kell.",
    );
  });
});

describe("ingredientsError", () => {
  it("is null for an empty or valid list and the first row's problem otherwise", () => {
    expect(ingredientsError([])).toBeNull();
    expect(ingredientsError([draft(), draft({ name: "Cukor" })])).toBeNull();
    expect(
      ingredientsError([draft(), draft({ name: "Cukor", amount: "0" }), draft({ name: "" })]),
    ).toBe("Cukor: a mennyiség legyen 0-nál nagyobb.");
  });
});
