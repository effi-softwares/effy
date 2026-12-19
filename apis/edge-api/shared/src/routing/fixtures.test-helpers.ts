// Test fixtures for the route engine (135): a small Melbourne, warehouses, drivers and orders.
import type { PlanDriver, PlanInput, PlanOrder, PlanSettings, PlanWarehouse, Point } from "./types";

export const SETTINGS: PlanSettings = { roadFactor: 1.3, speedKmh: 30, minutesPerPickup: 5, minutesPerDrop: 4, maxStops: 25, balanceWeight: 0.5 };

export const NORTH: PlanWarehouse = { id: "w-north", point: { lat: -37.78, lng: 144.96 } };
export const SOUTH: PlanWarehouse = { id: "w-south", point: { lat: -37.86, lng: 144.98 } };
export const QUARTERS: Point = { lat: -37.826, lng: 144.925 };

let seq = 0;
export function order(postcode: string, point: Point | null, opts: Partial<PlanOrder> = {}): PlanOrder {
  seq += 1;
  return {
    id: opts.id ?? `o-${String(seq).padStart(5, "0")}`,
    number: opts.number ?? `EFY-${String(seq).padStart(5, "0")}`,
    postcode,
    point,
    grams: 2000,
    chilled: false,
    frozen: false,
    warehouseIds: [NORTH.id],
    ...opts,
  };
}

export function driver(id: string, opts: Partial<PlanDriver> = {}): PlanDriver {
  return {
    id,
    vanId: `van-${id}`,
    payloadGrams: 600_000,
    chilled: true,
    frozen: true,
    start: QUARTERS,
    startKind: "quarters",
    shiftMinutesLeft: null,
    ...opts,
  };
}

/** `n` postcodes on a ring of radius ~`km` around the warehouses, `per` orders each. */
export function ring(n: number, per: number, km = 8, opts: Partial<PlanOrder> = {}): PlanOrder[] {
  const centre = { lat: -37.82, lng: 144.97 };
  const out: PlanOrder[] = [];
  for (let i = 0; i < n; i++) {
    const t = (2 * Math.PI * i) / n;
    const p = { lat: centre.lat + (km / 111) * Math.cos(t), lng: centre.lng + (km / 88) * Math.sin(t) };
    for (let j = 0; j < per; j++) out.push(order(String(3000 + i), p, opts));
  }
  return out;
}

export function input(orders: PlanOrder[], drivers: PlanDriver[], warehouses: PlanWarehouse[] = [NORTH, SOUTH], settings = SETTINGS): PlanInput {
  return { orders, warehouses, drivers, settings };
}
