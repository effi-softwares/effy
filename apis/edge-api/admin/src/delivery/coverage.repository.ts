// 133: maintains the one flat list (`delivery_zone_postcode`); it does not decide coverage, which is
// `coverageForPostcode`. Every mutation writes its audit row in the same transaction, with before and after.
import type pg from "pg";

import { limitOffsetClause, orderBy, prefixPattern, query, runOffsetPage, withTransaction } from "@effy/edge-shared";

import { COVERAGE_LIST, type CoverageListRequest } from "./coverage.list";

type Client = pg.PoolClient;

const AUDIT_TARGET = "coverage";

async function audit(client: Client, actorSub: string, action: string, detail: Record<string, unknown>, targetId: string | null = null): Promise<void> {
  await client.query(
    `INSERT INTO admin.audit_log (actor_sub, action, target_type, target_id, detail) VALUES ($1, $2, $3, $4, $5::jsonb)`,
    [actorSub, action, AUDIT_TARGET, targetId, JSON.stringify(detail)],
  );
}

export interface PostcodeRow {
  postcode: string;
  places: string[];
  state: string | null;
  distanceKm: string;
  distanceSource: "computed" | "manual";
  needsReview: boolean;
}

/** Most addresses first; the first stands for the postcode. */
const PLACES = `
  (SELECT array_agg(l.name ORDER BY l.address_count DESC, l.name) FROM public.locality l WHERE l.postcode = zp.postcode)`;
const STATE = `
  (SELECT l.state FROM public.locality l WHERE l.postcode = zp.postcode ORDER BY l.address_count DESC, l.name LIMIT 1)`;

/** One page of the postcode list with its exact total (103). */
export async function listPostcodes(req: CoverageListRequest): Promise<{ rows: PostcodeRow[]; total: number; page: number }> {
  const f = req.filters;
  const r = await runOffsetPage(req, async (read) => {
    const where: string[] = [];
    const args: unknown[] = [];
    const arg = (v: unknown): string => `$${args.push(v)}`;

    if (f.source) where.push(`zp.distance_source = ${arg(f.source)}`);
    if (f.review) where.push(`zp.distance_review`);
    if (f.minKm !== undefined) where.push(`zp.distance_km >= ${arg(f.minKm)}::numeric`);
    if (req.q) {
      // A number is a postcode prefix (delivery_zone_postcode_prefix_idx); words are a place-name prefix.
      where.push(
        /^[0-9]+$/.test(req.q)
          ? `zp.postcode LIKE ${arg(prefixPattern(req.q))}`
          : `EXISTS (SELECT 1 FROM public.locality l WHERE l.postcode = zp.postcode AND lower(l.name) LIKE lower(${arg(prefixPattern(req.q))}))`,
      );
    }
    const paging = limitOffsetClause(read, args);
    const res = await query<{
      postcode: string; places: string[] | null; state: string | null;
      distance_km: string; distance_source: "computed" | "manual"; distance_review: boolean;
      full_count: string;
    }>(
      `SELECT zp.postcode, ${PLACES} AS places, ${STATE} AS state,
              zp.distance_km::text AS distance_km, zp.distance_source, zp.distance_review,
              count(*) OVER () AS full_count
         FROM public.delivery_zone_postcode zp
        ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
        ${orderBy(COVERAGE_LIST, req)}
        ${paging}`,
      args,
    );
    return res.rows;
  });
  return {
    rows: r.rows.map((x) => ({
      postcode: x.postcode,
      places: x.places ?? [],
      state: x.state,
      distanceKm: x.distance_km,
      distanceSource: x.distance_source,
      needsReview: x.distance_review,
    })),
    total: r.total,
    page: r.page,
  };
}

export interface Totals {
  listed: number;
  manualDistance: number;
  needsReview: number;
}

export async function totals(): Promise<Totals> {
  const r = (
    await query<{ listed: string; manual: string; review: string }>(
      `SELECT count(*)::text AS listed,
              count(*) FILTER (WHERE zp.distance_source = 'manual')::text AS manual,
              count(*) FILTER (WHERE zp.distance_review)::text AS review
         FROM public.delivery_zone_postcode zp`,
    )
  ).rows[0]!;
  return { listed: Number(r.listed), manualDistance: Number(r.manual), needsReview: Number(r.review) };
}

export interface PlaceResult {
  postcode: string; state: string | null; matched: string; places: string[];
  listed: boolean; computedDistanceKm: string | null;
}

/** One result per postcode. `lower(name) LIKE … || '%'` uses `locality_name_prefix_idx`. */
export async function searchPlaces(q: string, limit: number): Promise<PlaceResult[]> {
  const byPostcode = /^[0-9]+$/.test(q);
  const res = await query<{
    postcode: string; state: string | null; matched: string; places: string[]; listed: boolean; km: string | null;
  }>(
    `WITH hit AS (
       SELECT DISTINCT ON (l.postcode) l.postcode, l.name AS matched
         FROM public.locality l
        WHERE ${byPostcode ? `l.postcode LIKE $1 || '%'` : `lower(l.name) LIKE lower($1) || '%'`}
        ORDER BY l.postcode, l.address_count DESC, l.name
     )
     SELECT h.postcode, h.matched,
            (SELECT l.state FROM public.locality l WHERE l.postcode = h.postcode ORDER BY l.address_count DESC, l.name LIMIT 1) AS state,
            (SELECT array_agg(l.name ORDER BY l.address_count DESC, l.name) FROM public.locality l WHERE l.postcode = h.postcode) AS places,
            EXISTS (SELECT 1 FROM public.delivery_zone_postcode zp WHERE zp.postcode = h.postcode) AS listed,
            public.coverage_computed_distance_km(h.postcode)::text AS km
       FROM hit h
      ORDER BY h.matched, h.postcode
      LIMIT $2`,
    [q, limit],
  );
  return res.rows.map((r) => ({
    postcode: r.postcode, state: r.state, matched: r.matched, places: r.places, listed: r.listed, computedDistanceKm: r.km,
  }));
}

export async function postcodeFacts(postcodes: string[]): Promise<Map<string, { known: boolean; located: boolean; listed: boolean; computedKm: string | null }>> {
  const res = await query<{ postcode: string; known: boolean; located: boolean; listed: boolean; km: string | null }>(
    `SELECT p.postcode,
            EXISTS (SELECT 1 FROM public.locality l WHERE l.postcode = p.postcode) AS known,
            EXISTS (SELECT 1 FROM public.postcode_point(p.postcode)) AS located,
            EXISTS (SELECT 1 FROM public.delivery_zone_postcode zp WHERE zp.postcode = p.postcode) AS listed,
            public.coverage_computed_distance_km(p.postcode)::text AS km
       FROM unnest($1::text[]) AS p (postcode)`,
    [postcodes],
  );
  return new Map(res.rows.map((r) => [r.postcode, { known: r.known, located: r.located, listed: r.listed, computedKm: r.km }]));
}

export async function placesOf(postcode: string): Promise<{ places: string[]; state: string | null }> {
  const res = await query<{ name: string; state: string }>(
    `SELECT name, state FROM public.locality WHERE postcode = $1 ORDER BY address_count DESC, name`,
    [postcode],
  );
  return { places: res.rows.map((r) => r.name), state: res.rows[0]?.state ?? null };
}

export async function postcodesForPlace(name: string, limit: number): Promise<string[]> {
  const res = await query<{ postcode: string }>(
    `SELECT DISTINCT postcode FROM public.locality WHERE lower(name) LIKE lower($1) || '%' ORDER BY postcode LIMIT $2`,
    [name, limit],
  );
  return res.rows.map((r) => r.postcode);
}

export async function listedRow(postcode: string): Promise<{ distanceSource: "computed" | "manual" } | null> {
  const res = await query<{ distance_source: "computed" | "manual" }>(
    `SELECT distance_source FROM public.delivery_zone_postcode WHERE postcode = $1`,
    [postcode],
  );
  return res.rows[0] ? { distanceSource: res.rows[0].distance_source } : null;
}

export interface NewPostcode { postcode: string; distanceKm: string; source: "computed" | "manual" }

/** One row per postcode (unique); says which were added. */
export async function addPostcodes(items: NewPostcode[], actorSub: string): Promise<string[]> {
  return withTransaction(async (client) => {
    const added: string[] = [];
    for (const item of items) {
      const res = await client.query(
        `INSERT INTO public.delivery_zone_postcode (postcode, distance_km, distance_source, added_by)
         VALUES ($1, $2::numeric, $3, $4)
         ON CONFLICT (postcode) DO NOTHING`,
        [item.postcode, item.distanceKm, item.source, actorSub],
      );
      if ((res.rowCount ?? 0) > 0) {
        added.push(item.postcode);
        await audit(client, actorSub, "coverage.postcode.add", {
          postcode: item.postcode,
          before: null,
          after: { distanceKm: item.distanceKm, distanceSource: item.source },
        });
      }
    }
    return added;
  });
}

/** `false` when not listed. Orders already placed never read the list. */
export async function removePostcode(postcode: string, actorSub: string): Promise<boolean> {
  return withTransaction(async (client) => {
    const res = await client.query<{ distance_km: string; distance_source: string }>(
      `DELETE FROM public.delivery_zone_postcode WHERE postcode = $1
       RETURNING distance_km::text AS distance_km, distance_source`,
      [postcode],
    );
    const was = res.rows[0];
    if (!was) return false;
    await audit(client, actorSub, "coverage.postcode.remove", {
      postcode,
      before: { distanceKm: was.distance_km, distanceSource: was.distance_source },
      after: null,
    });
    return true;
  });
}

export type DistanceChange = { source: "manual"; km: string } | { source: "computed" };

/** Saving clears the review flag. */
export async function setDistance(postcode: string, change: DistanceChange, actorSub: string): Promise<"not_listed" | "not_computable" | { km: string }> {
  return withTransaction(async (client) => {
    const cur = (
      await client.query<{ distance_km: string; distance_source: string }>(
        `SELECT distance_km::text AS distance_km, distance_source FROM public.delivery_zone_postcode WHERE postcode = $1 FOR UPDATE`,
        [postcode],
      )
    ).rows[0];
    if (!cur) return "not_listed";

    let km: string;
    if (change.source === "manual") {
      km = change.km;
    } else {
      const computed = (await client.query<{ km: string | null }>(`SELECT public.coverage_computed_distance_km($1)::text AS km`, [postcode])).rows[0]?.km ?? null;
      if (computed === null) return "not_computable";
      km = computed;
    }
    const saved = (
      await client.query<{ km: string }>(
        `UPDATE public.delivery_zone_postcode
            SET distance_km = $2::numeric, distance_source = $3, distance_review = false, updated_at = now()
          WHERE postcode = $1
          RETURNING distance_km::text AS km`,
        [postcode, km, change.source],
      )
    ).rows[0]!;
    await audit(client, actorSub, "coverage.postcode.distance", {
      postcode,
      before: { distanceKm: cur.distance_km, distanceSource: cur.distance_source },
      after: { distanceKm: saved.km, distanceSource: change.source },
    });
    return { km: saved.km };
  });
}
