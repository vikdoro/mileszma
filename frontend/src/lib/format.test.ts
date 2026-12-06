import { describe, expect, it } from "vitest";
import { formatHuf, formatQuantity, unitLabel } from "./format";

describe("formatQuantity", () => {
  it.each([
    [300, "g", "300 g"],
    [12.5, "g", "12,5 g"],
    [12.04, "g", "12 g"],
    [999, "g", "999 g"],
    [1000, "g", "1 kg"],
    [1500, "g", "1,5 kg"],
    [1234, "g", "1,23 kg"],
    [250, "ml", "250 ml"],
    [1200, "ml", "1,2 l"],
    [2000, "ml", "2 l"],
    [3, "pcs", "3 db"],
    [1500, "pcs", "1500 db"],
  ] as const)("%s %s → %s", (amount, unit, expected) => {
    expect(formatQuantity(amount, unit)).toBe(expected);
  });
});

describe("formatHuf", () => {
  it.each([
    [1215, "1 215 Ft"],
    [515, "515 Ft"],
    [0, "0 Ft"],
    [287.6, "288 Ft"],
    [1234567, "1 234 567 Ft"],
  ])("%s → %s", (n, expected) => {
    expect(formatHuf(n)).toBe(expected);
  });
});

describe("unitLabel", () => {
  it.each([
    ["g", "g"],
    ["dkg", "dkg"],
    ["kg", "kg"],
    ["ml", "ml"],
    ["cl", "cl"],
    ["dl", "dl"],
    ["l", "l"],
    ["pcs", "db"],
  ] as const)("%s → %s", (unit, expected) => {
    expect(unitLabel(unit)).toBe(expected);
  });
});
