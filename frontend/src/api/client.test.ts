import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, api, errorMessage, isKifliNotConnected } from "./client";

describe("errorMessage", () => {
  it.each([
    [new ApiError(409, "kifli_not_connected"), "A Kifli nincs csatlakoztatva. Csatlakoztasd az Ételek oldalon."],
    [new ApiError(400, "nothing_to_order"), "Nincs mit rendelni: minden tételnél 0 csomag van."],
    [new ApiError(422, [{ msg: "bad" }]),
      "Néhány mező hibás. Ellenőrizd a neveket, a mennyiségeket és a mértékegységeket."],
    [new ApiError(404, "recipe_not_found"), "Nem található."],
    [new ApiError(500, "Internal Server Error"), "A kérés nem sikerült (500)."],
    [new TypeError("Failed to fetch"), "A szerver nem érhető el."],
    [new Error("valami más"), "valami más"],
    ["oops", "oops"],
  ])("%s", (err, expected) => {
    expect(errorMessage(err)).toBe(expected);
  });
});

describe("api.getMeals", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reads the meals setting with GET /api/settings/meals", async () => {
    const meals = [{ id: "reggeli", name: "Reggeli" }, { id: "m_1a2b3c4d", name: "Éjféli nasi" }];
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify(meals), { status: 200, headers: { "Content-Type": "application/json" } }),
    );
    vi.stubGlobal("fetch", fetchMock);
    await expect(api.getMeals()).resolves.toEqual(meals);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit | undefined];
    expect(url).toBe("/api/settings/meals");
    expect(init?.method ?? "GET").toBe("GET");
  });
});

// Spec: docs/milestones/02-dishes-and-ingredients/04-kifli-connection-state.md
describe("isKifliNotConnected", () => {
  it.each([
    ["409 kifli_not_connected", new ApiError(409, "kifli_not_connected"), true],
    ["409 with another detail", new ApiError(409, "recipe_in_use"), false],
    ["another status with the same detail", new ApiError(500, "kifli_not_connected"), false],
    ["a plain Error with that message", new Error("kifli_not_connected"), false],
    ["a failed fetch", new TypeError("Failed to fetch"), false],
    ["undefined", undefined, false],
  ])("%s", (_name, err, expected) => {
    expect(isKifliNotConnected(err)).toBe(expected);
  });
});
