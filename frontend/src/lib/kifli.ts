export const KIFLI_BASE = "https://www.kifli.hu";

export function kifliProductUrl(productId: number): string {
  return `${KIFLI_BASE}/${productId}`;
}
