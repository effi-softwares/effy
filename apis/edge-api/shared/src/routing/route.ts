// One route's order of stops (135, research R2 step 6): pickups nearest-next from the start, then drops nearest-next
// from the last warehouse, then 2-opt on the drops (first improvement, ≤ 50 passes). Pure.

import { roadKm } from "./geo";
import type { PlanSettings, PlanWarehouse, Point } from "./types";

export interface RouteDrop {
  orderId: string;
  number: string;
  point: Point;
}

export interface RouteShape {
  /** Warehouse ids, in visiting order. */
  pickups: string[];
  /** Order ids, in visiting order. */
  drops: string[];
  lengthKm: number;
  minutes: number;
}

const EPS = 1e-9;
export const MAX_TWO_OPT_PASSES = 50;

/** Ascending by distance, then by `key` (a total order). */
function nearest<T>(from: Point, items: readonly T[], pointOf: (t: T) => Point, key: (t: T) => string, f: number): number {
  let best = -1;
  let bestD = Infinity;
  let bestK = "";
  for (let i = 0; i < items.length; i++) {
    const d = roadKm(from, pointOf(items[i]!), f);
    const k = key(items[i]!);
    if (d < bestD - EPS || (Math.abs(d - bestD) <= EPS && k < bestK)) {
      best = i;
      bestD = d;
      bestK = k;
    }
  }
  return best;
}

/** Improves an open path origin → d[0] → … → d[n-1] by reversing segments while it gets shorter. */
export function twoOpt(origin: Point, drops: RouteDrop[], f: number): RouteDrop[] {
  const path = [...drops];
  const n = path.length;
  if (n < 3) return path;
  const at = (k: number) => (k < 0 ? origin : path[k]!.point);
  for (let pass = 0; pass < MAX_TWO_OPT_PASSES; pass++) {
    let improved = false;
    for (let i = 0; i < n - 1; i++) {
      for (let j = i + 1; j < n; j++) {
        const a = at(i - 1);
        const b = path[i]!.point;
        const c = path[j]!.point;
        const before = roadKm(a, b, f) + (j + 1 < n ? roadKm(c, path[j + 1]!.point, f) : 0);
        const after = roadKm(a, c, f) + (j + 1 < n ? roadKm(b, path[j + 1]!.point, f) : 0);
        if (after < before - EPS) {
          for (let x = i, y = j; x < y; x++, y--) [path[x], path[y]] = [path[y]!, path[x]!];
          improved = true;
        }
      }
    }
    if (!improved) break;
  }
  return path;
}

/** The route from `start` through every warehouse in `pickups`, then every drop. */
export function buildRoute(start: Point, pickups: readonly PlanWarehouse[], drops: readonly RouteDrop[], s: PlanSettings): RouteShape {
  const f = s.roadFactor;
  const leftW = [...pickups];
  const orderW: PlanWarehouse[] = [];
  let here = start;
  while (leftW.length > 0) {
    const i = nearest(here, leftW, (w) => w.point, (w) => w.id, f);
    const w = leftW.splice(i, 1)[0]!;
    orderW.push(w);
    here = w.point;
  }
  const origin = here;
  const leftD = [...drops];
  const greedy: RouteDrop[] = [];
  while (leftD.length > 0) {
    const i = nearest(here, leftD, (d) => d.point, (d) => `${d.number}\u0000${d.orderId}`, f);
    const d = leftD.splice(i, 1)[0]!;
    greedy.push(d);
    here = d.point;
  }
  const seq = twoOpt(origin, greedy, f);
  let length = 0;
  let p = start;
  for (const w of orderW) {
    length += roadKm(p, w.point, f);
    p = w.point;
  }
  for (const d of seq) {
    length += roadKm(p, d.point, f);
    p = d.point;
  }
  return {
    pickups: orderW.map((w) => w.id),
    drops: seq.map((d) => d.orderId),
    lengthKm: length,
    minutes: routeMinutes(length, orderW.length, seq.length, s),
  };
}

/** time(r) = length / speed × 60 + pickups × minutes a pickup + drops × minutes a drop. */
export function routeMinutes(lengthKm: number, pickups: number, drops: number, s: PlanSettings): number {
  return (lengthKm / s.speedKmh) * 60 + pickups * s.minutesPerPickup + drops * s.minutesPerDrop;
}
