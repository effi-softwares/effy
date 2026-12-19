// 133: the delivery settings singleton and the closed dates. Every mutation writes its audit row in the same
// transaction; moving the pricing point recalculates the list's computed distances in that transaction too.
import type { ClosedDateDTO, DeliverySettingsDTO, DeliverySettingsInput, DistanceRecomputeDTO } from "@effy/shared-types";
import { query, withTransaction, type Queryable } from "@effy/edge-shared";

interface SettingsRow {
  cutoff: string;
  daily_order_limit: number;
  days_ahead: number;
  attempts_limit: number;
  closed_weekdays: number[];
  courier_offered: boolean;
  courier_estimate: string;
  pricing_latitude: string;
  pricing_longitude: string;
  cost_driver_per_hour: string;
  cost_van_per_hour: string;
  cost_drops_per_hour: string;
  vehicle_check_required: boolean;
  run_times: string[];
}

const SELECT_SETTINGS = `
SELECT ARRAY(SELECT to_char(t, 'HH24:MI') FROM unnest(run_times) t ORDER BY t) AS run_times,
       to_char(cutoff_time, 'HH24:MI') AS cutoff, daily_order_limit, days_ahead, attempts_limit, closed_weekdays,
       courier_offered, courier_estimate, pricing_latitude::text, pricing_longitude::text,
       cost_driver_per_hour::text, cost_van_per_hour::text, cost_drops_per_hour::text, vehicle_check_required
  FROM public.delivery_settings WHERE id = 1`;

/** Closed dates from today (Effy's clock), with the paid Effy orders already on each. */
const SELECT_CLOSED = (tz: string) => `
SELECT c.day::text AS day, c.note,
       (SELECT count(*)::int FROM public."order" o
         WHERE o.delivery_date = c.day AND o.delivery_type = 'effy' AND o.status = 'paid' AND o.review IS NULL) AS paid_orders
  FROM public.delivery_closed_date c
 WHERE c.day >= (now() AT TIME ZONE '${tz}')::date
 ORDER BY c.day`;

/** F5: what a drop costs, for the simulator only. */
export function costPerDrop(driver: string, van: string, drops: string): string {
  const d = Number(drops);
  return d > 0 ? ((Number(driver) + Number(van)) / d).toFixed(2) : "0.00";
}

export async function readSettings(tz: string, q: Queryable = { query: (t, v) => query(t, v) }): Promise<DeliverySettingsDTO | null> {
  const r = (await q.query<SettingsRow>(SELECT_SETTINGS)).rows[0];
  if (!r) return null;
  const closed = (await q.query<{ day: string; note: string | null; paid_orders: number }>(SELECT_CLOSED(tz))).rows;
  return {
    runTimes: r.run_times,
    cutoffTime: r.cutoff,
    dailyOrderLimit: r.daily_order_limit,
    daysAhead: r.days_ahead,
    attemptsLimit: r.attempts_limit,
    closedWeekdays: r.closed_weekdays.map(Number).sort((a, b) => a - b),
    closedDates: closed.map((c): ClosedDateDTO => ({ day: c.day, note: c.note, paidOrders: c.paid_orders })),
    courierOffered: r.courier_offered,
    courierEstimate: r.courier_estimate,
    pricingPoint: { latitude: r.pricing_latitude, longitude: r.pricing_longitude },
    costModel: { driverPerHour: r.cost_driver_per_hour, vanPerHour: r.cost_van_per_hour, dropsPerHour: r.cost_drops_per_hour },
    costPerDrop: costPerDrop(r.cost_driver_per_hour, r.cost_van_per_hour, r.cost_drops_per_hour),
    vehicleCheckRequired: r.vehicle_check_required,
  };
}

/** Saves every editable field; returns what the pricing point's move did to the distances, or undefined. */
export async function saveSettings(input: DeliverySettingsInput, actorSub: string): Promise<DistanceRecomputeDTO | undefined> {
  return withTransaction(async (client) => {
    const before = (
      await client.query<{ pricing_latitude: string; pricing_longitude: string }>(
        `SELECT pricing_latitude::text, pricing_longitude::text FROM public.delivery_settings WHERE id = 1 FOR UPDATE`,
      )
    ).rows[0];
    await client.query(
      `UPDATE public.delivery_settings
          SET cutoff_time = $1::time, daily_order_limit = $2, days_ahead = $3, attempts_limit = $4,
              closed_weekdays = $5::smallint[], courier_offered = $6, courier_estimate = $7,
              pricing_latitude = $8::numeric, pricing_longitude = $9::numeric,
              cost_driver_per_hour = $10::numeric, cost_van_per_hour = $11::numeric, cost_drops_per_hour = $12::numeric,
              vehicle_check_required = $13, updated_by = $14, updated_at = now(),
              run_times = $15::time[]
        WHERE id = 1`,
      [
        input.cutoffTime, input.dailyOrderLimit, input.daysAhead, input.attemptsLimit, input.closedWeekdays,
        input.courierOffered, input.courierEstimate, input.pricingPoint.latitude, input.pricingPoint.longitude,
        input.costModel.driverPerHour, input.costModel.vanPerHour, input.costModel.dropsPerHour,
        input.vehicleCheckRequired, actorSub, input.runTimes,
      ],
    );
    await client.query(
      `INSERT INTO admin.audit_log (actor_sub, action, target_type, target_id, detail)
       VALUES ($1, 'delivery_settings.update', 'delivery_settings', NULL, $2::jsonb)`,
      [actorSub, JSON.stringify(input)],
    );

    const after = (
      await client.query<{ pricing_latitude: string; pricing_longitude: string }>(
        `SELECT pricing_latitude::text, pricing_longitude::text FROM public.delivery_settings WHERE id = 1`,
      )
    ).rows[0]!;
    // Compared as stored, so "-37.8136" and "-37.813600" are the same point.
    const moved = !before || before.pricing_latitude !== after.pricing_latitude || before.pricing_longitude !== after.pricing_longitude;
    if (!moved) return undefined;

    const computed = (await client.query<{ n: string }>(`SELECT count(*)::text AS n FROM public.delivery_zone_postcode WHERE distance_source = 'computed'`)).rows[0]!;
    const recomputed = await client.query(
      `UPDATE public.delivery_zone_postcode zp
          SET distance_km = d.km, updated_at = now()
         FROM (SELECT postcode, public.coverage_computed_distance_km(postcode) AS km
                 FROM public.delivery_zone_postcode WHERE distance_source = 'computed') d
        WHERE d.postcode = zp.postcode AND d.km IS NOT NULL AND d.km IS DISTINCT FROM zp.distance_km`,
    );
    const flagged = await client.query(
      `UPDATE public.delivery_zone_postcode SET distance_review = true, updated_at = now() WHERE distance_source = 'manual'`,
    );
    const result = {
      recomputed: recomputed.rowCount ?? 0,
      unchanged: Number(computed.n) - (recomputed.rowCount ?? 0),
      manualFlagged: flagged.rowCount ?? 0,
    };
    await client.query(
      `INSERT INTO admin.audit_log (actor_sub, action, target_type, target_id, detail)
       VALUES ($1, 'coverage.pricing_point_recompute', 'coverage', NULL, $2::jsonb)`,
      [actorSub, JSON.stringify({ before: before ?? null, after, ...result })],
    );
    return result;
  });
}

/** False when the day is already closed. */
export async function addClosedDate(day: string, note: string | null, actorSub: string): Promise<boolean> {
  return withTransaction(async (client) => {
    const ins = await client.query(
      `INSERT INTO public.delivery_closed_date (day, note, created_by) VALUES ($1::date, $2, $3) ON CONFLICT (day) DO NOTHING`,
      [day, note, actorSub],
    );
    if ((ins.rowCount ?? 0) === 0) return false;
    await client.query(
      `INSERT INTO admin.audit_log (actor_sub, action, target_type, target_id, detail)
       VALUES ($1, 'delivery_closed_date.added', 'delivery_settings', NULL, $2::jsonb)`,
      [actorSub, JSON.stringify({ day, note })],
    );
    return true;
  });
}

/** Removing a day that was not closed changes nothing. */
export async function removeClosedDate(day: string, actorSub: string): Promise<void> {
  await withTransaction(async (client) => {
    const del = await client.query(`DELETE FROM public.delivery_closed_date WHERE day = $1::date`, [day]);
    if ((del.rowCount ?? 0) === 0) return;
    await client.query(
      `INSERT INTO admin.audit_log (actor_sub, action, target_type, target_id, detail)
       VALUES ($1, 'delivery_closed_date.removed', 'delivery_settings', NULL, $2::jsonb)`,
      [actorSub, JSON.stringify({ day })],
    );
  });
}
