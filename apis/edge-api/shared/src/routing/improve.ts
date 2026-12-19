// Boundary improvement and the feasibility pass (135, research R2 steps 7-8). Pure.
//
// Between each neighbouring pair of arcs (in sweep order, never across the cut) a boundary block may move to the other
// side - the last block of one to the next, or the first block of the next back - when both routes stay feasible and
// score = Σ length + λ × (longest time − shortest time) strictly falls. Moves keep every arc contiguous, so routes
// never interleave. (R2 also named a swap of the two boundary blocks; a swap would interleave two routes, so it is
// not made.) Then any route still over its van, its stops or its driver's shift gives back its last drops' blocks.

import { buildRoute, type RouteShape } from "./route";
import { arcNeeds, canCarry, type Block } from "./sweep";
import type { LeftoverReason, PlanDriver, PlanSettings, PlanWarehouse } from "./types";

export const MAX_IMPROVE_PASSES = 50;
const EPS = 1e-9;

export interface Arc {
  blocks: Block[];
  driver: PlanDriver;
  shape: RouteShape;
}

/** The route an arc's driver drives. */
export function shapeOf(blocks: readonly Block[], driver: PlanDriver, warehouses: ReadonlyMap<string, PlanWarehouse>, s: PlanSettings): RouteShape {
  const needed = new Set<string>();
  for (const b of blocks) for (const o of b.orders) for (const w of o.warehouseIds) needed.add(w);
  const pickups = [...needed].sort().map((id) => warehouses.get(id)!).filter(Boolean);
  const drops = blocks.flatMap((b) => b.orders.map((o) => ({ orderId: o.id, number: o.number, point: o.point! })));
  return buildRoute(driver.start, pickups, drops, s);
}

/** The first limit a route breaks, or null. */
export function breaks(blocks: readonly Block[], driver: PlanDriver, shape: RouteShape, s: PlanSettings): "van" | "stops" | "shift" | null {
  const need = arcNeeds(blocks);
  if (need.grams > driver.payloadGrams || !canCarry(driver, need)) return "van";
  if (shape.drops.length > s.maxStops) return "stops";
  if (driver.shiftMinutesLeft !== null && shape.minutes > driver.shiftMinutesLeft) return "shift";
  return null;
}

/** Cheap limits first (no routing needed): weight, cold and stops. */
function fitsBeforeRouting(blocks: readonly Block[], driver: PlanDriver, s: PlanSettings): boolean {
  const need = arcNeeds(blocks);
  const drops = blocks.reduce((t, b) => t + b.orders.length, 0);
  return need.grams <= driver.payloadGrams && canCarry(driver, need) && drops <= s.maxStops;
}

export function score(arcs: readonly Arc[], s: PlanSettings): number {
  if (arcs.length === 0) return 0;
  let length = 0;
  let max = -Infinity;
  let min = Infinity;
  for (const a of arcs) {
    length += a.shape.lengthKm;
    max = Math.max(max, a.shape.minutes);
    min = Math.min(min, a.shape.minutes);
  }
  return length + s.balanceWeight * (max - min);
}

/** Moves boundary blocks between neighbours while the score falls; at most `MAX_IMPROVE_PASSES` passes. */
export function improve(arcs: Arc[], warehouses: ReadonlyMap<string, PlanWarehouse>, s: PlanSettings): Arc[] {
  const out = arcs.map((a) => ({ ...a, blocks: [...a.blocks] }));
  for (let pass = 0; pass < MAX_IMPROVE_PASSES; pass++) {
    let improved = false;
    for (let i = 0; i + 1 < out.length; i++) {
      const left = out[i]!;
      const right = out[i + 1]!;
      const tries: Array<[Block[], Block[]]> = [];
      if (left.blocks.length > 1) tries.push([left.blocks.slice(0, -1), [left.blocks[left.blocks.length - 1]!, ...right.blocks]]);
      if (right.blocks.length > 1) tries.push([[...left.blocks, right.blocks[0]!], right.blocks.slice(1)]);
      const now = score(out, s);
      for (const [lb, rb] of tries) {
        if (!fitsBeforeRouting(lb, left.driver, s) || !fitsBeforeRouting(rb, right.driver, s)) continue;
        const ls = shapeOf(lb, left.driver, warehouses, s);
        const rs = shapeOf(rb, right.driver, warehouses, s);
        if (breaks(lb, left.driver, ls, s) || breaks(rb, right.driver, rs, s)) continue;
        const next = [...out];
        next[i] = { ...left, blocks: lb, shape: ls };
        next[i + 1] = { ...right, blocks: rb, shape: rs };
        if (score(next, s) < now - EPS) {
          out[i] = next[i]!;
          out[i + 1] = next[i + 1]!;
          improved = true;
          break;
        }
      }
    }
    if (!improved) break;
  }
  return out;
}

/**
 * A route still over a limit gives the block of its last drop back, again and again, until it fits (or is empty). The
 * reason is the limit it broke; when there were fewer drivers than routes needed (`capped`), an overflow is
 * `no_driver` - unless no van at all could carry that block (cold goods, or heavier than the largest van).
 */
export function makeFeasible(
  arcs: readonly Arc[],
  warehouses: ReadonlyMap<string, PlanWarehouse>,
  s: PlanSettings,
  capped: boolean,
  /** The largest van's payload: a block heavier than every van can't be carried by anyone. */
  maxPayloadGrams: number,
): { arcs: Arc[]; leftovers: Array<{ orderId: string; reason: LeftoverReason }> } {
  const leftovers: Array<{ orderId: string; reason: LeftoverReason }> = [];
  const kept: Arc[] = [];
  for (const arc of arcs) {
    let blocks = [...arc.blocks];
    let shape = arc.shape;
    for (;;) {
      if (blocks.length === 0) break;
      const broken = breaks(blocks, arc.driver, shape, s);
      if (!broken) break;
      const lastDrop = shape.drops[shape.drops.length - 1];
      const idx = Math.max(0, blocks.findIndex((b) => b.orders.some((o) => o.id === lastDrop)));
      const [gone] = blocks.splice(idx, 1);
      const cold = !canCarry(arc.driver, { chilled: gone!.chilled, frozen: gone!.frozen }) || gone!.grams > maxPayloadGrams;
      const reason: LeftoverReason =
        broken === "van"
          ? cold || !capped ? "no_van_can_carry" : "no_driver"
          : broken === "stops"
            ? capped ? "no_driver" : "too_many_stops"
            : capped ? "no_driver" : "shift_time";
      for (const o of gone!.orders) leftovers.push({ orderId: o.id, reason });
      shape = blocks.length > 0 ? shapeOf(blocks, arc.driver, warehouses, s) : shape;
    }
    if (blocks.length > 0) kept.push({ blocks, driver: arc.driver, shape });
  }
  return { arcs: kept, leftovers };
}
