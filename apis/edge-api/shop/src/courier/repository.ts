// Courier: send by hand (134 B-09, research R6). Courier orders' packages are packed like any other, then taken to the
// courier by the warehouse and marked Sent, with one optional tracking link. Every statement is keyed on the caller's
// warehouse. Sent writes the state, the columns, an event, and one hand-over per live bag through the ONE hand-over
// writer (`recordHandovers`, step `courier_handover`) - in one transaction.

import { query, withTransaction } from "@effy/edge-shared";
import { recordHandovers } from "@effy/edge-shared/labels";
import { tellSentByCourier } from "@effy/edge-shared/notifications";
import { realOrderSql } from "@effy/edge-shared/review";

import { appendEvent } from "../fulfillments/repository";
import { FulfillmentError } from "../fulfillments/types";

/** How far back "Sent recently" reaches. */
export const SENT_RECENT_DAYS = 14;

export interface ToSendRow {
  fulfillment_id: string;
  order_number: string;
  paid_at: Date;
  bag_count: number;
  delivery_address: Record<string, unknown> | null;
}

/** Ready courier packages of this warehouse, oldest paid first, with the address for the parcel. */
export async function readToSend(shopId: string): Promise<ToSendRow[]> {
  const res = await query<ToSendRow>(
    `SELECT sf.id::text AS fulfillment_id, o.order_number, COALESCE(o.placed_at, o.created_at) AS paid_at,
            (SELECT count(*)::int FROM public.package_parcel pp WHERE pp.shop_fulfillment_id = sf.id AND pp.voided_at IS NULL) AS bag_count,
            o.delivery_address
       FROM public.shop_fulfillment sf
       JOIN public."order" o ON o.id = sf.order_id
      WHERE sf.shop_id = $1::uuid AND sf.status = 'ready_for_pickup' AND o.delivery_type = 'courier' AND ${realOrderSql("o")}
      ORDER BY COALESCE(o.placed_at, o.created_at), o.order_number`,
    [shopId],
  );
  return res.rows;
}

export interface SentRow {
  fulfillment_id: string;
  order_number: string;
  sent_at: Date;
  sent_by: string | null;
  tracking_url: string | null;
}

/** Sent in the last fortnight, newest first. */
export async function readSent(shopId: string): Promise<SentRow[]> {
  const res = await query<SentRow>(
    `SELECT sf.id::text AS fulfillment_id, o.order_number, sf.courier_sent_at AS sent_at, ss.name AS sent_by,
            sf.courier_tracking_url AS tracking_url
       FROM public.shop_fulfillment sf
       JOIN public."order" o ON o.id = sf.order_id
       LEFT JOIN public.shop_staff ss ON ss.id = sf.courier_sent_by_staff_id
      WHERE sf.shop_id = $1::uuid AND sf.courier_sent_at IS NOT NULL
        AND sf.courier_sent_at > now() - make_interval(days => $2)
      ORDER BY sf.courier_sent_at DESC, sf.id`,
    [shopId, SENT_RECENT_DAYS],
  );
  return res.rows;
}

export type SentOutcome = { kind: "sent"; orderId: string } | { kind: "link_changed"; orderId: string };

/**
 * Marks a Ready courier package Sent (or corrects the link of one already sent), under the package's row lock. A
 * refusal is named: `not_courier`, `not_ready`, `already_cancelled`.
 */
export async function markSent(
  fulfillmentId: string,
  shopId: string,
  staffId: string,
  trackingUrl: string | null,
  changeId: string,
): Promise<SentOutcome> {
  return withTransaction(async (tx) => {
    const row = (
      await tx.query<{ status: string; order_id: string; delivery_type: string | null }>(
        `SELECT sf.status, sf.order_id::text AS order_id, o.delivery_type
           FROM public.shop_fulfillment sf JOIN public."order" o ON o.id = sf.order_id
          WHERE sf.id = $1 AND sf.shop_id = $2
          FOR UPDATE OF sf`,
        [fulfillmentId, shopId],
      )
    ).rows[0];
    if (!row) throw new FulfillmentError("not_found", "package not found");
    if (row.delivery_type !== "courier") {
      throw new FulfillmentError("conflict", "only a courier order is sent by hand", undefined, "not_courier");
    }
    if (row.status === "cant_supply" || row.status === "withdrawn") {
      throw new FulfillmentError("conflict", "this order was cancelled", undefined, "already_cancelled");
    }

    if (row.status === "sent_by_courier") {
      await tx.query(
        `UPDATE public.shop_fulfillment SET courier_tracking_url = $2, updated_at = now() WHERE id = $1`,
        [fulfillmentId, trackingUrl],
      );
      await appendEvent(tx, { fulfillmentId, actorStaffId: staffId, eventType: "tracking_changed", detail: trackingUrl });
      return { kind: "link_changed", orderId: row.order_id };
    }
    if (row.status !== "ready_for_pickup") {
      throw new FulfillmentError("conflict", "pack it and mark it ready first", undefined, "not_ready");
    }

    await tx.query(
      `UPDATE public.shop_fulfillment
          SET status = 'sent_by_courier', courier_sent_at = now(), courier_sent_by_staff_id = $2,
              courier_tracking_url = $3, state_changed_at = now(), updated_at = now()
        WHERE id = $1`,
      [fulfillmentId, staffId, trackingUrl],
    );
    await appendEvent(tx, { fulfillmentId, actorStaffId: staffId, eventType: "state_changed", fromStatus: "ready_for_pickup", toStatus: "sent_by_courier" });
    await appendEvent(tx, { fulfillmentId, actorStaffId: staffId, eventType: "courier_sent", detail: trackingUrl });

    // Every live bag went to the courier: one hand-over each, through the one writer.
    const bags = (
      await tx.query<{ id: string }>(
        `SELECT id::text FROM public.package_parcel WHERE shop_fulfillment_id = $1 AND voided_at IS NULL`,
        [fulfillmentId],
      )
    ).rows;
    await recordHandovers(tx, {
      step: "courier_handover",
      actor: { kind: "shop_staff", staffId },
      changeId,
      parcels: bags.map((b) => ({ parcelId: b.id, method: "manual" as const })),
      allowed: new Map(bags.map((b) => [b.id, fulfillmentId])),
    });

    // Once per order, when its last courier part has gone (Clarification 1).
    await tellSentByCourier(tx, row.order_id);
    return { kind: "sent", orderId: row.order_id };
  });
}
