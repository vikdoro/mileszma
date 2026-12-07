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

// With Kifli off no message mentions it, and a missing product isn't reported: the row offers no way to pick one.
// docs/milestones/04-kifli-switch/04-ingredients-without-kifli.md
export function ingredientError(d: IngredientDraft, kifli = true): string | null {
  const name = d.name.trim();
  if (!name) return "Minden hozzávalónak kell név.";
  const amount = fromDraft(d).amount;
  if (amount !== null && !(amount > 0)) return `${name}: a mennyiség legyen 0-nál nagyobb.`;
  if (amount !== null && !d.unit) return `${name}: válassz mértékegységet.`;
  if (d.source === "kifli" && amount === null) {
    return kifli ? `${name}: a Kifliről rendelt hozzávalóhoz mennyiség kell.` : `${name}: adj meg mennyiséget.`;
  }
  if (kifli && d.source === "kifli" && !d.kifli_product) return `${name}: válassz Kifli terméket.`;
  return null;
}

export function ingredientsError(list: IngredientDraft[], kifli = true): string | null {
  for (const d of list) {
    const problem = ingredientError(d, kifli);
    if (problem) return problem;
  }
  return null;
}

function jsonEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => Object.hasOwn(b, k) && jsonEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

// Feature 11 (M2): is an edited override list the same as the one the editor opened with?
// docs/milestones/02-dishes-and-ingredients/11-override-indicator-and-reset.md
export function sameIngredients(a: Ingredient[], b: Ingredient[]): boolean {
  return (
    a.length === b.length &&
    a.every((x, i) => {
      const y = b[i];
      return (
        x.name.trim() === y.name.trim() &&
        x.amount === y.amount &&
        x.unit === y.unit &&
        x.source === y.source &&
        (x.source !== "kifli" || jsonEqual(x.kifli_product, y.kifli_product))
      );
    })
  );
}
