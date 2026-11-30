// The customer's one word for an order, from where each package really is (pilot fix 16). Until then it came from
// `shop_fulfillment.status` alone, which cannot tell a parcel waiting at the hub - or one whose delivery failed - from one
// on the van: all three said "On the way".

import type { OrderStage } from "@effy/shared-types";

import type { Queryable } from "../lib/db";
import { NOT_COMING } from "../lib/order-completion";
import { PACKAGE_STATUS_FACTS, type PackageStatusFactsRow } from "./sql";
import { factsOf } from "./facts";
import type { PackageFacts } from "./status";

/** Track order; a failed attempt is ranked apart (it always wins). */
const RANK: Record<Exclude<OrderStage, "attempt_failed">, number> = {
  confirmed: 0,
  packing: 1,
  scheduled: 2,
  on_the_way: 3,
  delivered: 4,
};
const BY_RANK = ["confirmed", "packing", "scheduled", "on_the_way", "delivered"] as const;

const IN_TRANSIT = new Set(["out_for_delivery", "en_route", "arrived"]);

/**
 * One package, in the customer's words. Null for a package that is not coming (it is left out of the order's word).
 * A courier's delivery failure is a failed attempt too; a lost or damaged courier parcel stays "On the way" until staff
 * act (the customer is contacted, not told a guess).
 */
export function customerStageOf(f: PackageFacts): OrderStage | null {
  if (NOT_COMING.includes(f.shopStatus)) return null;
  if (f.shopStatus === "delivered" || f.arrived) return "delivered";
  if (f.failedReason !== null) return "attempt_failed";
  if (f.courierProblem === "failed") return "attempt_failed";
  if (f.handedToCarrier) return "on_the_way";
  if (f.deliveryState === "assigned" && f.deliveryStopStatus !== null && IN_TRANSIT.has(f.deliveryStopStatus)) return "on_the_way";
  // Left the shop: with a driver to the hub, or at the hub waiting for its delivery time.
  if (f.checkedInAtHub || f.collectionState === "picked_up" || f.shopStatus === "collected") return "scheduled";
  if (f.shopStatus === "pending") return "confirmed";
  return "packing";
}

/**
 * The order's word: a failed attempt on any package that is coming wins (it is what the customer must hear); otherwise
 * the least advanced package's. Nothing coming at all says "Confirmed".
 */
export function orderStageOf(stages: readonly (OrderStage | null)[]): OrderStage {
  const coming = stages.filter((s): s is OrderStage => s !== null);
  if (coming.length === 0) return "confirmed";
  if (coming.includes("attempt_failed")) return "attempt_failed";
  let least = RANK.delivered;
  for (const s of coming) least = Math.min(least, RANK[s as Exclude<OrderStage, "attempt_failed">] ?? 0);
  return BY_RANK[least]!;
}

/** Each order's word, by order id, in two queries whatever the number of orders. */
export async function orderStages(db: Queryable, orderIds: readonly string[]): Promise<Map<string, OrderStage>> {
  const out = new Map<string, OrderStage>();
  if (orderIds.length === 0) return out;
  const parts = (
    await db.query<{ id: string; order_id: string }>(
      `SELECT id::text, order_id::text FROM public.shop_fulfillment WHERE order_id = ANY($1::uuid[])`,
      [orderIds],
    )
  ).rows;
  const facts = parts.length
    ? (await db.query<PackageStatusFactsRow>(PACKAGE_STATUS_FACTS, [parts.map((p) => p.id)])).rows
    : [];
  const stageOfPackage = new Map(facts.map((r) => [r.package_id, customerStageOf(factsOf(r))]));
  const byOrder = new Map<string, (OrderStage | null)[]>();
  for (const p of parts) {
    const list = byOrder.get(p.order_id) ?? [];
    list.push(stageOfPackage.has(p.id) ? stageOfPackage.get(p.id)! : "packing");
    byOrder.set(p.order_id, list);
  }
  for (const id of orderIds) out.set(id, orderStageOf(byOrder.get(id) ?? []));
  return out;
}
