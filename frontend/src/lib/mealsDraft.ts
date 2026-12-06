// Draft list for the meals sheet: the meals wording over the generic lib/listDraft.ts.
// Spec: docs/milestones/01-meal-planner/14-meals-setting-ui.md
import type { BlockedItem, DraftItem } from "./listDraft";
import { addItem, blockedItems, blockedText as listBlockedText, draftFrom, hasEmptyName, moveItem, removeItem, restoreBlocked, toBody } from "./listDraft";

export type DraftMeal = DraftItem;
export type BlockedMeal = BlockedItem;

export const NAME_REQUIRED = "Minden étkezésnek kell név.";

export { draftFrom, restoreBlocked, toBody };
export const addMeal = addItem;
export const removeMeal = removeItem;
export const moveMeal = moveItem;

export const draftError = (draft: DraftMeal[]): string | null => (hasEmptyName(draft) ? NAME_REQUIRED : null);
export const blockedMeals = (err: unknown): BlockedMeal[] | null => blockedItems(err, "meal_in_use");
export const blockedText = (dates: string[]): string => listBlockedText("Nem törölhető, mert be van tervezve", dates);
