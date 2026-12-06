import { describe, expect, it } from "vitest";
import { ApiError, errorMessage } from "./client";

describe("errorMessage", () => {
  it.each([
    [new ApiError(409, "kifli_not_connected"), "A Kifli nincs csatlakoztatva. Csatlakoztasd a receptek oldalon."],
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
