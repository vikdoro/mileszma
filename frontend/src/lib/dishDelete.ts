// Reading a 409 dish_in_use from DELETE /api/recipes/{id} and wording it.
// Spec: docs/milestones/02-dishes-and-ingredients/08-deleting-a-dish-in-the-ui.md
import { ApiError } from "../api/client";
import { blockedText } from "./listDraft";

export function dishInUseDates(err: unknown): string[] | null {
  if (!(err instanceof ApiError) || err.status !== 409) return null;
  const detail = err.detail;
  if (typeof detail !== "object" || detail === null) return null;
  const { code, items } = detail as { code?: unknown; items?: unknown };
  if (code !== "dish_in_use" || !Array.isArray(items) || items.length === 0) return null;
  const first: unknown = items[0];
  if (typeof first !== "object" || first === null) return null;
  const dates = (first as { dates?: unknown }).dates;
  if (!Array.isArray(dates) || dates.length === 0 || !dates.every((d) => typeof d === "string")) return null;
  return dates as string[];
}

export function dishInUseText(dates: string[]): string {
  return `${blockedText("Nem törölhető, mert be van tervezve", dates)} Előbb vedd ki a tervből.`;
}
