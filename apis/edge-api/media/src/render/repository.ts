// The one writer of public.media_rendition.
import { pooled, type Queryable } from "@effy/edge-shared";

export type RenditionFailure = "unsupported" | "corrupt" | "too_large";

export interface RenditionRepository {
  recordReady(key: string, widths: readonly number[], sourceWidth: number | null, sourceHeight: number | null, emailCopy?: boolean): Promise<void>;
  recordFailed(key: string, failure: RenditionFailure, sourceWidth?: number | null, sourceHeight?: number | null): Promise<void>;
}

export function createRenditionRepository(db: Queryable = pooled): RenditionRepository {
  const upsert = (key: string, status: "ready" | "failed", widths: readonly number[], w: number | null, h: number | null, failure: RenditionFailure | null, emailCopy = false) =>
    db.query(
      `
INSERT INTO public.media_rendition (storage_key, status, widths, source_width, source_height, failure, email_copy, rendered_at)
VALUES ($1, $2, $3::int[], $4, $5, $6, $7, now())
ON CONFLICT (storage_key) DO UPDATE
   SET status = EXCLUDED.status, widths = EXCLUDED.widths, source_width = EXCLUDED.source_width,
       source_height = EXCLUDED.source_height, failure = EXCLUDED.failure, email_copy = EXCLUDED.email_copy, rendered_at = now()`,
      [key, status, [...widths].sort((a, b) => a - b), w, h, failure, emailCopy],
    );

  return {
    async recordReady(key, widths, w, h, emailCopy = false) {
      await upsert(key, "ready", widths, w, h, null, emailCopy);
    },
    async recordFailed(key, failure, w = null, h = null) {
      await upsert(key, "failed", [], w ?? null, h ?? null, failure);
    },
  };
}

/** A row whose picture no longer exists in the bucket: removed, as a picture deleted before its first render leaves none. */
export async function forgetPicture(key: string, db: Queryable = pooled): Promise<void> {
  await db.query(`DELETE FROM public.media_rendition WHERE storage_key = $1`, [key]);
}

/** Ready raster pictures made before their email copies existed, oldest first. Read by `renderEmailCopies` only. */
export async function picturesWithoutEmailCopy(limit: number, db: Queryable = pooled): Promise<string[]> {
  const res = await db.query<{ storage_key: string }>(
    `SELECT storage_key FROM public.media_rendition
      WHERE status = 'ready' AND NOT email_copy AND cardinality(widths) > 0
      ORDER BY rendered_at LIMIT $1`,
    [limit],
  );
  return res.rows.map((r) => r.storage_key);
}
