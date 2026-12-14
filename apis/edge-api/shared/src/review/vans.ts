// A review set's own vans (129 amendment B): the one writer of `vehicle.review_set`. A van made for a set by
// `make review-ready` (through fleet's own `createVehicle`) is marked here; fleet's `issueVehicle` then issues it only to
// that set's drivers, and never a real van to a review driver.
import type { ReviewSet } from "@effy/shared-types";

import type { Queryable } from "../lib/db";

/** Marks a van as a set's. Refuses a van that is already the other set's. */
export async function markReviewVan(q: Queryable, vehicleId: string, set: ReviewSet): Promise<void> {
  const r = await q.query<{ review_set: string | null }>(`SELECT review_set FROM public.vehicle WHERE id = $1 FOR UPDATE`, [vehicleId]);
  const was = r.rows[0];
  if (!was) throw new Error("review: no such vehicle");
  if (was.review_set === set) return;
  if (was.review_set !== null) throw new Error(`review: that vehicle is the ${was.review_set} set's`);
  await q.query(`UPDATE public.vehicle SET review_set = $2, updated_at = now() WHERE id = $1`, [vehicleId, set]);
}

/** Plates of a set's vans, for the page. */
export async function reviewVanPlates(q: Queryable, set: ReviewSet): Promise<string[]> {
  const r = await q.query<{ plate: string }>(
    `SELECT registration_plate AS plate FROM public.vehicle WHERE review_set = $1 AND status <> 'retired' ORDER BY registration_plate`,
    [set],
  );
  return r.rows.map((x) => x.plate);
}
