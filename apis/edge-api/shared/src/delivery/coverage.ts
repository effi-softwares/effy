import type { CoverageKind } from "@effy/shared-types";

import type { Queryable } from "../lib/db";

/** Why a postcode has its answer: staff only. A customer is told the answer, never the reason. */
export type CoverageReason =
  | "listed" | "courier_offered" | "courier_off" | "unknown_postcode"
  /** Courier delivery is switched on, but no courier fee plan is active. */
  | "courier_not_ready";

export interface Coverage {
  kind: CoverageKind;
  reason: CoverageReason;
  /** Straight-line km from the pricing point, listed postcodes only. Never on a customer contract. */
  distanceKm: number | null;
}

/**
 * The coverage answer for a normalised four-digit postcode, from `public.coverage_for_postcode` only
 * (`coverage.guard.test.ts` fails a new reader of the list's table). One flat list (133): on it → `effy`; off it →
 * `courier` while courier delivery is switched on and a courier plan is active, for a postcode the place data knows;
 * otherwise `none`.
 *
 * 129: `review` is true only for a marked store review customer: the demo postcode is Effy's for them, and for everyone
 * else (guests, real customers, staff) it answers exactly as a postcode nobody delivers to.
 */
export async function coverageForPostcode(q: Queryable, postcode: string, opts: { review?: boolean } = {}): Promise<Coverage> {
  const row = (
    await q.query<{ kind: CoverageKind; reason: CoverageReason; distance_km: string | null }>(
      `SELECT kind, reason, distance_km::text AS distance_km FROM public.coverage_for_postcode($1, $2)`,
      [postcode, opts.review === true],
    )
  ).rows[0];
  // The function always returns exactly one row.
  if (!row) return { kind: "none", reason: "unknown_postcode", distanceKm: null };
  return { kind: row.kind, reason: row.reason, distanceKm: row.distance_km === null ? null : Number(row.distance_km) };
}

const POSTCODE = /^[0-9]{4}$/;

/** Exactly four digits after trimming, else null: a malformed postcode is a 400, never "we don't deliver there". */
export function normalizePostcode(input: string): string | null {
  const s = input.trim();
  return POSTCODE.test(s) ? s : null;
}
