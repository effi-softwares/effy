// 135: Settings › Routing - drivers' quarters and the route engine's values, on the delivery settings row. Every save
// writes its audit row in the same transaction.
import type { RoutingSettingsDTO } from "@effy/shared-types";
import { query, withTransaction, type Queryable } from "@effy/edge-shared";

interface Row {
  quarters_address: string | null;
  quarters_latitude: string | null;
  quarters_longitude: string | null;
  max_stops_per_route: number;
  average_speed_kmh: string;
  minutes_per_pickup: string;
  minutes_per_drop: string;
  road_factor: string;
  balance_weight: string;
  exceptions_alert_threshold: number;
  location_fresh_minutes: number;
}

export async function readRouting(q: Queryable = { query: (t, v) => query(t, v) }): Promise<RoutingSettingsDTO | null> {
  const r = (
    await q.query<Row>(
      `SELECT quarters_address, quarters_latitude::text, quarters_longitude::text, max_stops_per_route, average_speed_kmh::text,
              minutes_per_pickup::text, minutes_per_drop::text, road_factor::text, balance_weight::text, exceptions_alert_threshold,
              location_fresh_minutes
         FROM public.delivery_settings WHERE id = 1`,
    )
  ).rows[0];
  if (!r) return null;
  return {
    quarters: r.quarters_latitude !== null && r.quarters_longitude !== null
      ? { address: r.quarters_address, lat: Number(r.quarters_latitude), lng: Number(r.quarters_longitude) }
      : null,
    maxStopsPerRoute: r.max_stops_per_route,
    averageSpeedKmh: Number(r.average_speed_kmh),
    minutesPerPickup: Number(r.minutes_per_pickup),
    minutesPerDrop: Number(r.minutes_per_drop),
    roadFactor: Number(r.road_factor),
    balanceWeight: Number(r.balance_weight),
    exceptionsAlertThreshold: r.exceptions_alert_threshold,
    locationFreshMinutes: r.location_fresh_minutes,
  };
}

export async function saveRouting(input: RoutingSettingsDTO, sub: string): Promise<void> {
  await withTransaction(async (tx) => {
    const done = await tx.query(
      `UPDATE public.delivery_settings
          SET quarters_address = $1, quarters_latitude = $2, quarters_longitude = $3, max_stops_per_route = $4,
              average_speed_kmh = $5, minutes_per_pickup = $6, minutes_per_drop = $7, road_factor = $8, balance_weight = $9,
              exceptions_alert_threshold = $10, location_fresh_minutes = $11, updated_by = $12, updated_at = now()
        WHERE id = 1`,
      [
        input.quarters?.address ?? null, input.quarters?.lat ?? null, input.quarters?.lng ?? null, input.maxStopsPerRoute,
        input.averageSpeedKmh, input.minutesPerPickup, input.minutesPerDrop, input.roadFactor, input.balanceWeight,
        input.exceptionsAlertThreshold, input.locationFreshMinutes, sub,
      ],
    );
    if ((done.rowCount ?? 0) === 0) throw new Error("routing: the delivery settings row is missing");
    await tx.query(
      `INSERT INTO admin.audit_log (actor_sub, action, target_type, target_id, detail)
       VALUES ($1, 'delivery_routing.update', 'delivery_settings', NULL, $2::jsonb)`,
      [sub, JSON.stringify(input)],
    );
  });
}
