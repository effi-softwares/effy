// Driver and vehicle activity (104): staff changes from `admin.audit_log`, read through the activity helper.
import {
  activityFact,
  activityFactNumber,
  actionFallback,
  staffNameSql,
  type ActivityRow,
  type ActivitySource,
} from "@effy/edge-shared";

import { notFound } from "../shared/errors";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function requireId(id: string, what: string): string {
  if (!UUID.test(id)) throw notFound(`${what} not found`);
  return id;
}

const changedList = (r: ActivityRow): string | null => {
  const changed = Array.isArray(r.facts?.changed) ? (r.facts.changed as unknown[]).filter((c) => typeof c === "string") : [];
  return changed.length > 0 ? `Changed: ${changed.join(", ")}` : null;
};

const valuesOf = (r: ActivityRow): Record<string, unknown> =>
  r.facts?.values && typeof r.facts.values === "object" ? (r.facts.values as Record<string, unknown>) : {};

// ---- driver -----------------------------------------------------------------------------------------

const DRIVER_WORDS: Record<string, string> = {
  "driver.created": "Added to the platform",
  "driver.updated": "Profile edited",
  "driver.status_changed": "Employment status changed",
  "driver.duty_session_ended": "Duty session ended by back-office",
  "driver.proof.viewed": "Proof of delivery opened",
  "driver.pin_set": "PIN set",
  "driver.pin_changed": "PIN changed",
  "driver.pin_cleared": "PIN cleared",
  "driver.pin_locked": "PIN locked after 5 wrong tries",
  "driver.pin_unlocked": "PIN unlocked",
  // 131
  "driver.personal_erased": "Personal details erased",
  "driver.anonymised": "Work record stopped naming them",
  "driver.erasure_held": "Data kept for now",
  "driver.erasure_released": "Hold on their data released",
};

const DRIVER_KIND = `CASE
  WHEN a.action IN ('driver.created', 'driver.updated') THEN 'profile'
  WHEN a.action = 'driver.status_changed' THEN 'status'
  WHEN a.action IN ('driver.personal_erased', 'driver.anonymised', 'driver.erasure_held', 'driver.erasure_released') THEN 'status'
  WHEN a.action = 'driver.proof.viewed' THEN 'proof'
  WHEN a.action LIKE 'driver.pin_%' THEN 'pin'
  ELSE 'work' END`;

function driverEntry(r: ActivityRow) {
  const title = DRIVER_WORDS[r.action] ?? actionFallback(r.action);
  switch (r.action) {
    case "driver.created":
      return { title, detail: changedList(r), tone: "done" as const };
    case "driver.updated":
      return { title, detail: changedList(r) };
    case "driver.status_changed": {
      const v = valuesOf(r);
      const status = typeof v.status === "string" ? v.status : null;
      const reason = typeof v.reason === "string" ? v.reason : null;
      return {
        title,
        detail: [status ? `Now ${status}` : null, reason].filter(Boolean).join(" - ") || null,
        tone: status === "active" ? ("primary" as const) : ("problem" as const),
      };
    }
    case "driver.pin_locked":
      return { title, tone: "problem" as const };
    case "driver.personal_erased": {
      const early = activityFact(r, "early") === "true";
      return { title, detail: early ? "Erased early, on request" : `${activityFact(r, "days") ?? "90"} days after they left`, tone: "problem" as const };
    }
    case "driver.erasure_held":
      return { title, detail: activityFact(r, "reason"), tone: "primary" as const };
    default:
      return { title };
  }
}

export function driverActivitySource(driverId: string): ActivitySource {
  return {
    sql: `
      SELECT a.id::text AS id, a.created_at AS at, ${DRIVER_KIND} AS kind, a.action,
             ${staffNameSql("a.actor_sub")} AS actor,
             a.detail::text AS search_text,
             a.detail AS facts
        FROM admin.audit_log a
       WHERE a.target_type = 'driver' AND a.target_id = $1::uuid`,
    args: [requireId(driverId, "driver")],
    actionWords: DRIVER_WORDS,
    entry: driverEntry,
  };
}

// ---- vehicle ----------------------------------------------------------------------------------------

const VEHICLE_WORDS: Record<string, string> = {
  "vehicle.created": "Vehicle added",
  "vehicle.updated": "Vehicle details edited",
  "vehicle.status_changed": "Status changed",
  "vehicle.holding_issued": "Issued to a driver",
  "vehicle.holding_returned": "Returned",
  "vehicle.check_cleared": "Pre-shift check cleared",
};

const VEHICLE_KIND = `CASE
  WHEN a.action IN ('vehicle.created', 'vehicle.updated') THEN 'vehicle'
  WHEN a.action LIKE 'vehicle.holding_%' THEN 'holding'
  ELSE 'status' END`;

const km = (n: number | null) => (n === null ? null : `${n.toLocaleString("en-AU")} km`);

function vehicleEntry(r: ActivityRow) {
  const title = VEHICLE_WORDS[r.action] ?? actionFallback(r.action);
  const driver = activityFact(r, "driverName");
  const note = activityFact(r, "holdingNote");
  switch (r.action) {
    case "vehicle.created":
      return { title, detail: activityFact(r, "registrationPlate"), tone: "done" as const };
    case "vehicle.updated":
      return { title, detail: changedList(r) };
    case "vehicle.status_changed": {
      const status = activityFact(r, "status");
      return {
        title,
        detail: [status ? `Now ${status}` : null, activityFact(r, "reason")].filter(Boolean).join(" - ") || null,
        tone: status === "active" ? ("primary" as const) : ("problem" as const),
      };
    }
    case "vehicle.holding_issued":
      return {
        title: driver ? `Issued to ${driver}` : title,
        detail: [km(activityFactNumber(r, "odometerStartKm")), note].filter(Boolean).join(" · ") || null,
        tone: "primary" as const,
      };
    case "vehicle.holding_returned":
      return {
        title: driver ? `Returned by ${driver}` : title,
        detail: [km(activityFactNumber(r, "odometerEndKm")), note].filter(Boolean).join(" · ") || null,
      };
    case "vehicle.check_cleared":
      return { title, detail: activityFact(r, "note"), tone: "done" as const };
    default:
      return { title };
  }
}

/**
 * The vehicle's own changes, each holding's issue and return (named with the driver and the holding's note),
 * and its cleared pre-shift checks (audited against the check, so found through it).
 */
export function vehicleActivitySource(vehicleId: string): ActivitySource {
  return {
    sql: `
      SELECT a.id::text AS id, a.created_at AS at, ${VEHICLE_KIND} AS kind, a.action,
             ${staffNameSql("a.actor_sub")} AS actor,
             concat_ws(' ', a.detail::text, d.name, h.note) AS search_text,
             a.detail || jsonb_build_object('driverName', d.name, 'holdingNote', h.note) AS facts
        FROM admin.audit_log a
        LEFT JOIN public.vehicle_holding h
          ON a.action LIKE 'vehicle.holding_%' AND h.id::text = a.detail->>'holdingId'
        LEFT JOIN public.driver d ON d.id = h.driver_id
       WHERE (a.target_type = 'vehicle' AND a.target_id = $1::uuid)
          OR (a.target_type = 'vehicle_check'
              AND a.target_id IN (SELECT c.id FROM public.vehicle_check c WHERE c.vehicle_id = $1::uuid))`,
    args: [requireId(vehicleId, "vehicle")],
    actionWords: VEHICLE_WORDS,
    entry: vehicleEntry,
  };
}

// ---- route (135) ------------------------------------------------------------------------------------------------

const ROUTE_WORDS: Record<string, string> = {
  "route.planned": "Planned",
  "stop.arrived": "Arrived",
  "stop.done": "Done",
  "stop.failed": "Drop failed",
  "stop.removed": "Taken off the route",
  "route.finished": "Route finished",
  "route.ended": "Route ended",
  "dispatch.drop_moved": "Drop moved by dispatch",
  "dispatch.run_replanned": "Run re-planned",
  "dispatch.route_ended": "Ended by dispatch",
  "driver.proof.viewed": "Proof of delivery opened",
};

const STOP_REMOVED_WORDS: Record<string, string> = {
  reopened: "the warehouse reopened a package", cancelled: "the order was cancelled", day_changed: "the delivery day changed",
  moved: "moved by dispatch", bag_missing: "a bag was missing at pickup", route_ended: "the route was ended",
  driver_off_duty: "the driver went off duty", day_over: "the day ended before the route started",
};
const FAIL_WORDS: Record<string, string> = {
  nobody_home: "nobody home", wrong_address: "wrong address", customer_refused: "customer refused", access_blocked: "couldn't get in", other: "something else",
};

function routeEntry(r: ActivityRow) {
  const title = ROUTE_WORDS[r.action] ?? actionFallback(r.action);
  const place = activityFact(r, "place");
  switch (r.action) {
    case "stop.done":
      return { title: place ? `Done: ${place}` : title, tone: "done" as const };
    case "stop.arrived":
      return { title: place ? `Arrived: ${place}` : title };
    case "stop.failed": {
      const why = activityFact(r, "why");
      return { title: place ? `Drop failed: ${place}` : title, detail: why ? FAIL_WORDS[why] ?? why : null, tone: "problem" as const };
    }
    case "stop.removed": {
      const why = activityFact(r, "why");
      return { title: place ? `Taken off: ${place}` : title, detail: why ? STOP_REMOVED_WORDS[why] ?? why : null };
    }
    case "route.ended":
    case "dispatch.route_ended":
      return { title, detail: activityFact(r, "reason"), tone: "problem" as const };
    case "dispatch.drop_moved":
      return { title, detail: activityFact(r, "reason") };
    default:
      return { title };
  }
}

/** A route's story: planned, each stop arrived / done / failed / taken off, finished or ended, and dispatch's changes. */
export function routeActivitySource(routeId: string): ActivitySource {
  return {
    sql: `
      WITH r AS (SELECT * FROM public.route WHERE id = $1::uuid AND review_set IS NULL),
           st AS (SELECT s.*, COALESCE(sh.name, o.order_number || ' · ' || (o.delivery_address ->> 'city')) AS place
                    FROM public.route_stop s
                    LEFT JOIN public.shop sh ON sh.id = s.shop_id
                    LEFT JOIN public."order" o ON o.id = s.order_id
                   WHERE s.route_id = $1::uuid)
      SELECT 'rp:' || r.id::text AS id, r.created_at AS at, 'route' AS kind, 'route.planned' AS action, NULL::text AS actor,
             'planned' AS search_text, '{}'::jsonb AS facts FROM r
      UNION ALL
      SELECT 'sa:' || st.id::text, st.arrived_at, 'stop', 'stop.arrived', NULL, st.place, jsonb_build_object('place', st.place)
        FROM st WHERE st.arrived_at IS NOT NULL
      UNION ALL
      SELECT 'sf:' || st.id::text, st.finished_at, 'stop', 'stop.' || st.status, NULL,
             concat_ws(' ', st.place, st.removed_reason, da.reason),
             jsonb_build_object('place', st.place, 'why', COALESCE(st.removed_reason, da.reason))
        FROM st LEFT JOIN public.delivery_attempt da ON da.stop_id = st.id
       WHERE st.finished_at IS NOT NULL AND st.status IN ('done', 'failed', 'removed')
      UNION ALL
      SELECT 'rf:' || r.id::text, r.finished_at, 'route', 'route.finished', NULL, 'finished', '{}'::jsonb FROM r WHERE r.finished_at IS NOT NULL
      UNION ALL
      SELECT 'au:' || a.id::text, a.created_at, 'dispatch', a.action, ${staffNameSql("a.actor_sub")}, a.detail::text, a.detail
        FROM admin.audit_log a
       WHERE (a.target_type = 'route' AND a.target_id = $1::uuid)
          OR (a.target_type = 'route_stop' AND a.target_id IN (SELECT id FROM st))`,
    args: [requireId(routeId, "route")],
    actionWords: ROUTE_WORDS,
    entry: routeEntry,
  };
}
