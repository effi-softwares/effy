// A route's page in back-office (135): its summary and every stop. Its activity is the drawer's (`/activity`, 104).

import type { DeliveryFailureReason, ProofMethod, RouteDetailDTO, RouteStopDetailDTO, RouteStopKind, RouteStopStatus, StopRemovedReason } from "@effy/shared-types";
import { OPERATING_TZ } from "@effy/shared-types";
import type { Queryable } from "@effy/edge-shared";
import { realRouteSql } from "@effy/edge-shared/review";

import { ROUTE_SUMMARY, toSummary, type SummaryRow } from "../runs/repository";

export async function routeDetail(db: Queryable, routeId: string): Promise<RouteDetailDTO | null> {
  const r = (
    await db.query<SummaryRow & { run_date: string | null; created: string; run_time: string | null; started_at: Date | null; finished_at: Date | null; ended_at: Date | null; ended_reason: string | null }>(
      `SELECT x.*, dr.run_date::text AS run_date, to_char(dr.run_time, 'HH24:MI') AS run_time,
              ((rr.created_at AT TIME ZONE '${OPERATING_TZ}')::date)::text AS created,
              rr.started_at, rr.finished_at, rr.ended_at, rr.ended_reason
         FROM (${ROUTE_SUMMARY} WHERE r.id = $1 AND ${realRouteSql("r")}) x
         JOIN public.route rr ON rr.id = x.id::uuid
         LEFT JOIN public.delivery_run dr ON dr.id = rr.run_id`,
      [routeId],
    )
  ).rows[0];
  if (!r) return null;
  const stops = (
    await db.query<{
      id: string; seq: number; kind: RouteStopKind; status: RouteStopStatus; removed_reason: StopRemovedReason | null; shop: string | null;
      order_id: string | null; order_number: string | null; suburb: string | null; postcode: string | null; bags: number;
      arrived_at: Date | null; finished_at: Date | null; fail_reason: DeliveryFailureReason | null; proof_method: ProofMethod | null; proof_media: boolean;
    }>(
      `SELECT s.id::text, s.seq, s.kind, s.status, s.removed_reason, sh.name AS shop, s.order_id::text, o.order_number,
              o.delivery_address ->> 'city' AS suburb, o.delivery_address ->> 'postalCode' AS postcode,
              CASE WHEN s.kind = 'drop' THEN
                (SELECT count(*)::int FROM public.package_parcel p JOIN public.shop_fulfillment sf ON sf.id = p.shop_fulfillment_id
                  WHERE sf.order_id = s.order_id AND p.voided_at IS NULL AND sf.status NOT IN ('cant_supply', 'withdrawn'))
              ELSE
                (SELECT count(*)::int FROM public.package_parcel p JOIN public.shop_fulfillment sf ON sf.id = p.shop_fulfillment_id
                   JOIN public.route_stop d ON d.order_id = sf.order_id AND d.route_id = s.route_id AND d.kind = 'drop' AND d.status <> 'removed'
                  WHERE sf.shop_id = s.shop_id AND p.voided_at IS NULL)
              END AS bags,
              s.arrived_at, s.finished_at, da.reason AS fail_reason, dp.method AS proof_method,
              (dp.media_key IS NOT NULL OR da.photo_key IS NOT NULL) AS proof_media
         FROM public.route_stop s
         LEFT JOIN public.shop sh ON sh.id = s.shop_id
         LEFT JOIN public."order" o ON o.id = s.order_id
         LEFT JOIN public.delivery_proof dp ON dp.stop_id = s.id
         LEFT JOIN public.delivery_attempt da ON da.stop_id = s.id
        WHERE s.route_id = $1
        ORDER BY s.seq`,
      [routeId],
    )
  ).rows;
  return {
    ...toSummary(r),
    runId: r.run_id,
    runDate: r.run_date ?? r.created,
    runTime: r.run_time,
    startedAt: r.started_at ? r.started_at.toISOString() : null,
    finishedAt: r.finished_at ? r.finished_at.toISOString() : null,
    endedAt: r.ended_at ? r.ended_at.toISOString() : null,
    endedReason: r.ended_reason,
    stops: stops.map((s): RouteStopDetailDTO => ({
      stopId: s.id, seq: s.seq, kind: s.kind, status: s.status, removedReason: s.removed_reason, warehouseName: s.shop,
      orderId: s.order_id, orderNumber: s.order_number, suburb: s.suburb, postcode: s.postcode, bags: s.bags,
      arrivedAt: s.arrived_at ? s.arrived_at.toISOString() : null, finishedAt: s.finished_at ? s.finished_at.toISOString() : null,
      failureReason: s.fail_reason, proofMethod: s.proof_method, proofAvailable: s.proof_media,
    })),
  };
}

/** A drop's proof (or a failed drop's door photo) as staff open it: its key, how and when. Null when there is none. */
export async function stopProof(db: Queryable, stopId: string): Promise<{ key: string | null; method: ProofMethod; capturedAt: Date; driverId: string } | null> {
  const r = (
    await db.query<{ key: string | null; method: ProofMethod | null; at: Date | null; driver_id: string; photo_key: string | null; failed_at: Date | null }>(
      `SELECT dp.media_key AS key, dp.method, dp.captured_at AS at, r.driver_id::text, da.photo_key, da.failed_at
         FROM public.route_stop s JOIN public.route r ON r.id = s.route_id
         LEFT JOIN public.delivery_proof dp ON dp.stop_id = s.id
         LEFT JOIN public.delivery_attempt da ON da.stop_id = s.id
        WHERE s.id = $1 AND s.kind = 'drop' AND ${realRouteSql("r")}`,
      [stopId],
    )
  ).rows[0];
  if (!r) return null;
  if (r.method) return { key: r.key, method: r.method, capturedAt: r.at!, driverId: r.driver_id };
  if (r.photo_key) return { key: r.photo_key, method: "photo", capturedAt: r.failed_at!, driverId: r.driver_id };
  return null;
}
