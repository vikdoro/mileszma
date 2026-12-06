// Spec: docs/milestones/02-dishes-and-ingredients/06-linking-kifli-products-in-the-editor.md
import { describe, expect, it } from "vitest";
import { packLabel } from "./kifli";

describe("packLabel", () => {
  it("uses Kifli's own pack text when there is one", () => {
    expect(packLabel({ textual_amount: "400 g", pack: { amount: 400, unit: "g" } })).toBe("400 g");
    expect(packLabel({ textual_amount: "3 x 100 g", pack: { amount: 300, unit: "g" } })).toBe("3 x 100 g");
    expect(packLabel({ textual_amount: " 1 l ", pack: null })).toBe("1 l");
  });

  it("falls back to the parsed pack, formatted in Hungarian", () => {
    expect(packLabel({ textual_amount: null, pack: { amount: 330, unit: "g" } })).toBe("330 g");
    expect(packLabel({ textual_amount: null, pack: { amount: 1500, unit: "g" } })).toBe("1,5 kg");
    expect(packLabel({ textual_amount: null, pack: { amount: 1000, unit: "ml" } })).toBe("1 l");
    expect(packLabel({ textual_amount: null, pack: { amount: 6, unit: "pcs" } })).toBe("6 db");
  });

  it("treats a blank pack text as missing", () => {
    expect(packLabel({ textual_amount: "  ", pack: { amount: 250, unit: "ml" } })).toBe("250 ml");
    expect(packLabel({ textual_amount: "", pack: null })).toBeNull();
  });

  it("gives null when neither is known", () => {
    expect(packLabel({ textual_amount: null, pack: null })).toBeNull();
  });
});
