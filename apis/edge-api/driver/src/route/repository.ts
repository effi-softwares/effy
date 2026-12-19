// The driver's routes as they read them (135, research R9): today's (current, then finished), each stop with what it
// needs, and the history. A drop's address is sent only while its route is live; history says the suburb only.

import type {
  DeliveryFailureReason,
  DriverHistoryStopDTO,
  DriverRouteDTO,
  DriverRouteSummaryDTO,
  DriverStopDTO,
  HandoverPreference,
  ParcelZone,
  ProofMethod,
  StopStatus,
} from "@effy/shared-types";
import { melbourneDate, OPERATING_TZ } from "@effy/shared-types";
import type { Queryable } from "@effy/edge-shared";

interface RouteRow {
  id: string;
  number: number;
  run_time: string | null;
  run_date: string | null;
  status: string;
  registration: string;
  chilled: boolean;
  frozen: boolean;
  length_km: string;
  minutes: number;
}

const ROUTE_SELECT = `
  SELECT r.id::text, r.number, to_char(dr.run_time, 'HH24:MI') AS run_time, dr.run_date::text AS run_date, r.status,
         v.registration_plate AS registration, v.can_carry_chilled AS chilled, v.can_carry_frozen AS frozen,
         r.length_km::text, r.minutes
    FROM public.route r
    JOIN public.vehicle v ON v.id = r.vehicle_id
    LEFT JOIN public.delivery_run dr ON dr.id = r.run_id`;

interface StopRow {
  id: string;
  seq: number;
  kind: "pickup" | "drop" | "return";
  status: StopStatus;
  shop_id: string | null;
  shop_name: string | null;
  shop_address: string | null;
  order_id: string | null;
  order_number: string | null;
  address: Record<string, unknown> | null;
  handover: HandoverPreference | null;
  note: string | null;
  proof_method: ProofMethod | null;
  fail_reason: DeliveryFailureReason | null;
  arrived_at: Date | null;
  finished_at: Date | null;
  removed_reason: string | null;
}

const STOPS = `
  SELECT s.id::text, s.seq, s.kind, s.status, s.shop_id::text, sh.name AS shop_name,
         concat_ws(', ', sh.address_line1, sh.address_line2, concat_ws(' ', sh.suburb, sh.postcode)) AS shop_address,
         s.order_id::text, o.order_number, o.delivery_address AS address, o.delivery_handover AS handover, o.delivery_note AS note,
         dp.method AS proof_method, da.reason AS fail_reason, s.arrived_at, s.finished_at, s.removed_reason
    FROM public.route_stop s
    LEFT JOIN public.shop sh ON sh.id = s.shop_id
    LEFT JOIN public."order" o ON o.id = s.order_id
    LEFT JOIN public.delivery_proof dp ON dp.stop_id = s.id
    LEFT JOIN public.delivery_attempt da ON da.stop_id = s.id
   WHERE s.route_id = $1
   ORDER BY s.seq`;

interface BagRow {
  parcel_id: string;
  code: string;
  zone: ParcelZone;
  shop_id: string;
  order_id: string;
  order_number: string;
  picked: boolean;
  returned_in: boolean;
  package_status: string;
}

/** Every live bag of the route's orders (drops still on it, or taken off for a missing bag). */
const BAGS = `
  SELECT p.id::text AS parcel_id, p.parcel_code AS code, p.zone, sf.shop_id::text, sf.order_id::text, o.order_number,
         EXISTS (SELECT 1 FROM public.package_handover h WHERE h.parcel_id = p.id AND h.route_id = $1 AND h.step = 'pickup') AS picked,
         EXISTS (SELECT 1 FROM public.package_handover h WHERE h.parcel_id = p.id AND h.step = 'return'
                    AND h.recorded_at > (SELECT min(h2.recorded_at) FROM public.package_handover h2
                                          WHERE h2.parcel_id = p.id AND h2.route_id = $1 AND h2.step = 'pickup')) AS returned_in,
         sf.status AS package_status
    FROM public.route_stop d
    JOIN public.shop_fulfillment sf ON sf.order_id = d.order_id AND sf.status NOT IN ('cant_supply', 'withdrawn')
    JOIN public.package_parcel p ON p.shop_fulfillment_id = sf.id AND p.voided_at IS NULL
    JOIN public."order" o ON o.id = d.order_id
   WHERE d.route_id = $1 AND d.kind = 'drop' AND (d.status <> 'removed' OR d.removed_reason = 'bag_missing')
   ORDER BY o.order_number, p.seq`;

const str = (v: unknown) => (typeof v === "string" ? v : "");

function proofLead(h: HandoverPreference | null): ProofMethod | null {
  if (h === "leave_at_door") return "photo";
  if (h === "meet_at_door") return "signature";
  return null;
}

/** One route with every stop, as the driver works it. */
export async function routeDTO(db: Queryable, routeId: string): Promise<DriverRouteDTO | null> {
  const r = (await db.query<RouteRow>(`${ROUTE_SELECT} WHERE r.id = $1`, [routeId])).rows[0];
  if (!r) return null;
  const live = r.status === "planned" || r.status === "started";
  const stops = (await db.query<StopRow>(STOPS, [routeId])).rows;
  const bags = (await db.query<BagRow>(BAGS, [routeId])).rows;
  const removedForMissing = new Set(stops.filter((s) => s.kind === "drop" && s.removed_reason === "bag_missing").map((s) => s.order_id));
  const dto: DriverStopDTO[] = stops
    .filter((s) => s.status !== "removed")
    .map((s): DriverStopDTO => {
      const base: DriverStopDTO = {
        stopId: s.id, seq: s.seq, kind: s.kind, status: s.status, warehouse: null, pickupBags: [], orderNumber: null, address: null,
        instructions: null, proofLead: null, dropBags: [], outcome: null, bagsExpected: 0, bagsIn: 0,
      };
      if (s.kind === "pickup" || s.kind === "return") base.warehouse = { name: s.shop_name ?? "", address: s.shop_address ?? "" };
      if (s.kind === "pickup") {
        base.pickupBags = bags
          .filter((b) => b.shop_id === s.shop_id)
          .map((b) => ({
            parcelId: b.parcel_id, code: b.code, orderNumber: b.order_number, storage: b.zone,
            state: b.picked ? "with_driver" : removedForMissing.has(b.order_id) ? "missing" : "to_pick_up",
          }));
      }
      if (s.kind === "return") {
        const back = bags.filter((b) => b.shop_id === s.shop_id && b.picked && ["returning", "returned", "could_not_deliver"].includes(b.package_status));
        base.bagsExpected = back.length;
        base.bagsIn = back.filter((b) => b.returned_in || b.package_status !== "returning").length;
      }
      if (s.kind === "drop") {
        const a = s.address ?? {};
        base.orderNumber = s.order_number;
        base.address = live
          ? {
              customerName: str(a.recipientName),
              full: [str(a.line1), str(a.line2), [str(a.city), str(a.postalCode)].filter(Boolean).join(" ")].filter(Boolean).join(", "),
              suburb: str(a.city),
              postcode: str(a.postalCode),
              phone: str(a.phone) || null,
            }
          : null;
        base.instructions = live && (s.handover || s.note) ? { handover: s.handover, note: s.note } : null;
        base.proofLead = proofLead(s.handover);
        base.dropBags = bags.filter((b) => b.order_id === s.order_id).map((b) => ({ parcelId: b.parcel_id, code: b.code, storage: b.zone }));
        if (s.status === "done") base.outcome = { kind: "delivered", method: s.proof_method, reason: null, at: (s.finished_at ?? new Date()).toISOString() };
        if (s.status === "failed") base.outcome = { kind: "failed", method: null, reason: s.fail_reason, at: (s.finished_at ?? new Date()).toISOString() };
      }
      return base;
    });
  return {
    routeId: r.id,
    number: r.number,
    runTime: r.run_time,
    status: r.status,
    van: { registration: r.registration, chilled: r.chilled, frozen: r.frozen },
    lengthKm: Number(r.length_km),
    minutes: r.minutes,
    drops: dto.filter((s) => s.kind === "drop").length,
    stops: dto,
  };
}

interface SummaryRow {
  id: string;
  run_date: string | null;
  created: string;
  run_time: string | null;
  status: string;
  delivered: number;
  failed: number;
  removed: number;
  length_km: string;
  minutes: number;
}

const SUMMARY = `
  SELECT r.id::text, dr.run_date::text AS run_date, ((r.created_at AT TIME ZONE '${OPERATING_TZ}')::date)::text AS created,
         to_char(dr.run_time, 'HH24:MI') AS run_time, r.status,
         (SELECT count(*)::int FROM public.route_stop s WHERE s.route_id = r.id AND s.kind = 'drop' AND s.status = 'done') AS delivered,
         (SELECT count(*)::int FROM public.route_stop s WHERE s.route_id = r.id AND s.kind = 'drop' AND s.status = 'failed') AS failed,
         (SELECT count(*)::int FROM public.route_stop s WHERE s.route_id = r.id AND s.kind = 'drop' AND s.status = 'removed') AS removed,
         r.length_km::text, r.minutes
    FROM public.route r
    LEFT JOIN public.delivery_run dr ON dr.id = r.run_id`;

const toSummary = (r: SummaryRow): DriverRouteSummaryDTO => ({
  routeId: r.id, date: r.run_date ?? r.created, runTime: r.run_time, status: r.status, delivered: r.delivered, failed: r.failed,
  removed: r.removed, lengthKm: Number(r.length_km), minutes: r.minutes,
});

/** The driver's live route (planned or started), or null. */
export async function liveRouteId(db: Queryable, driverId: string): Promise<string | null> {
  return (
    (await db.query<{ id: string }>(`SELECT id::text FROM public.route WHERE driver_id = $1 AND status IN ('planned', 'started') LIMIT 1`, [driverId]))
      .rows[0]?.id ?? null
  );
}

/** Today's finished or ended routes, newest first. */
export async function finishedToday(db: Queryable, driverId: string, now: Date): Promise<DriverRouteSummaryDTO[]> {
  const today = melbourneDate(now);
  const rows = (
    await db.query<SummaryRow>(
      `${SUMMARY}
        WHERE r.driver_id = $1 AND r.status IN ('finished', 'ended')
          AND COALESCE(dr.run_date, (r.created_at AT TIME ZONE '${OPERATING_TZ}')::date) = $2::date
        ORDER BY COALESCE(r.finished_at, r.ended_at) DESC, r.id`,
      [driverId, today],
    )
  ).rows;
  return rows.map(toSummary);
}

/** Days of routes before `before` (exclusive), newest first, 14 days a page. */
export async function historyDays(db: Queryable, driverId: string, before: string): Promise<{ days: Array<{ date: string; routes: DriverRouteSummaryDTO[] }>; nextBefore: string | null }> {
  const rows = (
    await db.query<SummaryRow>(
      `WITH days AS (
         SELECT DISTINCT COALESCE(dr.run_date, (r.created_at AT TIME ZONE '${OPERATING_TZ}')::date) AS day
           FROM public.route r LEFT JOIN public.delivery_run dr ON dr.id = r.run_id
          WHERE r.driver_id = $1 AND r.status IN ('finished', 'ended')
            AND COALESCE(dr.run_date, (r.created_at AT TIME ZONE '${OPERATING_TZ}')::date) < $2::date
          ORDER BY 1 DESC LIMIT 15)
       ${SUMMARY}
        WHERE r.driver_id = $1 AND r.status IN ('finished', 'ended')
          AND COALESCE(dr.run_date, (r.created_at AT TIME ZONE '${OPERATING_TZ}')::date) IN (SELECT day FROM days)
        ORDER BY COALESCE(dr.run_date, (r.created_at AT TIME ZONE '${OPERATING_TZ}')::date) DESC, COALESCE(r.finished_at, r.ended_at) DESC, r.id`,
      [driverId, before],
    )
  ).rows;
  const byDay = new Map<string, DriverRouteSummaryDTO[]>();
  for (const r of rows) {
    const s = toSummary(r);
    byDay.set(s.date, [...(byDay.get(s.date) ?? []), s]);
  }
  const days = [...byDay.entries()].map(([date, routes]) => ({ date, routes }));
  const more = days.length > 14;
  return { days: days.slice(0, 14), nextBefore: more ? days[13]!.date : null };
}

/** One past route of this driver: stops with the suburb only, proof viewable for 180 days. */
export async function historyRoute(db: Queryable, driverId: string, routeId: string): Promise<{ route: DriverRouteSummaryDTO; stops: DriverHistoryStopDTO[] } | null> {
  const r = (await db.query<SummaryRow>(`${SUMMARY} WHERE r.id = $1 AND r.driver_id = $2`, [routeId, driverId])).rows[0];
  if (!r) return null;
  const stops = (await db.query<StopRow & { proof_viewable: boolean }>(
    `SELECT x.*, EXISTS (SELECT 1 FROM public.delivery_proof dp WHERE dp.stop_id = x.id::uuid AND dp.media_key IS NOT NULL
                          AND dp.captured_at > now() - interval '180 days') AS proof_viewable
       FROM (${STOPS}) x`,
    [routeId],
  )).rows;
  return {
    route: toSummary(r),
    stops: stops
      .filter((s) => s.status !== "removed")
      .map((s) => ({
        stopId: s.id,
        seq: s.seq,
        kind: s.kind,
        status: s.status,
        place: s.kind === "drop" ? str((s.address ?? {}).city) : s.shop_name ?? "",
        orderNumber: s.order_number,
        outcome:
          s.status === "done" && s.kind === "drop"
            ? { kind: "delivered", method: s.proof_method, reason: null, at: (s.finished_at ?? new Date()).toISOString() }
            : s.status === "failed"
              ? { kind: "failed", method: null, reason: s.fail_reason, at: (s.finished_at ?? new Date()).toISOString() }
              : null,
        arrivedAt: s.arrived_at ? s.arrived_at.toISOString() : null,
        finishedAt: s.finished_at ? s.finished_at.toISOString() : null,
        proofViewable: s.proof_viewable,
      })),
  };
}

/** Whether `stopId` is a drop on this driver's live route (the proof presign's check). */
export async function ownLiveStop(db: Queryable, driverId: string, stopId: string): Promise<boolean> {
  const r = await db.query(
    `SELECT 1 FROM public.route_stop s JOIN public.route r ON r.id = s.route_id
      WHERE s.id = $1 AND r.driver_id = $2 AND r.status IN ('planned', 'started') AND s.kind = 'drop'`,
    [stopId, driverId],
  );
  return (r.rowCount ?? 0) > 0;
}
