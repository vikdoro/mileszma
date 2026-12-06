import { describe, expect, it } from "vitest";
import { KIFLI_BASE, kifliProductUrl } from "./kifli";

describe("kifliProductUrl", () => {
  it("points at the Hungarian product page", () => {
    expect(KIFLI_BASE).toBe("https://www.kifli.hu");
    expect(kifliProductUrl(75933)).toBe("https://www.kifli.hu/75933");
  });
});
