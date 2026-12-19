import { describe, expect, it } from "vitest";

import { planRoutes } from "./engine";
import { NORTH, SOUTH, driver, input, order } from "./fixtures.test-helpers";

describe("route engine speed (135, SC-005)", () => {
  it("plans 500 drops from 2 warehouses for 20 drivers in under 3 seconds", () => {
    const orders = Array.from({ length: 500 }, (_, i) => {
      const t = (i * 137.508 * Math.PI) / 180;
      const rKm = 2 + (i % 25);
      const pc = String(3000 + (i % 120));
      return order(pc, { lat: -37.82 + (rKm / 111) * Math.cos(t), lng: 144.97 + (rKm / 88) * Math.sin(t) }, {
        grams: 3000 + (i % 7) * 1000,
        warehouseIds: i % 3 === 0 ? [NORTH.id, SOUTH.id] : [i % 2 ? NORTH.id : SOUTH.id],
      });
    });
    const drivers = Array.from({ length: 20 }, (_, i) => driver(`d${String(i).padStart(2, "0")}`, { payloadGrams: 150_000 + (i % 3) * 50_000 }));
    const t0 = performance.now();
    const out = planRoutes(input(orders, drivers));
    const ms = performance.now() - t0;
    expect(out.routes.length).toBeGreaterThan(0);
    expect(ms).toBeLessThan(3000);
  });
});
