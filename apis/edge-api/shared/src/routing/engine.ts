// The route engine (135, research R1/R2): every complete order of a run onto exactly one route, or into the leftovers
// with one reason. Pure and deterministic: no database, clock or randomness (routing.guard.test.ts); the same input
// - in any order - gives the same routes.

import { centroid } from "./geo";
import { improve, makeFeasible, shapeOf, type Arc } from "./improve";
import { assignVans, byText, dealArcs, makeBlocks, routeCount } from "./sweep";
import type { Leftover, PlanInput, PlanOutput, PlanWarehouse, PlannedRoute } from "./types";

export function planRoutes(input: PlanInput): PlanOutput {
  const s = input.settings;
  const leftovers: Leftover[] = [];
  const warehouses = new Map<string, PlanWarehouse>(input.warehouses.map((w) => [w.id, w]));

  const located = [];
  for (const o of [...input.orders].sort((a, b) => byText(a.id, b.id))) {
    if (o.point === null || o.warehouseIds.some((w) => !warehouses.has(w))) leftovers.push({ orderId: o.id, reason: "no_location" });
    else located.push(o);
  }
  if (located.length === 0) return { routes: [], leftovers: sortLeftovers(leftovers) };

  const used = [...new Set(located.flatMap((o) => o.warehouseIds))].sort();
  const centre = centroid(used.map((id) => warehouses.get(id)!.point))!;
  const drivers = [...input.drivers].sort((a, b) => byText(a.id, b.id));
  if (drivers.length === 0) {
    for (const o of located) leftovers.push({ orderId: o.id, reason: "no_driver" });
    return { routes: [], leftovers: sortLeftovers(leftovers) };
  }

  const maxPayload = Math.max(...drivers.map((d) => d.payloadGrams));
  const blocks = makeBlocks(located, centre, maxPayload, s.maxStops);
  const { m, capped } = routeCount(blocks, drivers, used.length, centre, s);
  const dealt = dealArcs(blocks, m);
  const vans = assignVans(dealt, drivers, s);

  const arcs: Arc[] = [];
  dealt.forEach((blocksOfArc, i) => {
    const driver = vans[i];
    if (!driver) {
      for (const b of blocksOfArc) for (const o of b.orders) leftovers.push({ orderId: o.id, reason: "no_van_can_carry" });
      return;
    }
    arcs.push({ blocks: blocksOfArc, driver, shape: shapeOf(blocksOfArc, driver, warehouses, s) });
  });

  const improved = improve(arcs, warehouses, s);
  const feasible = makeFeasible(improved, warehouses, s, capped, maxPayload);
  leftovers.push(...feasible.leftovers);

  const routes: PlannedRoute[] = feasible.arcs.map((a) => {
    const orders = a.blocks.flatMap((b) => b.orders);
    return {
      driverId: a.driver.id,
      vanId: a.driver.vanId,
      start: a.driver.start,
      startKind: a.driver.startKind,
      stops: [
        ...a.shape.pickups.map((warehouseId) => ({ kind: "pickup" as const, warehouseId })),
        ...a.shape.drops.map((orderId) => ({ kind: "drop" as const, orderId })),
      ],
      lengthKm: round2(a.shape.lengthKm),
      minutes: Math.round(a.shape.minutes),
      grams: orders.reduce((t, o) => t + o.grams, 0),
      chilled: orders.some((o) => o.chilled),
      frozen: orders.some((o) => o.frozen),
    };
  });
  return { routes, leftovers: sortLeftovers(leftovers) };
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const sortLeftovers = (l: Leftover[]) => [...l].sort((a, b) => byText(a.orderId, b.orderId));
