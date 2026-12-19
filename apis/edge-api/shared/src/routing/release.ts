// Leaving a route before pickup (135, research R7). One function, called by every writer that changes an order in a way
// that takes it off its route: the warehouse's reopen, the one cancellation, the one day writer, and back-office's move
// to waiting (release.guard.test.ts). A route that has not started can be released whole (off duty, midnight).

import { afterCommit, type Queryable } from "../lib/db";
import { announceDispatch } from "../live/dispatch";
import { deleteRoute, removeStop, removeUnneededPickups, tellDriver, finishRouteIfSettled, type RemovedReason } from "./store";

export type ReleaseOutcome = "released" | "not_on_a_route" | "picked_up";

interface LiveDrop {
  stop_id: string;
  route_id: string;
  route_status: string;
  driver_id: string;
  driver_sub: string;
  picked: boolean;
}

/**
 * Takes the order's live drop off its route - when no bag of the order has been picked up on that route - with any
 * pickup it no longer needs. The driver is told (`route_changed`, or `route_withdrawn` when nothing is left, which
 * removes a not-started route). After a pickup nothing changes here: the caller refuses or the bags come back.
 */
export async function releaseOrder(tx: Queryable, orderId: string, cause: RemovedReason): Promise<ReleaseOutcome> {
  const drop = (
    await tx.query<LiveDrop>(
      `SELECT s.id::text AS stop_id, r.id::text AS route_id, r.status AS route_status, r.driver_id::text, d.cognito_sub AS driver_sub,
              EXISTS (SELECT 1 FROM public.package_handover h JOIN public.shop_fulfillment sf ON sf.id = h.shop_fulfillment_id
                       WHERE h.route_id = r.id AND h.step = 'pickup' AND sf.order_id = s.order_id) AS picked
         FROM public.route_stop s
         JOIN public.route r ON r.id = s.route_id
         JOIN public.driver d ON d.id = r.driver_id
        WHERE s.order_id = $1 AND s.kind = 'drop' AND s.status IN ('pending', 'arrived')
        FOR UPDATE OF s, r`,
      [orderId],
    )
  ).rows[0];
  if (!drop) return "not_on_a_route";
  if (drop.picked) return "picked_up";
  await removeStop(tx, drop.stop_id, cause);
  await removeUnneededPickups(tx, drop.route_id, cause);
  await afterRouteShrank(tx, drop, cause);
  return "released";
}

async function afterRouteShrank(tx: Queryable, drop: LiveDrop, cause: RemovedReason): Promise<void> {
  const left = (
    await tx.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM public.route_stop WHERE route_id = $1 AND kind = 'drop' AND status IN ('pending', 'arrived')`,
      [drop.route_id],
    )
  ).rows[0]!.n;
  if (left === 0 && drop.route_status === "planned") {
    await tellDriver(tx, drop.driver_sub, "route_withdrawn", drop.route_id, `withdrawn:${cause}`);
    await deleteRoute(tx, drop.route_id);
  } else {
    if (drop.route_status === "started") await finishRouteIfSettled(tx, drop.route_id);
    await tellDriver(tx, drop.driver_sub, "route_changed", drop.route_id, `released:${drop.stop_id}`);
  }
  await afterCommit(tx, () => announceDispatch([drop.driver_id]));
}

/**
 * Releases a route that has not started (FR-030a): every drop goes back to waiting, the route is removed and its driver
 * told. Called when its driver goes off duty and by the planner's midnight pass. A started route is left alone.
 */
export async function releaseRoute(tx: Queryable, routeId: string, cause: Extract<RemovedReason, "driver_off_duty" | "day_over">): Promise<boolean> {
  const r = (
    await tx.query<{ driver_id: string; driver_sub: string }>(
      `SELECT r.driver_id::text, d.cognito_sub AS driver_sub
         FROM public.route r JOIN public.driver d ON d.id = r.driver_id
        WHERE r.id = $1 AND r.status = 'planned'
        FOR UPDATE OF r`,
      [routeId],
    )
  ).rows[0];
  if (!r) return false;
  await tellDriver(tx, r.driver_sub, "route_withdrawn", routeId, `withdrawn:${cause}`);
  await deleteRoute(tx, routeId);
  await afterCommit(tx, () => announceDispatch([r.driver_id]));
  return true;
}
