import { describe, expect, it } from "vitest";

import { checkRunTimes, validateRoutingSettings, type RoutingSettingsDTO } from "./routing-settings";
import { runStateWords, waitingWords } from "./runs";

const ok: RoutingSettingsDTO = {
  quarters: { address: "Quarters", lat: -37.8, lng: 144.9 },
  maxStopsPerRoute: 25,
  averageSpeedKmh: 30,
  minutesPerPickup: 5,
  minutesPerDrop: 4,
  roadFactor: 1.3,
  balanceWeight: 0.5,
  exceptionsAlertThreshold: 10,
  locationFreshMinutes: 15,
};

describe("routing settings", () => {
  it("accepts the launch values and no quarters", () => {
    expect(validateRoutingSettings(ok)).toEqual([]);
    expect(validateRoutingSettings({ ...ok, quarters: null })).toEqual([]);
  });
  it("refuses each value out of range", () => {
    expect(validateRoutingSettings({ ...ok, maxStopsPerRoute: 0 }).map((e) => e.field)).toEqual(["maxStopsPerRoute"]);
    expect(validateRoutingSettings({ ...ok, maxStopsPerRoute: 2.5 }).map((e) => e.field)).toEqual(["maxStopsPerRoute"]);
    expect(validateRoutingSettings({ ...ok, roadFactor: 0.9 }).map((e) => e.field)).toEqual(["roadFactor"]);
    expect(validateRoutingSettings({ ...ok, averageSpeedKmh: 121 }).map((e) => e.field)).toEqual(["averageSpeedKmh"]);
    expect(validateRoutingSettings({ ...ok, locationFreshMinutes: 0 }).map((e) => e.field)).toEqual(["locationFreshMinutes"]);
  });
  it("refuses quarters outside Australia and an empty name", () => {
    expect(validateRoutingSettings({ ...ok, quarters: { address: null, lat: 51.5, lng: 0 } }).map((e) => e.field)).toEqual(["quarters"]);
    expect(validateRoutingSettings({ ...ok, quarters: { address: " ", lat: -37.8, lng: 144.9 } }).map((e) => e.field)).toEqual(["quarters.address"]);
  });
});

describe("run times", () => {
  it("sorts valid times", () => {
    expect(checkRunTimes(["15:00", "13:00"], "11:00")).toEqual({ ok: true, value: ["13:00", "15:00"] });
  });
  it("refuses empty, too many, malformed and repeated", () => {
    expect(checkRunTimes([], "11:00")).toEqual({ ok: false, code: "run_times_invalid" });
    expect(checkRunTimes(["12:00", "12:00"], "11:00")).toEqual({ ok: false, code: "run_times_invalid" });
    expect(checkRunTimes(["1pm"], "11:00")).toEqual({ ok: false, code: "run_times_invalid" });
    expect(checkRunTimes(Array.from({ length: 9 }, (_, i) => `1${i}:30`), "09:00")).toEqual({ ok: false, code: "run_times_invalid" });
  });
  it("refuses a time at or before the cut-off, naming it", () => {
    expect(checkRunTimes(["11:00", "15:00"], "11:00")).toEqual({ ok: false, code: "run_time_before_cutoff", time: "11:00" });
    expect(checkRunTimes(["13:00"], "13:30:00")).toEqual({ ok: false, code: "run_time_before_cutoff", time: "13:00" });
  });
});

describe("run words", () => {
  it("says each state", () => {
    expect(runStateWords("scheduled", null, false, null)).toBe("Not planned yet");
    expect(runStateWords("planned", "13:02", false, null)).toBe("Planned at 13:02");
    expect(runStateWords("planned", "13:09", true, null)).toBe("Planned late at 13:09");
    expect(runStateWords("could_not_plan", null, false, "quarters_not_set")).toBe("Could not plan: drivers' quarters are not set");
    expect(runStateWords("could_not_plan", null, false, "missed")).toBe("Not planned on its day");
  });
  it("names the warehouses an order waits for", () => {
    expect(waitingWords("waiting_for_rest", ["Effy Warehouse North"])).toBe("Waiting for the rest of the order (Effy Warehouse North)");
    expect(waitingWords("no_driver", [])).toBe("No driver free");
  });
});
