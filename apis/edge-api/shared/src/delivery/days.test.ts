import { describe, expect, it } from "vitest";

import {
  choosableDays, cutoffAt, DAY_SEARCH_HORIZON, dayIsFull, firstCandidate, isoWeekday, judgeDay, nextDeliveryDay,
  staffDayRange, type DayInputs, type DaySettings, type WarehouseDays,
} from "./days";
import { melbourne, wallClock } from "./test-clock";

/** F1, worked by hand. Thu 17 Dec 2026 on Effy's clock; cut-off 11:00; Sunday closed; 80 orders a day; 7 days ahead. */
const settings = (over: Partial<DaySettings> = {}): DaySettings => ({
  cutoffHour: 11, cutoffMinute: 0, dailyOrderLimit: 80, daysAhead: 7, closedWeekdays: new Set([7]), ...over,
});
const inputs = (over: Partial<DayInputs> & { s?: Partial<DaySettings> } = {}): DayInputs => ({
  settings: settings(over.s),
  closedDates: over.closedDates ?? new Set(),
  warehouses: over.warehouses ?? [],
  load: over.load ?? new Map(),
});
const warehouse = (over: Partial<WarehouseDays> = {}): WarehouseDays => ({ closedDays: new Set(), pauses: [], ...over });
const thu = (h: number, m = 0) => melbourne(2026, 12, 17, h, m);

describe("F1 - the next delivery day (SC-001)", () => {
  it.each([
    [10, 59, "2026-12-17"], // before the cut-off: today
    [11, 0, "2026-12-18"], //  at the cut-off: tomorrow
    [11, 1, "2026-12-18"],
    [0, 0, "2026-12-17"], //   midnight starts a new day
    [23, 59, "2026-12-18"],
  ])("Thu %s:%s → %s", (h, m, want) => {
    expect(nextDeliveryDay(thu(h, m), inputs())).toBe(want);
  });

  it("a closed weekday is skipped (Sat after the cut-off → Mon)", () => {
    expect(nextDeliveryDay(melbourne(2026, 12, 19, 12), inputs())).toBe("2026-12-21");
  });

  it("a closed date is skipped", () => {
    expect(nextDeliveryDay(thu(12), inputs({ closedDates: new Set(["2026-12-18"]) }))).toBe("2026-12-19");
  });

  it("a warehouse's own closed day skips the day for a basket with its products", () => {
    expect(nextDeliveryDay(thu(12), inputs({ warehouses: [warehouse(), warehouse({ closedDays: new Set(["2026-12-18"]) })] }))).toBe("2026-12-19");
  });

  it("a pause covering any part of a day closes the day; one that starts tomorrow leaves today open", () => {
    const tomorrowMorning = { from: melbourne(2026, 12, 18, 9), until: melbourne(2026, 12, 18, 17) };
    expect(nextDeliveryDay(thu(10), inputs({ warehouses: [warehouse({ pauses: [tomorrowMorning] })] }))).toBe("2026-12-17");
    expect(nextDeliveryDay(thu(12), inputs({ warehouses: [warehouse({ pauses: [tomorrowMorning] })] }))).toBe("2026-12-19");
    // Ending exactly at the start of a day leaves that day open.
    const toMidnight = { from: thu(12), until: melbourne(2026, 12, 19, 0) };
    expect(nextDeliveryDay(thu(12), inputs({ warehouses: [warehouse({ pauses: [toMidnight] })] }))).toBe("2026-12-19");
  });

  it("a full day is skipped; a closed day is closed, never full", () => {
    const load = new Map([["2026-12-18", 80], ["2026-12-19", 79]]);
    expect(nextDeliveryDay(thu(12), inputs({ load }))).toBe("2026-12-19");
    expect(judgeDay("2026-12-18", inputs({ load }))).toBe("full");
    expect(judgeDay("2026-12-20", inputs({ load: new Map([["2026-12-20", 999]]) }))).toBe("closed");
  });

  it("nothing open within the horizon is null, never a guess", () => {
    expect(nextDeliveryDay(thu(9), inputs({ s: { closedWeekdays: new Set([1, 2, 3, 4, 5, 6, 7]) } }))).toBeNull();
    const all = new Set(Array.from({ length: DAY_SEARCH_HORIZON + 1 }, (_, i) => new Date(Date.UTC(2026, 11, 17 + i)).toISOString().slice(0, 10)));
    expect(nextDeliveryDay(thu(9), inputs({ closedDates: all }))).toBeNull();
  });

  it("both daylight-saving Sundays keep the cut-off at 11:00 on the wall clock", () => {
    const open = inputs({ s: { closedWeekdays: new Set() } });
    // Clocks forward (Sun 4 Oct 2026) and back (Sun 5 Apr 2026).
    for (const [y, m, d] of [[2026, 10, 4], [2026, 4, 5]] as const) {
      const iso = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      expect(wallClock(cutoffAt(iso, open.settings))).toMatchObject({ hour: 11, minute: 0 });
      expect(nextDeliveryDay(melbourne(y, m, d, 10, 59), open)).toBe(iso);
      expect(nextDeliveryDay(melbourne(y, m, d, 11, 0), open)).not.toBe(iso);
    }
  });

  it("the first candidate is today before the cut-off, else tomorrow - before any skipping", () => {
    expect(firstCandidate(thu(10), settings())).toBe("2026-12-17");
    expect(firstCandidate(thu(11), settings())).toBe("2026-12-18");
    expect(isoWeekday("2026-12-20")).toBe(7);
    expect(isoWeekday("2026-12-21")).toBe(1);
  });
});

describe("choosable days", () => {
  it("are the open, not-full days from the next day to today + days ahead", () => {
    const load = new Map([["2026-12-22", 80]]);
    // Thu after the cut-off: Fri 18, Sat 19, (Sun closed), Mon 21, (Tue full), Wed 23, Thu 24.
    expect(choosableDays(thu(12), inputs({ load }))).toEqual(["2026-12-18", "2026-12-19", "2026-12-21", "2026-12-23", "2026-12-24"]);
  });

  it("days ahead 0 still offers the next day; days ahead 30 reaches a month out", () => {
    expect(choosableDays(thu(12), inputs({ s: { daysAhead: 0 } }))).toEqual(["2026-12-18"]);
    expect(choosableDays(thu(9), inputs({ s: { daysAhead: 0 } }))).toEqual(["2026-12-17"]);
    const month = choosableDays(thu(9), inputs({ s: { daysAhead: 30, closedWeekdays: new Set() } }));
    expect(month).toHaveLength(31);
    expect(month.at(-1)).toBe("2027-01-16");
  });

  it("nothing open is an empty list", () => {
    expect(choosableDays(thu(9), inputs({ s: { closedWeekdays: new Set([1, 2, 3, 4, 5, 6, 7]) } }))).toEqual([]);
  });
});

describe("staff's day range (FR-030)", () => {
  it("ignores the limit, never a closure, and reaches 30 days out", () => {
    const load = new Map([["2026-12-18", 500]]);
    expect(staffDayRange(thu(12), inputs({ load }))).toEqual({ from: "2026-12-18", to: "2027-01-16" });
    expect(staffDayRange(thu(12), inputs({ closedDates: new Set(["2026-12-18"]) })).from).toBe("2026-12-19");
  });
});

describe("dayIsFull", () => {
  it("is at the limit, not past it", () => {
    expect(dayIsFull(79, 80)).toBe(false);
    expect(dayIsFull(80, 80)).toBe(true);
    expect(dayIsFull(81, 80)).toBe(true);
  });
});
