import type { KifliProduct } from "../api/types";
import { formatQuantity } from "./format";

export const KIFLI_BASE = "https://www.kifli.hu";

export function kifliProductUrl(productId: number): string {
  return `${KIFLI_BASE}/${productId}`;
}

export function packLabel(p: Pick<KifliProduct, "textual_amount" | "pack">): string | null {
  const text = p.textual_amount?.trim();
  if (text) return text;
  return p.pack ? formatQuantity(p.pack.amount, p.pack.unit) : null;
}
