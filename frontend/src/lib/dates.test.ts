// Spec: docs/milestones/01-meal-planner/08-plan-view-and-date-range.md
import { describe, expect, it } from "vitest";
import {
  MAX_DAYS,
  PRESETS,
  addDays,
  dayInfo,
  defaultRange,
  diffDays,
  fromToday,
  rangeDays,
  rangeLength,
  todayIso,
  withEnd,
  withPreset,
  withStart,
} from "./dates";

describe("date helpers", () => {
  it("todayIso returns the local calendar date, zero-padded", () => {
    expect(todayIso(new Date(2030, 2, 6, 23, 59))).toBe("2030-03-06");
    expect(todayIso(new Date(2030, 0, 1, 0, 1))).toBe("2030-01-01");
  });

  it("addDays crosses month and year ends and goes backwards", () => {
    expect(addDays("2030-02-28", 1)).toBe("2030-03-01");
    expect(addDays("2030-12-31", 1)).toBe("2031-01-01");
    expect(addDays("2030-03-01", -1)).toBe("2030-02-28");
    expect(addDays("2032-02-28", 1)).toBe("2032-02-29");
    expect(addDays("2030-03-06", 0)).toBe("2030-03-06");
  });

  it("addDays is not shifted by daylight saving changes", () => {
    expect(addDays("2030-03-30", 1)).toBe("2030-03-31");
    expect(addDays("2030-03-31", 1)).toBe("2030-04-01");
    expect(addDays("2030-10-27", 1)).toBe("2030-10-28");
  });

  it("diffDays counts whole days, negative for earlier", () => {
    expect(diffDays("2030-03-06", "2030-03-06")).toBe(0);
    expect(diffDays("2030-03-06", "2030-03-20")).toBe(14);
    expect(diffDays("2030-03-06", "2030-03-04")).toBe(-2);
    expect(diffDays("2030-03-25", "2030-04-05")).toBe(11);
  });

  it("rangeDays and rangeLength are inclusive", () => {
    const r = { start: "2030-02-27", end: "2030-03-02" };
    expect(rangeDays(r)).toEqual(["2030-02-27", "2030-02-28", "2030-03-01", "2030-03-02"]);
    expect(rangeLength(r)).toBe(4);
    expect(rangeDays({ start: "2030-03-06", end: "2030-03-06" })).toEqual(["2030-03-06"]);
  });

  it("exposes the presets and the maximum length", () => {
    expect([...PRESETS]).toEqual([3, 5, 7, 14]);
    expect(MAX_DAYS).toBe(31);
  });

  it("defaultRange is five days from today", () => {
    expect(defaultRange("2030-03-06")).toEqual({ start: "2030-03-06", end: "2030-03-10" });
  });

  it("withPreset keeps the start and sets the length", () => {
    expect(withPreset({ start: "2030-03-04", end: "2030-03-08" }, 14)).toEqual({ start: "2030-03-04", end: "2030-03-17" });
    expect(withPreset({ start: "2030-03-04", end: "2030-03-17" }, 3)).toEqual({ start: "2030-03-04", end: "2030-03-06" });
  });

  it("withStart moves the window and keeps the length, past dates allowed", () => {
    expect(withStart({ start: "2030-03-06", end: "2030-03-10" }, "2030-02-27")).toEqual({ start: "2030-02-27", end: "2030-03-03" });
    expect(withStart({ start: "2030-03-06", end: "2030-03-19" }, "2030-03-20")).toEqual({ start: "2030-03-20", end: "2030-04-02" });
  });

  it("withEnd sets the end", () => {
    expect(withEnd({ start: "2030-03-06", end: "2030-03-10" }, "2030-03-14")).toEqual({ start: "2030-03-06", end: "2030-03-14" });
  });

  it("withEnd before the start gives a one-day range", () => {
    expect(withEnd({ start: "2030-03-06", end: "2030-03-10" }, "2030-03-01")).toEqual({ start: "2030-03-06", end: "2030-03-06" });
  });

  it("withEnd clamps the range to 31 days", () => {
    expect(withEnd({ start: "2030-03-06", end: "2030-03-10" }, "2030-06-01")).toEqual({ start: "2030-03-06", end: "2030-04-05" });
    expect(withEnd({ start: "2030-03-06", end: "2030-03-10" }, "2030-04-05")).toEqual({ start: "2030-03-06", end: "2030-04-05" });
  });

  it("fromToday starts at today and keeps the length", () => {
    expect(fromToday({ start: "2030-02-20", end: "2030-03-05" }, "2030-03-06")).toEqual({ start: "2030-03-06", end: "2030-03-19" });
  });

  it("dayInfo labels today as Ma", () => {
    expect(dayInfo("2030-03-06", "2030-03-06")).toEqual({
      date: "2030-03-06",
      weekday: "szerda",
      monthDay: "márc. 6.",
      rel: "Ma",
      title: "Ma · szerda",
      isToday: true,
      isWeekend: false,
    });
  });

  it("dayInfo labels tomorrow Holnap and yesterday Tegnap", () => {
    const tomorrow = dayInfo("2030-03-07", "2030-03-06");
    expect(tomorrow.rel).toBe("Holnap");
    expect(tomorrow.title).toBe("Holnap · csütörtök");
    expect(tomorrow.isToday).toBe(false);
    const yesterday = dayInfo("2030-03-05", "2030-03-06");
    expect(yesterday.rel).toBe("Tegnap");
    expect(yesterday.title).toBe("Tegnap · kedd");
  });

  it("dayInfo has no label for other days, with the Hungarian month abbreviation", () => {
    const info = dayInfo("2030-02-28", "2030-03-06");
    expect(info.rel).toBeNull();
    expect(info.title).toBe("csütörtök");
    expect(info.monthDay).toBe("febr. 28.");
    expect(dayInfo("2030-03-04", "2030-03-06").title).toBe("hétfő");
  });

  it("dayInfo marks Saturday and Sunday as weekend", () => {
    expect(dayInfo("2030-03-09", "2030-03-06").isWeekend).toBe(true);
    expect(dayInfo("2030-03-09", "2030-03-06").weekday).toBe("szombat");
    expect(dayInfo("2030-03-10", "2030-03-06").isWeekend).toBe(true);
    expect(dayInfo("2030-03-08", "2030-03-06").isWeekend).toBe(false);
  });
});
