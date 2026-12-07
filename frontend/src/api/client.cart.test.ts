// Spec: docs/milestones/03-kifli-order/09-add-to-cart-and-checkout-link.md
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, api, isKifliNotConnected } from "./client";
import type { RangeCartRequest, RangeCartResult } from "./types";

const RESULT: RangeCartResult = {
  plan: { lines: [], home_items: [], total_cost: 0, dishes_without_ingredients: [], skipped_ordered: [] },
  added: [{ product_id: 75933, packs: 3 }],
  checkout_url: null,
  marked_ordered: [{ dish_id: 3, title: "Tzatziki", date: "2030-03-08", meal: "ebed" }],
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("api.rangeCart", () => {
  it("posts exactly the four request keys as JSON to /api/shopping/range/cart and returns the result", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(RESULT), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    const req: RangeCartRequest = { start: "2030-03-08", end: "2030-03-12", pack_overrides: { 75933: 3 }, include_ordered: false };
    await expect(api.rangeCart(req)).resolves.toEqual(RESULT);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/shopping/range/cart");
    expect(init.method).toBe("POST");
    expect(new Headers(init.headers).get("Content-Type")).toBe("application/json");
    expect(JSON.parse(String(init.body))).toEqual({ start: "2030-03-08", end: "2030-03-12", pack_overrides: { "75933": 3 }, include_ordered: false });
  });

  it("rejects with an ApiError that isKifliNotConnected recognises on 409", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ detail: "kifli_not_connected" }), { status: 409 })));
    const err = await api.rangeCart({ start: "2030-03-08", end: "2030-03-12", pack_overrides: {}, include_ordered: false }).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(isKifliNotConnected(err)).toBe(true);
  });

  it("rejects with ApiError 400 nothing_to_order", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ detail: "nothing_to_order" }), { status: 400 })));
    const err = await api.rangeCart({ start: "2030-03-08", end: "2030-03-12", pack_overrides: {}, include_ordered: true }).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(400);
    expect(err.detail).toBe("nothing_to_order");
  });
});
