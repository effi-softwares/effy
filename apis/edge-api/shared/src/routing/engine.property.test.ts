import { describe, expect, it } from "vitest";

import { planRoutes } from "./engine";
import { bearing, centroid } from "./geo";
import { SETTINGS, driver, input } from "./fixtures.test-helpers";
import type { PlanDriver, PlanInput, PlanOrder, PlanWarehouse } from "./types";

/** A small seeded generator (the test's own randomness; the engine has none). */
function rng(seed: number) {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 4294967296;
  };
}

function city(seed: number): PlanInput {
  const r = rng(seed);
  const warehouses: PlanWarehouse[] = Array.from({ length: 1 + Math.floor(r() * 3) }, (_, i) => ({
    id: `w${i}`,
    point: { lat: -37.82 + (r() - 0.5) * 0.06, lng: 144.97 + (r() - 0.5) * 0.06 },
  }));
  const postcodes = Array.from({ length: 5 + Math.floor(r() * 40) }, (_, i) => ({
    postcode: String(3000 + i),
    point: { lat: -37.82 + (r() - 0.5) * 0.4, lng: 144.97 + (r() - 0.5) * 0.5 },
  }));
  const orders: PlanOrder[] = [];
  const n = 1 + Math.floor(r() * 120);
  for (let i = 0; i < n; i++) {
    const pc = postcodes[Math.floor(r() * postcodes.length)]!;
    const ws = warehouses.filter(() => r() < 0.5);
    orders.push({
      id: `o${seed}-${String(i).padStart(4, "0")}`,
      number: `EFY-${String(i).padStart(5, "0")}`,
      postcode: pc.postcode,
      point: r() < 0.02 ? null : pc.point,
      grams: 500 + Math.floor(r() * 30_000),
      chilled: r() < 0.2,
      frozen: r() < 0.1,
      warehouseIds: (ws.length ? ws : [warehouses[0]!]).map((w) => w.id),
    });
  }
  const drivers: PlanDriver[] = Array.from({ length: Math.floor(r() * 8) }, (_, i) =>
    driver(`d${i}`, {
      payloadGrams: [150_000, 300_000, 600_000][Math.floor(r() * 3)]!,
      chilled: r() < 0.7,
      frozen: r() < 0.5,
      shiftMinutesLeft: r() < 0.3 ? 60 + Math.floor(r() * 400) : null,
      start: { lat: -37.82 + (r() - 0.5) * 0.2, lng: 144.97 + (r() - 0.5) * 0.2 },
    }),
  );
  return input(orders, drivers, warehouses, { ...SETTINGS, maxStops: 5 + Math.floor(r() * 25) });
}

function shuffled<T>(list: readonly T[], seed: number): T[] {
  const r = rng(seed);
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

const CITIES = Array.from({ length: 200 }, (_, i) => i + 1);

describe("route engine properties over 200 generated cities (135)", () => {
  it.each(CITIES)("city %i: every order is on one route or waits with one reason (SC-001)", (seed) => {
    const inp = city(seed);
    const out = planRoutes(inp);
    const seen = new Map<string, number>();
    for (const r of out.routes) for (const s of r.stops) if (s.kind === "drop") seen.set(s.orderId!, (seen.get(s.orderId!) ?? 0) + 1);
    for (const l of out.leftovers) seen.set(l.orderId, (seen.get(l.orderId) ?? 0) + 1);
    expect([...seen.values()].every((n) => n === 1)).toBe(true);
    expect([...seen.keys()].sort()).toEqual(inp.orders.map((o) => o.id).sort());
    // Van limits hold (SC-004).
    const byId = new Map(inp.drivers.map((d) => [d.id, d]));
    for (const r of out.routes) {
      const d = byId.get(r.driverId)!;
      expect(r.grams).toBeLessThanOrEqual(d.payloadGrams);
      expect(r.stops.filter((s) => s.kind === "drop").length).toBeLessThanOrEqual(inp.settings.maxStops);
      if (r.chilled) expect(d.chilled).toBe(true);
      if (r.frozen) expect(d.frozen).toBe(true);
      if (d.shiftMinutesLeft !== null) expect(r.minutes).toBeLessThanOrEqual(d.shiftMinutesLeft + 1);
    }
    // One route per driver.
    expect(new Set(out.routes.map((r) => r.driverId)).size).toBe(out.routes.length);
  });

  it.each(CITIES)("city %i: the same input, in any order, plans the same routes (SC-002)", (seed) => {
    const inp = city(seed);
    const a = planRoutes(inp);
    const b = planRoutes({ ...inp, orders: shuffled(inp.orders, seed * 7), drivers: shuffled(inp.drivers, seed * 13), warehouses: shuffled(inp.warehouses, seed) });
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
  });

  it.each(CITIES)("city %i: drivers' slices never interleave (SC-003)", (seed) => {
    const inp = city(seed);
    const out = planRoutes(inp);
    const used = [...new Set(inp.orders.filter((o) => o.point).flatMap((o) => o.warehouseIds))].sort();
    const centre = centroid(inp.warehouses.filter((w) => used.includes(w.id)).map((w) => w.point));
    if (!centre || out.routes.length < 2) return;
    const orderById = new Map(inp.orders.map((o) => [o.id, o]));
    // Each route's set of directions (one per postcode), on the circle.
    const sets = out.routes.map((r) => {
      const thetas = new Set<number>();
      for (const s of r.stops) if (s.kind === "drop") thetas.add(bearing(centre, orderById.get(s.orderId!)!.point!));
      return [...thetas].sort((x, y) => x - y);
    });
    // Two routes interleave when, going round the circle, their directions alternate more than once (A B A B). A
    // shared direction is one postcode cut into chunks, which is allowed.
    for (let i = 0; i < sets.length; i++) {
      for (let j = i + 1; j < sets.length; j++) {
        const shared = sets[i]!.filter((t) => sets[j]!.includes(t));
        const marks = [...sets[i]!.filter((t) => !shared.includes(t)).map((t) => [t, 0] as const), ...sets[j]!.filter((t) => !shared.includes(t)).map((t) => [t, 1] as const)]
          .sort((x, y) => x[0] - y[0])
          .map((m) => m[1]);
        let changes = 0;
        for (let k = 0; k < marks.length; k++) if (marks[k] !== marks[(k + 1) % marks.length]) changes++;
        expect(changes, `routes ${i} and ${j} interleave`).toBeLessThanOrEqual(2);
      }
    }
  });
});
