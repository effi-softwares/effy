// The review upkeep's own row (129): which pass is running, and whether today's daily part ran. Written only here.
import { OPERATING_TZ } from "@effy/shared-types";

import type { Queryable } from "../lib/db";

/** Claims the pass: false while another started under 50 seconds ago (the schedule is every minute). */
export async function claimUpkeepPass(q: Queryable): Promise<boolean> {
  const r = await q.query(
    `UPDATE public.review_upkeep_state SET last_pass_at = now()
      WHERE id = 1 AND (last_pass_at IS NULL OR last_pass_at < now() - interval '50 seconds')`,
  );
  return (r.rowCount ?? 0) > 0;
}

/** The daily part is due: not yet run today on Effy's clock, and it is 03:00 or later there. */
export async function dailyUpkeepDue(q: Queryable): Promise<boolean> {
  const r = await q.query<{ due: boolean }>(
    `SELECT (EXTRACT(HOUR FROM now() AT TIME ZONE '${OPERATING_TZ}') >= 3)
            AND (s.last_daily_at IS NULL
                 OR (s.last_daily_at AT TIME ZONE '${OPERATING_TZ}')::date < (now() AT TIME ZONE '${OPERATING_TZ}')::date) AS due
       FROM public.review_upkeep_state s WHERE s.id = 1`,
  );
  return r.rows[0]?.due === true;
}

export async function recordUpkeepOutcome(q: Queryable, outcome: Record<string, unknown>, daily: boolean): Promise<void> {
  await q.query(
    `UPDATE public.review_upkeep_state
        SET last_outcome = $1::jsonb,
            last_daily_at = CASE WHEN $2 THEN now() ELSE last_daily_at END
      WHERE id = 1`,
    [JSON.stringify(outcome), daily],
  );
}
