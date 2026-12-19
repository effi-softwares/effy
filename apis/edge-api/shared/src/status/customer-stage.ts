// The customer's one word for an order, from where each package is (pilot fix 16; 134: the package's stored state).

import type { OrderStage } from "@effy/shared-types";

import type { Queryable } from "../lib/db";
import { NOT_COMING } from "../lib/order-completion";
import { PACKAGE_STATUS_FACTS, type PackageStatusFactsRow } from "./sql";
import { factsOf } from "./facts";
import type { PackageFacts } from "./status";

/** Track order; a failed attempt is ranked apart (it always wins). A sent courier part ranks with "On the way". */
const RANK: Record<Exclude<OrderStage, "attempt_failed" | "could_not_deliver">, number> = {
  confirmed: 0,
  packing: 1,
  scheduled: 2,
  on_the_way: 3,
  sent_by_courier: 3,
  delivered: 4,
};
const BY_RANK = ["confirmed", "packing", "scheduled", "on_the_way", "delivered"] as const;

/**
 * One package, in the customer's words (134: from its stored state). Null for a package that is not coming (it is left
 * out of the order's word).
 */
export function customerStageOf(f: PackageFacts): OrderStage | null {
  if (NOT_COMING.includes(f.shopStatus)) return null;
  switch (f.shopStatus) {
    case "pending":
      return "confirmed";
    case "received":
    case "picking":
      return "packing";
    case "ready_for_pickup":
    case "returned":
      return "scheduled";
    case "with_driver":
      return "on_the_way";
    case "delivered":
      return "delivered";
    case "sent_by_courier":
      return "sent_by_courier";
    case "returning":
      return "attempt_failed";
    case "could_not_deliver":
      return "could_not_deliver";
    default:
      // An unrecognised state can never advance anyone's view.
      return "confirmed";
  }
}

/**
 * The order's word: a failed attempt on any package that is coming wins (it is what the customer must hear); otherwise
 * the least advanced package's. Nothing coming at all says "Confirmed".
 */
export function orderStageOf(stages: readonly (OrderStage | null)[]): OrderStage {
  const coming = stages.filter((s): s is OrderStage => s !== null);
  if (coming.length === 0) return "confirmed";
  if (coming.includes("could_not_deliver")) return "could_not_deliver";
  if (coming.includes("attempt_failed")) return "attempt_failed";
  // Every part sent by courier (or delivered, with at least one sent): the order is with the courier.
  if (coming.every((s) => s === "sent_by_courier" || s === "delivered") && coming.includes("sent_by_courier")) {
    return "sent_by_courier";
  }
  let least = RANK.delivered;
  for (const s of coming) least = Math.min(least, RANK[s as Exclude<OrderStage, "attempt_failed" | "could_not_deliver">] ?? 0);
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
  // 135: an order at its attempts limit says so from that moment, even while its bags are still coming back.
  const cnd = new Set(
    (await db.query<{ id: string }>(`SELECT id::text FROM public."order" WHERE id = ANY($1::uuid[]) AND could_not_deliver_at IS NOT NULL`, [orderIds])).rows.map((r) => r.id),
  );
  for (const id of orderIds) out.set(id, cnd.has(id) ? "could_not_deliver" : orderStageOf(byOrder.get(id) ?? []));
  return out;
}
