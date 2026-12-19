import { describe, expect, it } from "vitest";

import { planRoutes } from "./engine";
import { NORTH, QUARTERS, SETTINGS, SOUTH, driver, input, order, ring } from "./fixtures.test-helpers";
import type { PlanOutput } from "./types";

const placed = (out: PlanOutput) => out.routes.flatMap((r) => r.stops.filter((s) => s.kind === "drop").map((s) => s.orderId!));

describe("route engine (135, C-05/C-06)", () => {
  it("one warehouse: every order on one route, pickup first, then drops", () => {
    const orders = ring(6, 2);
    const out = planRoutes(input(orders, [driver("d1")], [NORTH]));
    expect(out.leftovers).toEqual([]);
    expect(out.routes).toHaveLength(1);
    const r = out.routes[0]!;
    expect(r.stops[0]).toEqual({ kind: "pickup", warehouseId: NORTH.id });
    expect(r.stops.slice(1).every((s) => s.kind === "drop")).toBe(true);
    expect(placed(out).sort()).toEqual(orders.map((o) => o.id).sort());
    expect(r.startKind).toBe("quarters");
    expect(r.grams).toBe(orders.length * 2000);
    expect(r.lengthKm).toBeGreaterThan(0);
  });

  it("two warehouses and a mixed order: one route, both pickups, one drop", () => {
    const mixed = order("3121", { lat: -37.82, lng: 145.0 }, { warehouseIds: [NORTH.id, SOUTH.id] });
    const out = planRoutes(input([mixed], [driver("d1")]));
    expect(out.routes).toHaveLength(1);
    const kinds = out.routes[0]!.stops.map((s) => s.kind);
    expect(kinds).toEqual(["pickup", "pickup", "drop"]);
    expect(new Set(out.routes[0]!.stops.filter((s) => s.kind === "pickup").map((s) => s.warehouseId))).toEqual(new Set([NORTH.id, SOUTH.id]));
  });

  it("a van that is full leaves the rest waiting - never over its payload (SC-004)", () => {
    const orders = ring(4, 3, 8, { grams: 50_000 });
    const out = planRoutes(input(orders, [driver("d1", { payloadGrams: 300_000 })], [NORTH]));
    for (const r of out.routes) expect(r.grams).toBeLessThanOrEqual(300_000);
    expect(placed(out).length + out.leftovers.length).toBe(orders.length);
    expect(out.leftovers.length).toBeGreaterThan(0);
    expect(new Set(out.leftovers.map((l) => l.reason))).toEqual(new Set(["no_driver"]));
  });

  it("chilled and frozen goods go only in a van that can carry them", () => {
    const cold = ring(3, 1, 6, { frozen: true });
    const out = planRoutes(input(cold, [driver("warm", { chilled: false, frozen: false })], [NORTH]));
    expect(out.routes).toEqual([]);
    expect(out.leftovers.map((l) => l.reason)).toEqual(["no_van_can_carry", "no_van_can_carry", "no_van_can_carry"]);
    const ok = planRoutes(input(cold, [driver("warm", { chilled: false, frozen: false }), driver("cold", { payloadGrams: 100_000 })], [NORTH]));
    expect(ok.routes.map((r) => r.driverId)).toEqual(["cold"]);
    expect(ok.routes[0]!.frozen).toBe(true);
  });

  it("one driver takes everything that fits", () => {
    const orders = ring(10, 2);
    const out = planRoutes(input(orders, [driver("d1")], [NORTH]));
    expect(out.routes).toHaveLength(1);
    expect(out.leftovers).toEqual([]);
  });

  it("no driver: every order waits for a driver", () => {
    const orders = ring(3, 1);
    const out = planRoutes(input(orders, []));
    expect(out.routes).toEqual([]);
    expect(out.leftovers.map((l) => l.reason)).toEqual(["no_driver", "no_driver", "no_driver"]);
  });

  it("a postcode bigger than a van is cut into chunks; one order heavier than every van can't be carried", () => {
    const big = Array.from({ length: 6 }, () => order("3141", { lat: -37.84, lng: 144.99 }, { grams: 100_000 }));
    const out = planRoutes(input(big, [driver("a", { payloadGrams: 300_000 }), driver("b", { payloadGrams: 300_000 })], [NORTH]));
    expect(out.leftovers).toEqual([]);
    expect(out.routes).toHaveLength(2);
    for (const r of out.routes) expect(r.grams).toBe(300_000);
    const huge = order("3142", { lat: -37.85, lng: 144.99 }, { grams: 900_000 });
    const out2 = planRoutes(input([huge], [driver("a", { payloadGrams: 300_000 })], [NORTH]));
    expect(out2.leftovers).toEqual([{ orderId: huge.id, reason: "no_van_can_carry" }]);
  });

  it("too many drops for the drivers: the rest wait (stops)", () => {
    const orders = ring(30, 1);
    const out = planRoutes(input(orders, [driver("d1")], [NORTH], { ...SETTINGS, maxStops: 10 }));
    expect(out.routes).toHaveLength(1);
    expect(out.routes[0]!.stops.filter((s) => s.kind === "drop")).toHaveLength(10);
    expect(out.leftovers).toHaveLength(20);
    expect(new Set(out.leftovers.map((l) => l.reason))).toEqual(new Set(["no_driver"]));
  });

  it("a short shift: the route is cut to fit and the rest wait (shift time)", () => {
    const orders = ring(12, 1, 15);
    const out = planRoutes(input(orders, [driver("a", { shiftMinutesLeft: 60 }), driver("b", { shiftMinutesLeft: 600 })], [NORTH]));
    for (const r of out.routes) {
      const d = r.driverId === "a" ? 60 : 600;
      expect(r.minutes).toBeLessThanOrEqual(d);
    }
    expect(placed(out).length + out.leftovers.length).toBe(12);
  });

  it("a second route starts where the driver is: from their location or their last stop (SC-013)", () => {
    const here = { lat: -37.79, lng: 145.02 };
    const out = planRoutes(input(ring(4, 1), [driver("d1", { start: here, startKind: "location" })], [NORTH]));
    expect(out.routes[0]!.start).toEqual(here);
    expect(out.routes[0]!.startKind).toBe("location");
    const last = planRoutes(input(ring(4, 1), [driver("d1", { start: here, startKind: "last_stop" })], [NORTH]));
    expect(last.routes[0]!.startKind).toBe("last_stop");
    // Between equal vans, the driver nearest the slice gets it.
    const east = ring(3, 1, 3).map((o) => ({ ...o, point: { lat: o.point!.lat, lng: o.point!.lng + 0.1 } }));
    const pick = planRoutes(input(east, [driver("far", { start: { lat: -37.82, lng: 144.7 } }), driver("near", { start: { lat: -37.82, lng: 145.1 } })], [NORTH]));
    expect(pick.routes.map((r) => r.driverId)).toEqual(["near"]);
    expect(QUARTERS).toBeDefined();
  });

  it("an order with no known place waits: no location", () => {
    const lost = order("9999", null);
    const out = planRoutes(input([lost, ...ring(2, 1)], [driver("d1")], [NORTH]));
    expect(out.leftovers).toEqual([{ orderId: lost.id, reason: "no_location" }]);
  });

  it("splits a city between drivers, one slice each", () => {
    const orders = ring(16, 2);
    const out = planRoutes(input(orders, [driver("a", { payloadGrams: 40_000 }), driver("b", { payloadGrams: 40_000 })], [NORTH]));
    expect(out.routes).toHaveLength(2);
    expect(out.leftovers).toEqual([]);
    for (const r of out.routes) expect(r.grams).toBeLessThanOrEqual(40_000);
  });
});
