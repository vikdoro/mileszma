// Spec: docs/milestones/03-kifli-order/06-shopping-page-for-a-range.md
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, api } from "./client";

const PLAN = {
  lines: [],
  home_items: [],
  total_cost: 0,
  dishes_without_ingredients: [{ dish_id: 5, title: "Rakott krumpli", dates: ["2030-03-07"] }],
  skipped_ordered: [{ dish_id: 3, title: "Tzatziki", date: "2030-03-06", meal: "ebed" }],
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("api.planRange", () => {
  it("posts the request as JSON to /api/shopping/range/plan and returns the plan", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(PLAN), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    const req = { start: "2030-03-06", end: "2030-03-10", pack_overrides: {}, include_ordered: true, refresh: true };
    await expect(api.planRange(req)).resolves.toEqual(PLAN);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/shopping/range/plan");
    expect(init.method).toBe("POST");
    expect(new Headers(init.headers).get("Content-Type")).toBe("application/json");
    expect(JSON.parse(String(init.body))).toEqual(req);
  });

  it("rejects with ApiError on a failed response", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ detail: "bad_range" }), { status: 422 })));
    const err = await api.planRange({ start: "2030-03-10", end: "2030-03-06", pack_overrides: {}, include_ordered: false, refresh: true }).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(422);
    expect(err.detail).toBe("bad_range");
  });
});
