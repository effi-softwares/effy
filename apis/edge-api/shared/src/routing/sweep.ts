// Slices around the warehouses (135, research R2 steps 2-5): postcode blocks, how many routes, a sweep cut at the
// widest gap into contiguous arcs, and a van for each arc. Pure; every sort ends in an id, so the same input always
// gives the same slices - and no two drivers go the same direction.

import { bearing, centroid, roadKm } from "./geo";
import type { PlanDriver, PlanOrder, PlanSettings, Point } from "./types";

/** One postcode's orders (or a chunk of them, when a postcode is too big for one van or one route). */
export interface Block {
  postcode: string;
  chunk: number;
  point: Point;
  theta: number;
  orders: PlanOrder[];
  grams: number;
  chilled: boolean;
  frozen: boolean;
}

export const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
export const byOrder = (a: PlanOrder, b: PlanOrder) => byText(a.number, b.number) || byText(a.id, b.id);

function blockOf(postcode: string, chunk: number, point: Point, theta: number, orders: PlanOrder[]): Block {
  return {
    postcode,
    chunk,
    point,
    theta,
    orders,
    grams: orders.reduce((s, o) => s + o.grams, 0),
    chilled: orders.some((o) => o.chilled),
    frozen: orders.some((o) => o.frozen),
  };
}

/**
 * Orders grouped by postcode, in order-number order; a postcode heavier than the largest van or with more drops than a
 * route may have is cut, in order-number order, into chunks that fit. Returned in sweep order (see `sweepOrder`).
 */
export function makeBlocks(orders: readonly PlanOrder[], centre: Point, maxPayloadGrams: number, maxStops: number): Block[] {
  const byPostcode = new Map<string, PlanOrder[]>();
  for (const o of orders) byPostcode.set(o.postcode, [...(byPostcode.get(o.postcode) ?? []), o]);
  const blocks: Block[] = [];
  for (const postcode of [...byPostcode.keys()].sort(byText)) {
    const list = byPostcode.get(postcode)!.sort(byOrder);
    const point = list[0]!.point!;
    const theta = bearing(centre, point);
    let chunk: PlanOrder[] = [];
    let grams = 0;
    let n = 0;
    for (const o of list) {
      if (chunk.length > 0 && (grams + o.grams > maxPayloadGrams || chunk.length + 1 > maxStops)) {
        blocks.push(blockOf(postcode, n++, point, theta, chunk));
        chunk = [];
        grams = 0;
      }
      chunk.push(o);
      grams += o.grams;
    }
    if (chunk.length > 0) blocks.push(blockOf(postcode, n, point, theta, chunk));
  }
  return sweepOrder(blocks);
}

/** Sorted by direction (then postcode, first order number, chunk), rotated to start just after the widest gap. */
export function sweepOrder(blocks: readonly Block[]): Block[] {
  const sorted = [...blocks].sort(
    (a, b) => a.theta - b.theta || byText(a.postcode, b.postcode) || byOrder(a.orders[0]!, b.orders[0]!) || a.chunk - b.chunk,
  );
  const n = sorted.length;
  if (n < 2) return sorted;
  let widest = -1;
  let at = 0;
  for (let i = 0; i < n; i++) {
    const gap = i + 1 < n ? sorted[i + 1]!.theta - sorted[i]!.theta : sorted[0]!.theta + 2 * Math.PI - sorted[n - 1]!.theta;
    if (gap > widest) {
      widest = gap;
      at = i;
    }
  }
  const start = (at + 1) % n;
  return [...sorted.slice(start), ...sorted.slice(0, start)];
}

/**
 * How many routes: m = min(D, max(⌈Σgrams / mean payload⌉, ⌈drops / max stops⌉, ⌈Σtime / mean shift left⌉)), at least
 * one, never more than there are blocks. `capped` = more were needed than there are drivers.
 */
export function routeCount(
  blocks: readonly Block[],
  drivers: readonly PlanDriver[],
  warehouseCount: number,
  centre: Point,
  s: PlanSettings,
): { m: number; capped: boolean } {
  const d = drivers.length;
  if (d === 0 || blocks.length === 0) return { m: 0, capped: blocks.length > 0 };
  const grams = blocks.reduce((t, b) => t + b.grams, 0);
  const drops = blocks.reduce((t, b) => t + b.orders.length, 0);
  const meanPayload = drivers.reduce((t, x) => t + x.payloadGrams, 0) / d;
  const shifts = drivers.filter((x) => x.shiftMinutesLeft !== null).map((x) => x.shiftMinutesLeft!);
  let timeTerm = 0;
  if (shifts.length > 0) {
    const meanShift = shifts.reduce((t, x) => t + x, 0) / shifts.length;
    const travel = blocks.reduce((t, b) => t + (roadKm(centre, b.point, s.roadFactor) / s.speedKmh) * 60, 0);
    const total = drops * s.minutesPerDrop + warehouseCount * s.minutesPerPickup + travel;
    timeTerm = meanShift > 0 ? Math.ceil(total / meanShift) : d;
  }
  const needed = Math.max(1, Math.ceil(grams / Math.max(1, meanPayload)), Math.ceil(drops / Math.max(1, s.maxStops)), timeTerm);
  return { m: Math.min(d, needed, blocks.length), capped: needed > d };
}

/**
 * Deals blocks (in sweep order) into `m` contiguous arcs by cumulative load w = drops / total drops + grams / total
 * grams, cutting at k/m of the total; every arc gets at least one block.
 */
export function dealArcs(blocks: readonly Block[], m: number): Block[][] {
  if (m <= 0) return [];
  const totalDrops = blocks.reduce((t, b) => t + b.orders.length, 0) || 1;
  const totalGrams = blocks.reduce((t, b) => t + b.grams, 0) || 1;
  const load = (b: Block) => b.orders.length / totalDrops + b.grams / totalGrams;
  const total = blocks.reduce((t, b) => t + load(b), 0) || 1;
  const arcs: Block[][] = Array.from({ length: m }, () => []);
  const n = blocks.length;
  let cum = 0;
  let prev = 0;
  for (let i = 0; i < n; i++) {
    const w = load(blocks[i]!);
    const mid = cum + w / 2;
    let arc = Math.floor((mid / total) * m);
    arc = Math.min(arc, prev + 1, m - 1);
    arc = Math.max(arc, prev, m - (n - i));
    if (i === 0) arc = 0;
    arcs[arc]!.push(blocks[i]!);
    prev = arc;
    cum += w;
  }
  return arcs;
}

export const canCarry = (d: Pick<PlanDriver, "chilled" | "frozen">, need: { chilled: boolean; frozen: boolean }) =>
  (!need.chilled || d.chilled) && (!need.frozen || d.frozen);

/** What an arc needs of a van. */
export function arcNeeds(arc: readonly Block[]): { grams: number; chilled: boolean; frozen: boolean; centre: Point } {
  return {
    grams: arc.reduce((t, b) => t + b.grams, 0),
    chilled: arc.some((b) => b.chilled),
    frozen: arc.some((b) => b.frozen),
    centre: centroid(arc.map((b) => b.point))!,
  };
}

/**
 * A van for each arc: arcs by weight (heaviest first, then sweep position), vans by payload (largest first, then driver
 * id); each arc takes the first remaining van that can carry its cold goods - between vans of the same payload and
 * capability, the driver who starts nearest the arc (then driver id). Null: no remaining van can carry it.
 */
export function assignVans(arcs: readonly Block[][], drivers: readonly PlanDriver[], s: PlanSettings): Array<PlanDriver | null> {
  const left = [...drivers].sort((a, b) => b.payloadGrams - a.payloadGrams || byText(a.id, b.id));
  const order = arcs
    .map((arc, i) => ({ i, need: arcNeeds(arc) }))
    .sort((a, b) => b.need.grams - a.need.grams || a.i - b.i);
  const out: Array<PlanDriver | null> = arcs.map(() => null);
  for (const { i, need } of order) {
    const first = left.find((d) => canCarry(d, need));
    if (!first) continue;
    const peers = left.filter(
      (d) => d.payloadGrams === first.payloadGrams && d.chilled === first.chilled && d.frozen === first.frozen,
    );
    peers.sort((a, b) => roadKm(a.start, need.centre, s.roadFactor) - roadKm(b.start, need.centre, s.roadFactor) || byText(a.id, b.id));
    const chosen = peers[0]!;
    out[i] = chosen;
    left.splice(left.indexOf(chosen), 1);
  }
  return out;
}
