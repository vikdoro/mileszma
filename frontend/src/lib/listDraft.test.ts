// Spec: docs/milestones/01-meal-planner/15-team-setting-ui.md
import { describe, expect, it } from "vitest";
import { ApiError } from "../api/client";
import {
  addItem,
  blockedItems,
  blockedText,
  draftFrom,
  hasEmptyName,
  moveItem,
  removeItem,
  removedAny,
  restoreBlocked,
  toBody,
} from "./listDraft";
import type { DraftItem } from "./listDraft";

const TEAM = [
  { id: "me", name: "Én" },
  { id: "p_anna", name: "Anna" },
  { id: "p_bela", name: "Béla" },
];
const ids = (d: DraftItem[]) => d.map((m) => m.id);

describe("draftFrom / addItem", () => {
  it("copies the items in order keyed by id, and appends empty new items with unique keys", () => {
    const d = draftFrom(TEAM.slice(0, 2));
    expect(d).toEqual([
      { key: "me", id: "me", name: "Én" },
      { key: "p_anna", id: "p_anna", name: "Anna" },
    ]);
    const twice = addItem(addItem(d));
    expect(twice).toHaveLength(4);
    expect(twice[2]).toMatchObject({ id: null, name: "" });
    expect(twice[3]).toMatchObject({ id: null, name: "" });
    expect(new Set(twice.map((m) => m.key)).size).toBe(4);
    expect(d).toHaveLength(2); // not mutated
  });
});

describe("removeItem / moveItem", () => {
  it("removes and swaps without touching the input, and a move past an end is a no-op", () => {
    const d = draftFrom(TEAM);
    expect(ids(removeItem(d, 0))).toEqual(["p_anna", "p_bela"]);
    expect(ids(moveItem(d, 1, -1))).toEqual(["p_anna", "me", "p_bela"]);
    expect(ids(moveItem(d, 1, 1))).toEqual(["me", "p_bela", "p_anna"]);
    expect(ids(moveItem(d, 0, -1))).toEqual(ids(d));
    expect(ids(moveItem(d, 2, 1))).toEqual(ids(d));
    expect(ids(d)).toEqual(["me", "p_anna", "p_bela"]);
  });
});

describe("toBody / hasEmptyName", () => {
  it("sends ids (null for new) with trimmed names, and flags empty or blank names", () => {
    const d: DraftItem[] = [
      { key: "me", id: "me", name: " Én " },
      { key: "new-1", id: null, name: "Anna  " },
    ];
    expect(toBody(d)).toEqual([
      { id: "me", name: "Én" },
      { id: null, name: "Anna" },
    ]);
    expect(hasEmptyName(d)).toBe(false);
    expect(hasEmptyName(addItem(d))).toBe(true);
    expect(hasEmptyName([{ key: "me", id: "me", name: "  " }])).toBe(true);
  });
});

describe("blockedItems", () => {
  const items = [{ id: "p_anna", name: "Anna", dates: ["2030-03-06", "2030-03-09"] }];

  it("reads the items of a 409 with the asked code only", () => {
    expect(blockedItems(new ApiError(409, { code: "cook_in_use", items }), "cook_in_use")).toEqual(items);
    expect(blockedItems(new ApiError(409, { code: "meal_in_use", items }), "meal_in_use")).toEqual(items);
    expect(blockedItems(new ApiError(409, { code: "meal_in_use", items }), "cook_in_use")).toBeNull();
  });

  it("is null for any other error", () => {
    expect(blockedItems(new ApiError(409, "conflict"), "cook_in_use")).toBeNull();
    expect(blockedItems(new ApiError(422, "unknown_id"), "cook_in_use")).toBeNull();
    expect(blockedItems(new ApiError(500, "Internal Server Error"), "cook_in_use")).toBeNull();
    expect(blockedItems(new TypeError("Failed to fetch"), "cook_in_use")).toBeNull();
  });
});

describe("restoreBlocked", () => {
  it("puts a removed, blocked person back at their original index with the stored name", () => {
    // Removed Anna and renamed Én.
    const draft: DraftItem[] = [
      { key: "me", id: "me", name: "Én magam" },
      { key: "p_bela", id: "p_bela", name: "Béla" },
    ];
    const out = restoreBlocked(draft, TEAM, [{ id: "p_anna", name: "Anna", dates: ["2030-03-06"] }]);
    expect(out).toEqual([
      { key: "me", id: "me", name: "Én magam" },
      { key: "p_anna", id: "p_anna", name: "Anna" },
      { key: "p_bela", id: "p_bela", name: "Béla" },
    ]);
    expect(draft).toHaveLength(2); // not mutated
  });
});

describe("blockedText", () => {
  it("puts the prefix before at most three dates and counts the rest", () => {
    expect(blockedText("Nem törölhető, mert ő főz", ["2030-03-06", "2030-03-09"])).toBe("Nem törölhető, mert ő főz: márc. 6., márc. 9.");
    expect(blockedText("Nem törölhető, mert ő főz", ["2030-03-06", "2030-03-07", "2030-03-08", "2030-12-24"])).toBe(
      "Nem törölhető, mert ő főz: márc. 6., márc. 7., márc. 8. és még 1 napon.",
    );
  });
});

describe("removedAny", () => {
  it("is true only when an id of the old list is missing from the new one", () => {
    expect(removedAny(TEAM, [TEAM[2], TEAM[0], TEAM[1], { id: "p_cili", name: "Cili" }])).toBe(false);
    expect(removedAny(TEAM, [TEAM[0], TEAM[2]])).toBe(true);
  });
});
