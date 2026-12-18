// What a customer is told about their order beyond its progress (pilot fixes 19-22; 134): a refund, a cancellation, an
// order a warehouse could not supply, a courier order sent, a failed delivery attempt, and a delivery running late. Push and email, "Order updates" (the
// customer's own choices apply). One function each, written in the caller's transaction where there is one, so a
// change that rolls back tells no one. The words are the catalogue's (push) and email-kit's (email); none of these
// names a warehouse, a parcel or the number of warehouses.

import type { Queryable } from "../lib/db";
import { notify } from "./notify";

/** The customer of an order, with the address snapshotted for the email. */
async function customerOf(db: Queryable, orderId: string): Promise<{ sub: string; email: string | null } | null> {
  const r = (
    await db.query<{ sub: string | null; email: string | null }>(
      `SELECT c.cognito_sub AS sub, c.email FROM public."order" o JOIN public.customer c ON c.id = o.customer_id WHERE o.id = $1`,
      [orderId],
    )
  ).rows[0];
  return r?.sub ? { sub: r.sub, email: r.email } : null;
}

const BOTH = ["push", "email"] as const;

/** 19: a refund was issued (card, points or both). Not for a cancellation's refund: `tellOrderCancelled` says it. */
export async function tellRefunded(db: Queryable, refundId: string): Promise<void> {
  const r = (
    await db.query<{ order_id: string; kind: string }>(`SELECT order_id::text, kind FROM public.refund WHERE id = $1`, [refundId])
  ).rows[0];
  if (!r || r.kind === "cancellation") return;
  const who = await customerOf(db, r.order_id);
  if (!who) return;
  await notify(db, {
    type: "order_refunded", recipients: [who], subject: { entityId: refundId, orderId: r.order_id },
    dedupeScope: refundId, channels: BOTH,
  });
}

/** 20: the order was cancelled (by staff, by Effy, or by the customer - who gets the confirmation). Once per order. */
export async function tellOrderCancelled(db: Queryable, orderId: string): Promise<void> {
  const who = await customerOf(db, orderId);
  if (!who) return;
  await notify(db, {
    type: "order_cancelled", recipients: [who], subject: { entityId: orderId }, dedupeScope: orderId, channels: BOTH,
  });
}

/** 134: a warehouse could not supply the order; it was cancelled and is being refunded in full. Once per order. */
export async function tellOrderNotSupplied(db: Queryable, orderId: string): Promise<void> {
  const who = await customerOf(db, orderId);
  if (!who) return;
  await notify(db, {
    type: "order_not_supplied", recipients: [who], subject: { entityId: orderId }, dedupeScope: orderId, channels: BOTH,
  });
}

/**
 * 134: every courier package of the order has been sent - told ONCE PER ORDER, when the last part goes (Clarification 1).
 * Two warehouses sending at once each see the other unsent under READ COMMITTED; the per-order advisory lock makes the
 * second wait and then see it. The order-scoped dedupe makes a second send impossible anyway.
 */
export async function tellSentByCourier(db: Queryable, orderId: string): Promise<void> {
  await db.query(`SELECT pg_advisory_xact_lock(hashtext('order_sent:' || $1::text))`, [orderId]);
  const unsent = (
    await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM public.shop_fulfillment
        WHERE order_id = $1 AND status NOT IN ('sent_by_courier', 'delivered', 'cant_supply', 'withdrawn')`,
      [orderId],
    )
  ).rows[0];
  if ((unsent?.n ?? 1) > 0) return;
  const who = await customerOf(db, orderId);
  if (!who) return;
  await notify(db, {
    type: "order_sent_by_courier", recipients: [who], subject: { entityId: orderId }, dedupeScope: orderId, channels: BOTH,
  });
}

/** 134: the order was cancelled - tell the staff of every OTHER warehouse holding a package of it to stop packing. */
export async function tellWarehousesCancelled(db: Queryable, orderId: string, exceptShopId: string | null): Promise<void> {
  const packages = (
    await db.query<{ id: string; shop_id: string }>(
      `SELECT id::text, shop_id::text FROM public.shop_fulfillment WHERE order_id = $1 AND ($2::uuid IS NULL OR shop_id <> $2::uuid)`,
      [orderId, exceptShopId],
    )
  ).rows;
  for (const p of packages) {
    const staff = (
      await db.query<{ sub: string }>(
        `SELECT cognito_sub AS sub FROM public.shop_staff WHERE shop_id = $1 AND status = 'active' AND cognito_sub IS NOT NULL`,
        [p.shop_id],
      )
    ).rows;
    if (staff.length === 0) continue;
    await notify(db, {
      type: "shop_order_cancelled", recipients: staff, subject: { entityId: p.id }, dedupeScope: p.id, channels: ["push"],
    });
  }
}

/** 21: a delivery attempt failed. Once per attempt. */
export async function tellDeliveryFailed(db: Queryable, failureId: string): Promise<void> {
  const r = (
    await db.query<{ order_id: string | null }>(
      `SELECT rs.order_id::text AS order_id
         FROM public.delivery_attempt_failure f JOIN public.round_stop rs ON rs.id = f.stop_id
        WHERE f.id = $1`,
      [failureId],
    )
  ).rows[0];
  if (!r?.order_id) return;
  const who = await customerOf(db, r.order_id);
  if (!who) return;
  await notify(db, {
    type: "order_delivery_failed", recipients: [who], subject: { entityId: failureId, orderId: r.order_id },
    dedupeScope: failureId, channels: BOTH,
  });
}

/** 22: the order will miss the window it was sold. Once per order: a second miss is not news. */
export async function tellRunningLate(db: Queryable, orderId: string): Promise<void> {
  const who = await customerOf(db, orderId);
  if (!who) return;
  await notify(db, {
    type: "order_running_late", recipients: [who], subject: { entityId: orderId }, dedupeScope: orderId, channels: BOTH,
  });
}
