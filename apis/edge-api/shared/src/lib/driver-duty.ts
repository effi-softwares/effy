/**
 * A driver is on duty while they have an open duty session (`ended_at IS NULL`); a partial unique index allows one per
 * driver. One copy, read by fleet's driver lists and the message audiences (112). Expects the driver aliased `d`.
 */
export const ON_DUTY_EXISTS = `EXISTS (
  SELECT 1 FROM public.driver_duty_session s
   WHERE s.driver_id = d.id AND s.ended_at IS NULL
)`;

import type { Queryable } from "./db";
import { forgetLocation } from "../routing/location";
import { releaseRoute } from "../routing/release";

/** 409 `route_unfinished`: the driver still has bags on board or a return stop open (135 FR-030). */
export class RouteUnfinishedError extends Error {
  constructor() {
    super("Finish your route first - you still have bags");
    this.name = "RouteUnfinishedError";
  }
}

/**
 * Bags on board: a package picked up on the driver's started route that is still with them or on its way back, or an
 * open return stop on it.
 */
export async function routeUnfinished(tx: Queryable, driverId: string): Promise<boolean> {
  const r = await tx.query<{ busy: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM public.route r
        WHERE r.driver_id = $1 AND r.status = 'started'
          AND (EXISTS (SELECT 1 FROM public.package_handover h JOIN public.shop_fulfillment sf ON sf.id = h.shop_fulfillment_id
                        WHERE h.route_id = r.id AND h.step = 'pickup' AND sf.status IN ('with_driver', 'returning'))
               OR EXISTS (SELECT 1 FROM public.route_stop s
                           WHERE s.route_id = r.id AND s.kind = 'return' AND s.status IN ('pending', 'arrived')))) AS busy`,
    [driverId],
  );
  return r.rows[0]?.busy === true;
}

/**
 * THE ONE DUTY ENDING (135): refuses while bags are on board; a route not yet started goes back to dispatch (FR-030a);
 * the session closes and the driver's location is forgotten (FR-065). Names the session when back-office ends one.
 * Returns the driver whose duty ended, or null when nothing was open.
 */
export async function endDuty(tx: Queryable, who: { driverId: string } | { sessionId: string }): Promise<string | null> {
  const session = (
    await tx.query<{ id: string; driver_id: string }>(
      "driverId" in who
        ? `SELECT id::text, driver_id::text FROM public.driver_duty_session WHERE driver_id = $1 AND ended_at IS NULL FOR UPDATE`
        : `SELECT id::text, driver_id::text FROM public.driver_duty_session WHERE id = $1 AND ended_at IS NULL FOR UPDATE`,
      ["driverId" in who ? who.driverId : who.sessionId],
    )
  ).rows[0];
  if (!session) return null;
  if (await routeUnfinished(tx, session.driver_id)) throw new RouteUnfinishedError();
  const planned = (
    await tx.query<{ id: string }>(`SELECT id::text FROM public.route WHERE driver_id = $1 AND status = 'planned'`, [session.driver_id])
  ).rows;
  for (const r of planned) await releaseRoute(tx, r.id, "driver_off_duty");
  await tx.query(`UPDATE public.driver_duty_session SET ended_at = now() WHERE id = $1`, [session.id]);
  await forgetLocation(tx, session.driver_id);
  return session.driver_id;
}
