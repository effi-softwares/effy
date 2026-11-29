// 122 FR-020: an erased customer's delivery photos and signatures, removed 180 days after the delivery (longer than a
// card dispute takes). The file goes first - every stored version - then the row: the other order would lose the key of
// a file that is still there. How and when it was delivered stays on the record.
import { problemOf, type Queryable } from "@effy/edge-shared"
import { DELIVERY_PHOTO_DAYS } from "@effy/shared-types"

export const PHOTO_BATCH = 100

export async function removeOldPhotos(
  q: Queryable,
  deleteFile: (key: string) => Promise<void>,
  limit = PHOTO_BATCH,
): Promise<{ removed: number; problems: string[] }> {
  const due = await q.query<{ id: string; media_key: string }>(
    `SELECT p.id::text AS id, p.media_key
       FROM public.delivery_proof p
       JOIN public.round_stop s ON s.id = p.stop_id
       JOIN public."order" o ON o.id = s.order_id
       JOIN public.customer c ON c.id = o.customer_id
      WHERE c.closure_state = 'erased' AND p.media_key IS NOT NULL
        AND p.captured_at < now() - make_interval(days => $1)
      ORDER BY p.captured_at
      LIMIT $2`,
    [DELIVERY_PHOTO_DAYS, limit],
  )
  let removed = 0
  const problems = new Set<string>()
  for (const p of due.rows) {
    try {
      await deleteFile(p.media_key)
      await q.query(
        `UPDATE public.delivery_proof SET media_key = NULL, media_removed_at = now() WHERE id = $1 AND media_key = $2`,
        [p.id, p.media_key],
      )
      removed += 1
    } catch (err) {
      problems.add(problemOf("photo", err))
    }
  }
  return { removed, problems: [...problems] }
}
