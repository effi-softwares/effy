/**
 * 133: THE ONE WRITER of an order's delivery day after the intent wrote it, and of `order_delivery_day_change`
 * (append-only by grant). Used by staff's "Change day" (orders service), by finalize when a payment completes after
 * its day has passed (research R3), and (135) by the retry after a failed drop once its bags are back (`retry`). The
 * caller judges whether the day is allowed (`judgeDay` / `staffDayRange`); this writes, records and tells the customer,
 * in the caller's transaction, and takes the order off a route it has not been picked up on (135 R7: `releaseOrder`). A
 * plain writer: it never refuses (staff's route refuses while a driver has the bags). It does not announce the order:
 * the caller does, after commit (`announceOrder`).
 */

import type { Queryable } from "../lib/db";
import { notify } from "../notifications/notify";
import { releaseOrder } from "../routing/release";
import { clearWaiting } from "../routing/store";

/** Who moved the day: staff (with a reason), checkout (paid after the day), or the retry after a failed drop (135). */
export type DayChangeActor = { kind: "staff"; sub: string; reason: string } | { kind: "checkout" } | { kind: "retry" };

export interface DayChangeResult {
  changeId: string;
  fromDate: string;
  toDate: string;
}

/** An order that is not an Effy order with a day cannot have its day changed. */
export class NoDeliveryDayError extends Error {
  constructor(orderId: string) {
    super(`delivery: order ${orderId} has no delivery day to change`);
    this.name = "NoDeliveryDayError";
  }
}

/**
 * Moves `orderId` to `toDate`. Locks the order row first, so two changes serialise and `fromDate` is true. Returns null
 * when the order is already on `toDate` (nothing written, nobody told).
 */
export async function changeDeliveryDay(
  tx: Queryable,
  input: { orderId: string; toDate: string; actor: DayChangeActor },
): Promise<DayChangeResult | null> {
  const row = (
    await tx.query<{ delivery_date: string | null; delivery_type: string | null }>(
      `SELECT delivery_date::text AS delivery_date, delivery_type FROM public."order" WHERE id = $1 FOR UPDATE`,
      [input.orderId],
    )
  ).rows[0];
  if (!row || row.delivery_type !== "effy" || row.delivery_date === null) throw new NoDeliveryDayError(input.orderId);
  if (row.delivery_date === input.toDate) return null;

  await tx.query(`UPDATE public."order" SET delivery_date = $2::date, updated_at = now() WHERE id = $1`, [input.orderId, input.toDate]);
  // 135: a planned drop on the old day comes off its route; the order waits for a run on its new day.
  await releaseOrder(tx, input.orderId, "day_changed");
  await clearWaiting(tx, input.orderId);
  const staff = input.actor.kind === "staff" ? input.actor : null;
  const changeId = (
    await tx.query<{ id: string }>(
      `INSERT INTO public.order_delivery_day_change (order_id, from_date, to_date, actor_kind, actor_sub, reason)
       VALUES ($1, $2::date, $3::date, $4, $5, $6) RETURNING id::text AS id`,
      [input.orderId, row.delivery_date, input.toDate, input.actor.kind, staff?.sub ?? null, staff ? staff.reason.trim() : null],
    )
  ).rows[0]!.id;

  // "Your delivery day changed": the lock screen never shows the date (public); the email and the order do.
  const who = (
    await tx.query<{ sub: string; email: string | null }>(
      `SELECT c.cognito_sub AS sub, c.email FROM public."order" o JOIN public.customer c ON c.id = o.customer_id WHERE o.id = $1`,
      [input.orderId],
    )
  ).rows;
  await notify(tx, {
    type: "order_delivery_changed", recipients: who, subject: { entityId: changeId, orderId: input.orderId },
    dedupeScope: changeId, channels: ["push", "email"],
  });

  return { changeId, fromDate: row.delivery_date, toDate: input.toDate };
}
