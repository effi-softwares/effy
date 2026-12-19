// A driver's latest location (135, research R6; FR-064-FR-066): one row per driver, written only while they are on
// duty, never a trail. The duty writer forgets it when duty ends; 131's departure erasure deletes it.

import type { Queryable } from "../lib/db";

export interface LocationInput {
  lat: number;
  lng: number;
  accuracyM?: number | null;
  /** When the phone read it (ISO); a time in the future or unreadable is taken as now. */
  at?: string | null;
}

/** A plausible fix: a real latitude and longitude, a non-negative accuracy. */
export function validLocation(v: unknown): LocationInput | null {
  if (typeof v !== "object" || v === null) return null;
  const l = v as Record<string, unknown>;
  const lat = typeof l.lat === "number" ? l.lat : Number.NaN;
  const lng = typeof l.lng === "number" ? l.lng : Number.NaN;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  const acc = typeof l.accuracyM === "number" && Number.isFinite(l.accuracyM) && l.accuracyM >= 0 ? Math.round(l.accuracyM) : null;
  return { lat, lng, accuracyM: acc, at: typeof l.at === "string" ? l.at : null };
}

/**
 * Keeps the newest fix of an on-duty driver (an older one arriving late changes nothing). Off duty: nothing stored.
 * Returns whether it was stored.
 */
export async function recordLocation(tx: Queryable, driverId: string, loc: LocationInput, now: Date = new Date()): Promise<boolean> {
  const t = loc.at ? Date.parse(loc.at) : Number.NaN;
  const at = Number.isFinite(t) && t <= now.getTime() + 60_000 ? new Date(t) : now;
  const r = await tx.query(
    `INSERT INTO public.driver_location (driver_id, latitude, longitude, accuracy_m, recorded_at)
     SELECT $1, round($2::numeric, 6), round($3::numeric, 6), $4, $5::timestamptz
      WHERE EXISTS (SELECT 1 FROM public.driver_duty_session s WHERE s.driver_id = $1 AND s.ended_at IS NULL)
     ON CONFLICT (driver_id) DO UPDATE
        SET latitude = EXCLUDED.latitude, longitude = EXCLUDED.longitude, accuracy_m = EXCLUDED.accuracy_m,
            recorded_at = EXCLUDED.recorded_at
      WHERE public.driver_location.recorded_at <= EXCLUDED.recorded_at`,
    [driverId, loc.lat, loc.lng, loc.accuracyM ?? null, at.toISOString()],
  );
  return (r.rowCount ?? 0) > 0;
}

/**
 * Forgets where a driver is (135): when their shift ends (`endDuty`) and when they are suspended or leave (fleet's status
 * change). Only the latest fix is ever kept, so this leaves nothing behind.
 */
export async function forgetLocation(tx: Queryable, driverId: string): Promise<void> {
  await tx.query(`DELETE FROM public.driver_location WHERE driver_id = $1`, [driverId]);
}
