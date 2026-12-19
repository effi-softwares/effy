// Every statement is bound to the `shopId` gate resolved from the operator's own record, so
// cross-shop access is structurally impossible. Transitions are a guarded conditional UPDATE
// (`where id and shop_id and status = expected`): zero rows means someone else already applied it.

import { query, withTransaction, type Queryable } from "@effy/edge-shared";
import { batchDaySql } from "@effy/edge-shared/delivery";
import { notify } from "@effy/edge-shared/notifications";


import { DELIVERED_BY_SQL, type DeliveredBy } from "../lib/delivered-by";
import { releaseOrder } from "@effy/edge-shared/routing";
import { assertReadyForPickup } from "../parcels/repository";
import {
  ACTIVE_STATUSES,
  COMPLETED_STATUSES,
  DEPARTED_STATUSES,
  FulfillmentError,
  PACKED_IN_WAREHOUSE,
  type FulfillmentDetail,
  type FulfillmentItem,
  type FulfillmentStatus,
  type FulfillmentSummary,
  type QueueState,
} from "./types";

interface SummaryRow {
  id: string;
  order_number: string;
  placed_at: Date;
  status: FulfillmentStatus;
  state_changed_at: Date;
  item_count: number;
  gathered_count: string | null;
  delivered_by: DeliveredBy;
  day: string;
}

interface DetailRow {
  id: string;
  order_id: string;
  order_number: string;
  placed_at: Date;
  status: FulfillmentStatus;
  state_changed_at: Date;
  delivery_address: Record<string, unknown>;
  delivered_by: DeliveredBy;
  day: string;
}

interface ItemRow {
  order_item_id: string;
  name: string;
  variant_label: string | null;
  variant_code: string | null;
  sku: string | null;
  gtin: string | null;
  storage_key: string | null;
  ordered_quantity: number;
  gathered_quantity: number | null;
  to_buy_quantity: number | null;
}

/**
 * Ordered by the batch day the package is packed for (134), then the order number, with `sf.id` as the tiebreak for a
 * total order. Progress is a left join aggregate.
 */
const LIST_QUEUE = `
SELECT sf.id,
       o.order_number,
       o.placed_at,
       sf.status,
       sf.state_changed_at,
       sf.item_count,
       -- Who takes the package away: the one thing a warehouse is told about delivery.
       ${DELIVERED_BY_SQL} AS delivered_by,
       ${batchDaySql("o")}::text AS day,
       COALESCE(SUM(fi.gathered_quantity), 0) AS gathered_count
  FROM public.shop_fulfillment sf
  JOIN public."order" o ON o.id = sf.order_id
  LEFT JOIN public.fulfillment_item fi ON fi.shop_fulfillment_id = sf.id
 WHERE sf.shop_id = $1
   AND sf.status = ANY($2::text[])
 GROUP BY sf.id, o.id
 ORDER BY 8 ASC, o.order_number ASC, sf.id ASC
`;

export async function listQueue(shopId: string, state: QueueState): Promise<FulfillmentSummary[]> {
  const statuses = state === "completed" ? COMPLETED_STATUSES : ACTIVE_STATUSES;
  const res = await query<SummaryRow>(LIST_QUEUE, [shopId, statuses]);
  return res.rows.map((r) => ({
    id: r.id,
    orderNumber: r.order_number,
    placedAt: r.placed_at,
    status: r.status,
    stateChangedAt: r.state_changed_at,
    itemCount: r.item_count,
    gatheredCount: Number(r.gathered_count ?? 0),
    promise: { deliveredBy: r.delivered_by, day: r.day },
  }));
}

/** No payment columns, no order total and no other shop's anything: an order total would leak other shops' lines. */
const READ_DETAIL = `
SELECT sf.id, sf.order_id, o.order_number, o.placed_at, sf.status, sf.state_changed_at, o.delivery_address,
       ${DELIVERED_BY_SQL} AS delivered_by, ${batchDaySql("o")}::text AS day
  FROM public.shop_fulfillment sf
  JOIN public."order" o ON o.id = sf.order_id
 WHERE sf.id = $1 AND sf.shop_id = $2
`;

/** This shop's lines only (`oi.shop_id = sf.shop_id`). */
const READ_ITEMS = `
SELECT oi.id AS order_item_id,
       oi.product_name AS name,
       -- The variant, its stock code and barcode AS SOLD: a picker must never guess the size.
       oi.variant_label,
       oi.variant_code,
       oi.sku,
       oi.gtin,
       pm.storage_key,
       oi.quantity AS ordered_quantity,
       fi.gathered_quantity,
       oi.to_buy_quantity
  FROM public.shop_fulfillment sf
  JOIN public.order_item oi ON oi.order_id = sf.order_id AND oi.shop_id = sf.shop_id
  LEFT JOIN public.product_variant pv ON pv.id = oi.variant_id
  LEFT JOIN LATERAL (
      SELECT m.storage_key FROM public.product_media m
       WHERE m.product_id = oi.product_id AND (m.id = pv.media_id OR m.is_primary)
       ORDER BY (m.id = pv.media_id) DESC LIMIT 1
  ) pm ON true
  LEFT JOIN public.fulfillment_item fi
         ON fi.shop_fulfillment_id = sf.id AND fi.order_item_id = oi.id
 WHERE sf.id = $1 AND sf.shop_id = $2
 ORDER BY oi.product_name ASC, oi.variant_label ASC NULLS FIRST
`;

/** Opening acknowledges; guarded, so concurrent opens yield one transition. */
const ACKNOWLEDGE = `
UPDATE public.shop_fulfillment
   SET status = 'received', state_changed_at = now(), updated_at = now()
 WHERE id = $1 AND shop_id = $2 AND status = 'pending'
 RETURNING id
`;

function mapDelivery(raw: Record<string, unknown>) {
  const s = (k: string): string => (typeof raw[k] === "string" ? (raw[k] as string) : "");
  const n = (k: string): string | null => (typeof raw[k] === "string" ? (raw[k] as string) : null);
  return {
    recipientName: s("recipientName"),
    phone: n("phone"),
    line1: s("line1"),
    line2: n("line2"),
    city: s("city"),
    region: n("region"),
    postalCode: s("postalCode"),
    country: s("country"),
  };
}

function mapItem(r: ItemRow): FulfillmentItem {
  return {
    orderItemId: r.order_item_id,
    name: r.name,
    variantLabel: r.variant_label,
    variantCode: r.variant_code,
    sku: r.sku,
    gtin: r.gtin,
    imageUrl: r.storage_key,
    orderedQuantity: r.ordered_quantity,
    gatheredQuantity: r.gathered_quantity ?? 0,
    toBuyQuantity: r.to_buy_quantity,
  };
}

/** Opening a portion is the acknowledgement, from the pick screen or the order console. Audited only when it happened. */
export async function acknowledge(
  fulfillmentId: string,
  shopId: string,
  actorStaffId: string | null,
): Promise<void> {
  const ack = await query<{ id: string }>(ACKNOWLEDGE, [fulfillmentId, shopId]);
  if ((ack.rowCount ?? 0) > 0) {
    await appendEvent(null, {
      fulfillmentId,
      actorStaffId,
      eventType: "state_changed",
      fromStatus: "pending",
      toStatus: "received",
    });
  }
}

export async function readDetail(
  fulfillmentId: string,
  shopId: string,
  actorStaffId: string | null,
): Promise<FulfillmentDetail> {
  // Acknowledge before reading, so the status reflects it.
  await acknowledge(fulfillmentId, shopId, actorStaffId);

  const head = await query<DetailRow>(READ_DETAIL, [fulfillmentId, shopId]);
  const row = head.rows[0];
  // Missing and another shop's are indistinguishable; the handler answers 403.
  if (!row) throw new FulfillmentError("not_found", "fulfillment not found");

  const items = await query<ItemRow>(READ_ITEMS, [fulfillmentId, shopId]);

  return {
    id: row.id,
    orderId: row.order_id,
    orderNumber: row.order_number,
    placedAt: row.placed_at,
    status: row.status,
    stateChangedAt: row.state_changed_at,
    promise: { deliveredBy: row.delivered_by, day: row.day },
    delivery: mapDelivery(row.delivery_address ?? {}),
    items: items.rows.map(mapItem),
  };
}

/** For the service's legality check before a transition. */
export async function readStatus(
  fulfillmentId: string,
  shopId: string,
): Promise<FulfillmentStatus | null> {
  const res = await query<{ status: FulfillmentStatus }>(
    `SELECT status FROM public.shop_fulfillment WHERE id = $1 AND shop_id = $2`,
    [fulfillmentId, shopId],
  );
  return res.rows[0]?.status ?? null;
}

const APPEND_EVENT = `
INSERT INTO public.fulfillment_event
       (shop_fulfillment_id, actor_staff_id, event_type, from_status, to_status, order_item_id, quantity, detail)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
`;

export interface EventInput {
  fulfillmentId: string;
  actorStaffId: string | null;
  eventType:
    | "state_changed"
    | "item_gathered"
    | "note_added"
    | "tags_changed"
    | "cant_supply"
    | "courier_sent"
    | "tracking_changed"
    | "bag_returned";
  fromStatus?: string | null;
  toStatus?: string | null;
  orderItemId?: string | null;
  quantity?: number | null;
  /** The resulting tag set for `tags_changed`; null otherwise. */
  detail?: string | null;
}

/** Pass a client to write it inside the caller's transaction, which every state change does. */
export async function appendEvent(
  client: { query: (text: string, values: unknown[]) => Promise<unknown> } | null,
  e: EventInput,
): Promise<void> {
  const args = [
    e.fulfillmentId,
    e.actorStaffId,
    e.eventType,
    e.fromStatus ?? null,
    e.toStatus ?? null,
    e.orderItemId ?? null,
    e.quantity ?? null,
    e.detail ?? null,
  ];
  if (client) await client.query(APPEND_EVENT, args);
  else await query(APPEND_EVENT, args);
}

const TRANSITION = `
UPDATE public.shop_fulfillment
   SET status = $4, state_changed_at = now(), updated_at = now()
 WHERE id = $1 AND shop_id = $2 AND status = $3
 RETURNING id
`;

/** On entry to picking. On conflict do nothing keeps progress across a reversal. */
const SEED_ITEMS = `
INSERT INTO public.fulfillment_item (shop_fulfillment_id, order_item_id, ordered_quantity)
SELECT sf.id, oi.id, oi.quantity
  FROM public.shop_fulfillment sf
  JOIN public.order_item oi ON oi.order_id = sf.order_id AND oi.shop_id = sf.shop_id
 WHERE sf.id = $1 AND sf.shop_id = $2
ON CONFLICT (shop_fulfillment_id, order_item_id) DO NOTHING
`;

/** false when zero rows matched; the service decides no-op versus conflict. */
export async function transition(
  fulfillmentId: string,
  shopId: string,
  from: FulfillmentStatus,
  to: FulfillmentStatus,
  actorStaffId: string | null,
): Promise<boolean> {
  return withTransaction(async (client) => {
    // The ready gate: every live bag printed (and pack-scanned where required), under the package's lock.
    // A refusal is named (`labels_not_printed`, `bags_not_packed`, `zone_bag_required`).
    if (to === "ready_for_pickup") {
      const locked = await client.query(`SELECT 1 FROM public.shop_fulfillment WHERE id = $1 AND shop_id = $2 FOR UPDATE`, [fulfillmentId, shopId]);
      if ((locked.rowCount ?? 0) > 0) await assertReadyForPickup(client, fulfillmentId);
    }
    const res = await client.query<{ id: string }>(TRANSITION, [fulfillmentId, shopId, from, to]);
    if ((res.rowCount ?? 0) === 0) return false;

    if (to === "picking") await client.query(SEED_ITEMS, [fulfillmentId, shopId]);
    // 135 (R7): reopening a Ready package takes its order off a route it has not been picked up on.
    if (from === "ready_for_pickup" && to === "picking") {
      const order = (await client.query<{ order_id: string }>(`SELECT order_id::text FROM public.shop_fulfillment WHERE id = $1`, [fulfillmentId])).rows[0];
      if (order) await releaseOrder(client, order.order_id, "reopened");
    }

    await appendEvent(client, {
      fulfillmentId,
      actorStaffId,
      eventType: "state_changed",
      fromStatus: from,
      toStatus: to,
    });

    // A part packed may be the order's last part to finish packing.
    if (to === "ready_for_pickup") await notifyPackedWhenLast(client, fulfillmentId);
    return true;
  });
}

/** Packed, in the warehouse or gone. A part that left was packed first. */
const PACKED_STATUSES = [...PACKED_IN_WAREHOUSE, ...DEPARTED_STATUSES];
/** Still being prepared: while any part is here, the order is not packed. */
const PREPARING_STATUSES = ACTIVE_STATUSES;

/**
 * "Your order is packed" - ONCE PER ORDER, when its last part finishes packing (pilot fix 13). Sent per part, a
 * two-warehouse order said it twice, which tells the customer more than one warehouse filled it. The order is packed when
 * no part is still being prepared and at least one part was packed (a cancelled order is never "packed").
 *
 * Two warehouses finishing at once each see the other still preparing under READ COMMITTED, so neither would send: the
 * per-order advisory lock makes the second wait for the first to commit and then see it. The order-scoped dedupe makes a
 * second send impossible anyway. No order row lock: cancellation locks the order and then its parts, the reverse order.
 */
export async function notifyPackedWhenLast(client: Queryable, fulfillmentId: string): Promise<void> {
  const order = (
    await client.query<{ order_id: string }>(`SELECT order_id::text FROM public.shop_fulfillment WHERE id = $1`, [fulfillmentId])
  ).rows[0];
  if (!order) return;
  await client.query(`SELECT pg_advisory_xact_lock(hashtext('order_packed:' || $1::text))`, [order.order_id]);
  const who = (
    await client.query<{ sub: string }>(
      `SELECT c.cognito_sub AS sub
         FROM public."order" o
         JOIN public.customer c ON c.id = o.customer_id
        WHERE o.id = $1 AND o.status = 'paid'
          AND NOT EXISTS (SELECT 1 FROM public.shop_fulfillment sf WHERE sf.order_id = o.id AND sf.status = ANY($2::text[]))
          AND EXISTS (SELECT 1 FROM public.shop_fulfillment sf WHERE sf.order_id = o.id AND sf.status = ANY($3::text[]))`,
      [order.order_id, PREPARING_STATUSES, PACKED_STATUSES],
    )
  ).rows[0];
  if (!who) return;
  // The tap opens the order.
  await notify(client, {
    type: "order_ready", recipients: [{ sub: who.sub }], subject: { entityId: order.order_id },
    dedupeScope: order.order_id, channels: ["push"],
  });
}
