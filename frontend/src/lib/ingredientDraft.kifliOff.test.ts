// Spec: docs/milestones/04-kifli-switch/04-ingredients-without-kifli.md
import { describe, expect, it } from "vitest";
import type { KifliProduct } from "../api/types";
import { type IngredientDraft, fromDraft, ingredientError, ingredientsError, toDraft } from "./ingredientDraft";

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
  return { key: 1, name: "Joghurt", amount: "2", unit: "dl", source: "kifli", kifli_product: YOGHURT, ...over };
}

describe("ingredientError with Kifli off", () => {
  it("a linked ingredient with a cleared amount gets the neutral message", () => {
    expect(ingredientError(draft({ amount: "" }), false)).toBe("Joghurt: adj meg mennyiséget.");
    expect(ingredientError(draft({ amount: "   ", name: "  Joghurt " }), false)).toBe("Joghurt: adj meg mennyiséget.");
  });

  it("never mentions Kifli, whatever the draft", () => {
    const drafts = [
      draft({ amount: "" }),
      draft({ amount: "", unit: "" }),
      draft({ kifli_product: null }),
      draft({ amount: "", kifli_product: null }),
      draft({ amount: "0" }),
      draft({ unit: "" }),
      draft({ name: "" }),
    ];
    for (const d of drafts) expect(ingredientError(d, false) ?? "").not.toMatch(/kifli/i);
  });

  it("keeps the other rules and their order", () => {
    expect(ingredientError(draft(), false)).toBeNull();
    expect(ingredientError(draft({ name: " " }), false)).toBe("Minden hozzávalónak kell név.");
    expect(ingredientError(draft({ amount: "0" }), false)).toBe("Joghurt: a mennyiség legyen 0-nál nagyobb.");
    expect(ingredientError(draft({ unit: "" }), false)).toBe("Joghurt: válassz mértékegységet.");
    expect(ingredientError(draft({ source: "home", kifli_product: null, amount: "" }), false)).toBeNull();
  });

  it("without the flag, and with it on, the messages are as before", () => {
    for (const on of [undefined, true] as const) {
      const check = (d: IngredientDraft) => (on === undefined ? ingredientError(d) : ingredientError(d, on));
      expect(check(draft({ amount: "" }))).toBe("Joghurt: a Kifliről rendelt hozzávalóhoz mennyiség kell.");
      expect(check(draft({ kifli_product: null }))).toBe("Joghurt: válassz Kifli terméket.");
      expect(check(draft())).toBeNull();
    }
  });
});

describe("ingredientsError with Kifli off", () => {
  it("passes the flag to every row", () => {
    const list = [draft({ source: "home", kifli_product: null, name: "Só", amount: "" }), draft({ name: "Tejföl", amount: "" })];
    expect(ingredientsError(list, false)).toBe("Tejföl: adj meg mennyiséget.");
    expect(ingredientsError(list)).toBe("Tejföl: a Kifliről rendelt hozzávalóhoz mennyiség kell.");
    expect(ingredientsError(list, true)).toBe("Tejföl: a Kifliről rendelt hozzávalóhoz mennyiség kell.");
  });
});

describe("drafts keep the link (needs no change, pinned here)", () => {
  it("a linked ingredient with a new name and amount still goes out with its source and product", () => {
    const d = toDraft({ name: "Joghurt", amount: 2, unit: "dl", source: "kifli", kifli_product: YOGHURT });
    expect(fromDraft({ ...d, name: "Görög joghurt", amount: "3,5" })).toEqual({
      name: "Görög joghurt",
      amount: 3.5,
      unit: "dl",
      source: "kifli",
      kifli_product: YOGHURT,
    });
  });
});
