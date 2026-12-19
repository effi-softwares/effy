// What a pickup still needs (135): the pickup step calls `expectedParcels` then `accountFor`
// (`labels.guard.test.ts`). A request leaving a live bag neither scanned nor reported missing is refused
// (409 `parcels_unaccounted`). A bag reported missing takes its whole order off the route (routing/steps.ts):
// nothing here holds a bag.

import type { APIGatewayProxyStructuredResultV2 } from "aws-lambda";

import type { ParcelDTO, ParcelHandover, ParcelMissing, ParcelMissingReason, ParcelZone } from "@effy/shared-types";

import { problem } from "../lib/http";
import type { RequestScope } from "../lib/http";
import { emitMetric, metricNamespace } from "../lib/metrics";
import type { HandoverStep } from "./handovers";

type Db = { query: (text: string, values?: unknown[]) => Promise<any> };

/** The wire parcel plus its package. */
export interface StepParcel extends ParcelDTO {
  packageId: string;
}

const PARCEL_COLUMNS = `
  p.id AS parcel_id, p.parcel_code, p.seq, p.zone, p.shop_fulfillment_id AS package_id,
  count(*) OVER (PARTITION BY p.shop_fulfillment_id)::int AS of`;

function toParcel(r: any): StepParcel {
  return { parcelId: r.parcel_id, code: r.parcel_code, seq: Number(r.seq), of: Number(r.of), zone: r.zone as ParcelZone, packageId: r.package_id };
}

/** In package then bag order. */
export async function liveParcels(db: Db, packageIds: readonly string[]): Promise<StepParcel[]> {
  if (packageIds.length === 0) return [];
  const res = await db.query(
    `SELECT ${PARCEL_COLUMNS}
       FROM public.package_parcel p
      WHERE p.shop_fulfillment_id = ANY($1::uuid[]) AND p.voided_at IS NULL
      ORDER BY p.shop_fulfillment_id, p.seq`,
    [packageIds],
  );
  return res.rows.map(toParcel);
}

/** Grouped by package. */
export async function liveParcelsByPackage(db: Db, packageIds: readonly string[]): Promise<Map<string, ParcelDTO[]>> {
  const out = new Map<string, ParcelDTO[]>();
  for (const p of await liveParcels(db, packageIds)) {
    const { packageId, ...dto } = p;
    out.set(packageId, [...(out.get(packageId) ?? []), dto]);
  }
  return out;
}

export interface ExpectedScope {
  step: HandoverStep;
  packageIds: readonly string[];
  /** A bag already handed over at this step on this route is not expected again; on a later route it is. */
  routeId: string | null;
}

/** Not voided, not yet handed over at this step on this route. */
export async function expectedParcels(db: Db, scope: ExpectedScope): Promise<StepParcel[]> {
  if (scope.packageIds.length === 0) return [];
  const res = await db.query(
    `SELECT *
       FROM (SELECT ${PARCEL_COLUMNS}
               FROM public.package_parcel p
              WHERE p.shop_fulfillment_id = ANY($1::uuid[]) AND p.voided_at IS NULL) p
      WHERE NOT EXISTS (SELECT 1 FROM public.package_handover h
                         WHERE h.parcel_id = p.parcel_id AND h.step = $2
                           AND ($3::uuid IS NULL OR h.route_id = $3::uuid))
      ORDER BY p.package_id, p.seq`,
    [scope.packageIds, scope.step, scope.routeId],
  );
  return res.rows.map(toParcel);
}

/** What a driver may say about a bag that is not there, per step: only a pickup expects bags it cannot find. */
export const MISSING_REASONS_BY_STEP: Readonly<Partial<Record<HandoverStep, ReadonlySet<ParcelMissingReason>>>> = {
  pickup: new Set<ParcelMissingReason>(["not_found", "damaged"]),
};

export class ParcelsUnaccounted extends Error {
  constructor(
    readonly step: HandoverStep,
    readonly parcels: ReadonlyArray<Pick<ParcelDTO, "code" | "seq" | "of">>,
  ) {
    super(`${parcels.length} bag${parcels.length === 1 ? "" : "s"} not scanned or marked missing`);
    this.name = "ParcelsUnaccounted";
  }

  /** The 409 body every route sends. */
  body(): { type: "parcels_unaccounted"; detail: string; parcels: Array<{ code: string; seq: number; of: number }> } {
    return { type: "parcels_unaccounted", detail: this.message, parcels: this.parcels.map((p) => ({ code: p.code, seq: p.seq, of: p.of })) };
  }
}

export interface Accounted {
  /** By parcel id, with how. */
  handed: Array<{ parcel: StepParcel; method: ParcelHandover["method"] }>;
  /** With a reason valid at this step. */
  missing: Array<{ parcel: StepParcel; reason: ParcelMissingReason }>;
}

/** Throws `ParcelsUnaccounted` (emitting `ParcelsUnaccounted{step}`) when an expected bag is unaccounted. Unexpected bags are ignored. */
export function accountFor(
  step: HandoverStep,
  expected: readonly StepParcel[],
  parcels: ReadonlyArray<Partial<ParcelHandover>> | undefined,
  missing: ReadonlyArray<Partial<ParcelMissing>> | undefined,
): Accounted {
  const byId = new Map(expected.map((p) => [p.parcelId, p]));
  const byCode = new Map(expected.map((p) => [p.code, p]));
  const find = (r: { parcelId?: string; parcelCode?: string }) =>
    (typeof r.parcelId === "string" ? byId.get(r.parcelId) : undefined) ??
    (typeof r.parcelCode === "string" ? byCode.get(r.parcelCode.toUpperCase()) : undefined);

  const done = new Set<string>();
  const handed: Accounted["handed"] = [];
  for (const h of parcels ?? []) {
    const p = find(h);
    if (!p || done.has(p.parcelId) || (h.method !== "scan" && h.method !== "typed" && h.method !== "manual")) continue;
    done.add(p.parcelId);
    handed.push({ parcel: p, method: h.method });
  }
  const allowed = MISSING_REASONS_BY_STEP[step] ?? new Set();
  const declared: Accounted["missing"] = [];
  for (const m of missing ?? []) {
    const p = find(m);
    if (!p || done.has(p.parcelId) || !m.reason || !allowed.has(m.reason)) continue;
    done.add(p.parcelId);
    declared.push({ parcel: p, reason: m.reason });
  }
  const unaccounted = expected.filter((p) => !done.has(p.parcelId));
  if (unaccounted.length > 0) {
    emitMetric(metricNamespace(), "ParcelsUnaccounted", unaccounted.length, { step });
    throw new ParcelsUnaccounted(step, unaccounted);
  }
  return { handed, missing: declared };
}

/**
 * Gives each package without one its bag 1, carrying the package's code, in the coldest zone of its
 * lines. Called by payment finalisation (the one `shop_fulfillment` writer). Idempotent.
 */
export async function createFirstParcels(tx: Db, scope: { orderId: string } | { packageIds: readonly string[] }): Promise<number> {
  const res = await tx.query(
    `INSERT INTO public.package_parcel (shop_fulfillment_id, parcel_code, seq, zone)
     SELECT sf.id, sf.package_code, 1, public.package_coldest_zone(sf.id)
       FROM public.shop_fulfillment sf
      WHERE ${"orderId" in scope ? "sf.order_id = $1" : "sf.id = ANY($1::uuid[])"}
        AND NOT EXISTS (SELECT 1 FROM public.package_parcel p WHERE p.shop_fulfillment_id = sf.id)`,
    ["orderId" in scope ? scope.orderId : scope.packageIds],
  );
  return res.rowCount ?? 0;
}

/** The sentence as `detail` and the bags by code. */
export function parcelsUnaccountedProblem(err: ParcelsUnaccounted, scope: RequestScope): APIGatewayProxyStructuredResultV2 {
  const res = problem(409, "parcels_unaccounted", "Bags not accounted for", err.message, scope);
  const body = { ...JSON.parse(String(res.body)), parcels: err.body().parcels };
  return { ...res, body: JSON.stringify(body) };
}
