// sameIngredients: docs/milestones/02-dishes-and-ingredients/11-override-indicator-and-reset.md
import { describe, expect, it } from "vitest";
import type { Ingredient, KifliProduct } from "../api/types";
import { sameIngredients } from "./ingredientDraft";

const MIZO: KifliProduct = {
  product_id: 12345,
  name: "Mizo tejföl 20%",
  price: 389,
  image_url: null,
  description: null,
  textual_amount: null,
  pack: { amount: 330, unit: "g" },
  in_stock: true,
};
const CHICKEN: Ingredient = { name: "Csirkemell", amount: 60, unit: "dkg", source: "home", kifli_product: null };
const SOUR_CREAM: Ingredient = { name: "Tejföl", amount: 2, unit: "dl", source: "kifli", kifli_product: MIZO };
const SALT: Ingredient = { name: "Só", amount: null, unit: null, source: "home", kifli_product: null };

describe("sameIngredients", () => {
  it("is true for equal lists, empty ones included, and for copies", () => {
    expect(sameIngredients([], [])).toBe(true);
    expect(sameIngredients([CHICKEN, SOUR_CREAM, SALT], [CHICKEN, SOUR_CREAM, SALT])).toBe(true);
    expect(sameIngredients([CHICKEN, SOUR_CREAM], JSON.parse(JSON.stringify([CHICKEN, SOUR_CREAM])))).toBe(true);
  });

  it("is order- and length-sensitive", () => {
    expect(sameIngredients([CHICKEN, SOUR_CREAM], [SOUR_CREAM, CHICKEN])).toBe(false);
    expect(sameIngredients([CHICKEN], [CHICKEN, SALT])).toBe(false);
    expect(sameIngredients([CHICKEN], [])).toBe(false);
  });

  it("compares name (trimmed), amount, unit and source", () => {
    expect(sameIngredients([CHICKEN], [{ ...CHICKEN, name: "  Csirkemell " }])).toBe(true);
    expect(sameIngredients([CHICKEN], [{ ...CHICKEN, name: "csirkemell" }])).toBe(false);
    expect(sameIngredients([CHICKEN], [{ ...CHICKEN, amount: 40 }])).toBe(false);
    expect(sameIngredients([CHICKEN], [{ ...CHICKEN, unit: "g" }])).toBe(false);
    expect(sameIngredients([SALT], [{ ...SALT, amount: 1, unit: "pcs" }])).toBe(false);
    expect(sameIngredients([SOUR_CREAM], [{ ...SOUR_CREAM, source: "home", kifli_product: null }])).toBe(false);
  });

  it("compares a Kifli ingredient's product snapshot by value, ignoring key order", () => {
    const reordered = Object.fromEntries(Object.entries(MIZO).reverse()) as unknown as KifliProduct;
    expect(sameIngredients([SOUR_CREAM], [{ ...SOUR_CREAM, kifli_product: reordered }])).toBe(true);
    expect(sameIngredients([SOUR_CREAM], [{ ...SOUR_CREAM, kifli_product: { ...MIZO, product_id: 75111 } }])).toBe(false);
    expect(sameIngredients([SOUR_CREAM], [{ ...SOUR_CREAM, kifli_product: { ...MIZO, price: 459 } }])).toBe(false);
    expect(sameIngredients([SOUR_CREAM], [{ ...SOUR_CREAM, kifli_product: { ...MIZO, pack: { amount: 500, unit: "g" } } }])).toBe(false);
    expect(sameIngredients([SOUR_CREAM], [{ ...SOUR_CREAM, kifli_product: null }])).toBe(false);
  });

  it("ignores the product of a home ingredient (the backend drops it)", () => {
    expect(sameIngredients([CHICKEN], [{ ...CHICKEN, kifli_product: MIZO }])).toBe(true);
  });

  it("does not change its arguments", () => {
    const a = [CHICKEN, SOUR_CREAM];
    const b = JSON.parse(JSON.stringify(a));
    sameIngredients(a, b);
    expect(a).toEqual([CHICKEN, SOUR_CREAM]);
    expect(b).toEqual([CHICKEN, SOUR_CREAM]);
  });
});
