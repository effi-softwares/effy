// A failed drop's bags back in their warehouse (135, research R10). Called by B's return scan inside its transaction,
// for the packages that just became `returned`. It is the one place an order goes on from there: tried again on its
// next delivery day (the one day writer, actor `retry`) when every package is back - or, at the attempts limit, each
// package becomes "Could not deliver" (the warehouse disposes of it). Return stops whose bags are all back are done.

import type { Queryable } from "../lib/db";
import { changeDeliveryDay } from "../delivery/day-change";
import { loadDayInputs, nextDeliveryDay } from "../delivery/days";
import { finishRouteIfSettled, finishStop } from "./store";

export interface AfterReturn {
  /** Orders moved to a new day. */
  retried: Array<{ orderId: string; toDate: string }>;
  /** Packages that became Could not deliver. */
  couldNotDeliver: string[];
  /** Routes whose return stops (or whole route) finished; their drivers' screens change. */
  driverIds: string[];
}

export async function afterReturnScan(tx: Queryable, packageIds: readonly string[], now: Date): Promise<AfterReturn> {
  const out: AfterReturn = { retried: [], couldNotDeliver: [], driverIds: [] };
  if (packageIds.length === 0) return out;
  const packages = (
    await tx.query<{ id: string; order_id: string; shop_id: string; cnd: boolean; status: string }>(
      `SELECT sf.id::text, sf.order_id::text, sf.shop_id::text, o.could_not_deliver_at IS NOT NULL AS cnd, sf.status
         FROM public.shop_fulfillment sf JOIN public."order" o ON o.id = sf.order_id
        WHERE sf.id = ANY($1::uuid[])
        ORDER BY sf.order_id
        FOR UPDATE OF o`,
      [packageIds],
    )
  ).rows;

  // At the attempts limit: back means "dispose" (B's edge returned → could_not_deliver).
  const disposed = packages.filter((p) => p.cnd && p.status === "returned").map((p) => p.id);
  if (disposed.length > 0) {
    const moved = (
      await tx.query<{ id: string }>(
        `UPDATE public.shop_fulfillment SET status = 'could_not_deliver', state_changed_at = now(), updated_at = now()
          WHERE id = ANY($1::uuid[]) AND status = 'returned' RETURNING id::text`,
        [disposed],
      )
    ).rows.map((r) => r.id);
    await tx.query(
      `INSERT INTO public.fulfillment_event (shop_fulfillment_id, event_type, from_status, to_status)
       SELECT x, 'state_changed', 'returned', 'could_not_deliver' FROM unnest($1::uuid[]) x`,
      [moved],
    );
    out.couldNotDeliver.push(...moved);
  }

  // Every package back: the order is tried again on its next delivery day (the daily limit ignored - it was sold).
  for (const orderId of [...new Set(packages.filter((p) => !p.cnd).map((p) => p.order_id))]) {
    const live = (
      await tx.query<{ status: string; shop_id: string }>(
        `SELECT status, shop_id::text FROM public.shop_fulfillment WHERE order_id = $1 AND status NOT IN ('cant_supply', 'withdrawn')`,
        [orderId],
      )
    ).rows;
    if (live.length === 0 || !live.every((p) => p.status === "returned")) continue;
    const inputs = await loadDayInputs(tx, live.map((p) => p.shop_id), now);
    const day = nextDeliveryDay(now, inputs, { ignoreLimit: true });
    if (!day) continue;
    const changed = await changeDeliveryDay(tx, { orderId, toDate: day, actor: { kind: "retry" } });
    out.retried.push({ orderId, toDate: changed?.toDate ?? day });
  }

  // Return stops at these warehouses whose bags are all back are done; a route with nothing left is finished.
  const shops = [...new Set(packages.map((p) => p.shop_id))];
  const stops = (
    await tx.query<{ id: string; route_id: string; driver_id: string }>(
      `SELECT s.id::text, s.route_id::text, r.driver_id::text
         FROM public.route_stop s JOIN public.route r ON r.id = s.route_id
        WHERE s.kind = 'return' AND s.status IN ('pending', 'arrived') AND s.shop_id = ANY($1::uuid[])
          AND NOT EXISTS (SELECT 1 FROM public.package_handover h JOIN public.shop_fulfillment sf ON sf.id = h.shop_fulfillment_id
                           WHERE h.route_id = s.route_id AND h.step = 'pickup' AND sf.shop_id = s.shop_id AND sf.status = 'returning')
        FOR UPDATE OF s`,
      [shops],
    )
  ).rows;
  for (const st of stops) {
    await finishStop(tx, st.id, "done", null);
    await finishRouteIfSettled(tx, st.route_id);
    out.driverIds.push(st.driver_id);
  }
  return out;
}
