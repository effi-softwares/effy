// What a customer is told about their order beyond its progress (pilot fixes 19-22): a refund, a cancellation, items
// that can't be supplied, a failed delivery attempt, and a delivery running late. Push and email, "Order updates" (the
// customer's own choices apply). One function each, written in the caller's transaction where there is one, so a
// change that rolls back tells no one. The words are the catalogue's (push) and email-kit's (email); none of these
// names a shop, a parcel or the number of suppliers.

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

/**
 * 20: something in the order can't be supplied - a part packed short, or a part the shop could not supply at all. Told
 * again only when the set of unavailable items grows, so two shortfalls are not two messages unless there is more to say.
 */
export async function tellItemsUnavailable(db: Queryable, orderId: string): Promise<void> {
  const set = (
    await db.query<{ items: string | null }>(
      `SELECT string_agg(DISTINCT oi.id::text, ',' ORDER BY oi.id::text) AS items
         FROM public.shop_fulfillment sf
         JOIN public.order_item oi ON oi.order_id = sf.order_id AND oi.shop_id = sf.shop_id
         LEFT JOIN public.fulfillment_item fi ON fi.shop_fulfillment_id = sf.id AND fi.order_item_id = oi.id
        WHERE sf.order_id = $1
          AND (sf.status = 'unfulfillable'
               OR (sf.status IN ('ready_for_pickup', 'collected', 'delivered') AND fi.unavailable_quantity > 0))`,
      [orderId],
    )
  ).rows[0];
  if (!set?.items) return;
  const who = await customerOf(db, orderId);
  if (!who) return;
  await notify(db, {
    type: "order_items_unavailable", recipients: [who], subject: { entityId: orderId },
    dedupeScope: `${orderId}:${set.items}`, channels: BOTH,
  });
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
