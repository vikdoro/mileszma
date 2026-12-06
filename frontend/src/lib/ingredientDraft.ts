// Ingredient drafts for the dish editor (and, later, the per-placement override editor).
// Spec: docs/milestones/02-dishes-and-ingredients/05-responsive-dish-editor-layout.md
import type { Ingredient, KifliProduct, Unit } from "../api/types";

export const UNITS: Unit[] = ["g", "dkg", "kg", "ml", "cl", "dl", "l", "pcs"];

export interface IngredientDraft {
  key: number;
  name: string;
  amount: string;
  unit: Unit | "";
  source: Ingredient["source"];
  kifli_product: KifliProduct | null;
}

let nextKey = 1;

export function toDraft(i: Ingredient): IngredientDraft {
  return {
    key: nextKey++,
    name: i.name,
    amount: i.amount === null ? "" : String(i.amount),
    unit: i.unit ?? "",
    source: i.source,
    kifli_product: i.kifli_product,
  };
}

export function emptyDraft(): IngredientDraft {
  return { key: nextKey++, name: "", amount: "", unit: "g", source: "home", kifli_product: null };
}

export function fromDraft(d: IngredientDraft): Ingredient {
  const amount = d.amount.trim() === "" ? null : Number(d.amount.replace(",", "."));
  return {
    name: d.name,
    amount,
    unit: amount === null ? null : d.unit || null,
    source: d.source,
    kifli_product: d.source === "kifli" ? d.kifli_product : null,
  };
}

export function draftLabel(d: IngredientDraft, index: number): string {
  return d.name.trim() || `${index + 1}. hozzávaló`;
}

export function ingredientError(d: IngredientDraft): string | null {
  const name = d.name.trim();
  if (!name) return "Minden hozzávalónak kell név.";
  const amount = fromDraft(d).amount;
  if (amount !== null && !(amount > 0)) return `${name}: a mennyiség legyen 0-nál nagyobb.`;
  if (amount !== null && !d.unit) return `${name}: válassz mértékegységet.`;
  if (d.source === "kifli" && amount === null) return `${name}: a Kifliről rendelt hozzávalóhoz mennyiség kell.`;
  if (d.source === "kifli" && !d.kifli_product) return `${name}: válassz Kifli terméket.`;
  return null;
}

export function ingredientsError(list: IngredientDraft[]): string | null {
  for (const d of list) {
    const problem = ingredientError(d);
    if (problem) return problem;
  }
  return null;
}
