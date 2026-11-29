// 122 FR-019: an erased customer's product analytics, deleted at the provider (PostHog). Requested in the erasure
// transaction (`analytics_deletion`), sent here, and stamped once the provider has accepted it: it deletes the person
// within minutes and their events later, on its own schedule. It never holds up the rest of erasure.
//
// The app identifies a person by `customer.id` (opaque, AppContainer.kt); the sign-in id is sent too, in case it was ever
// used. Neither is personal, and neither belongs to anyone after erasure.
import { getSecretString, problemOf, type Queryable } from "@effy/edge-shared"

export const ANALYTICS_BATCH = 100
const TIMEOUT_MS = 8_000
/** Accepted requests are kept long enough to show they were carried out, then go. */
export const ANALYTICS_KEEP_DAYS = 400

export type DeletePerson = (distinctIds: string[]) => Promise<void>

/** null when analytics deletion isn't configured for this environment (`none` in SSM): waiting rows wait. */
export async function analyticsDeleter(
  env: NodeJS.ProcessEnv = process.env,
  fetcher: typeof fetch = fetch,
): Promise<DeletePerson | null> {
  const host = env.POSTHOG_API_HOST
  const project = env.POSTHOG_PROJECT_ID
  const arn = env.POSTHOG_PRIVATE_KEY_ARN
  if (!host || !project || !arn || host === "none" || project === "none") return null

  const raw = (await getSecretString(arn)).trim()
  const key = raw.startsWith("{") ? (JSON.parse(raw) as { key?: unknown }).key : raw
  if (typeof key !== "string" || key.length < 10) throw new AnalyticsKeyMissing()

  return async (distinctIds) => {
    const res = await fetcher(`${host}/api/projects/${project}/persons/bulk_delete/`, {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ distinct_ids: distinctIds, delete_events: true, delete_recordings: true }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!res.ok) throw new AnalyticsRefused(res.status)
    // A 202 can still list people it did not delete (PostHog, "Bulk delete response").
    const body = (await res.json().catch(() => ({}))) as { deletion_errors?: unknown }
    if (Array.isArray(body.deletion_errors) && body.deletion_errors.length > 0) throw new AnalyticsRefused(res.status)
  }
}

class AnalyticsKeyMissing extends Error {
  override name = "AnalyticsKeyMissing"
}
class AnalyticsRefused extends Error {
  constructor(status: number) {
    super("the analytics provider refused")
    this.name = `AnalyticsRefused${status}`
  }
}

export async function deleteAnalytics(
  q: Queryable,
  deleter: () => Promise<DeletePerson | null>,
  limit = ANALYTICS_BATCH,
): Promise<{ requested: number; pending: number; configured: boolean; problems: string[] }> {
  const problems = new Set<string>()
  let requested = 0
  let configured = true

  const due = await q.query<{ customer_id: string; sub: string }>(
    `SELECT a.customer_id::text AS customer_id, c.cognito_sub AS sub
       FROM public.analytics_deletion a JOIN public.customer c ON c.id = a.customer_id
      WHERE a.accepted_at IS NULL ORDER BY a.requested_at LIMIT $1`,
    [limit],
  )
  if (due.rows.length > 0) {
    let send: DeletePerson | null = null
    try {
      send = await deleter()
      configured = send !== null
    } catch (err) {
      problems.add(problemOf("analytics", err))
    }
    for (const row of send ? due.rows : []) {
      try {
        await send!([row.customer_id, row.sub])
        await q.query(`UPDATE public.analytics_deletion SET accepted_at = now(), attempts = attempts + 1 WHERE customer_id = $1`, [row.customer_id])
        requested += 1
      } catch (err) {
        problems.add(problemOf("analytics", err))
        await q.query(`UPDATE public.analytics_deletion SET attempts = attempts + 1 WHERE customer_id = $1`, [row.customer_id])
      }
    }
  }

  await q.query(`DELETE FROM public.analytics_deletion WHERE accepted_at < now() - make_interval(days => $1)`, [ANALYTICS_KEEP_DAYS])
  const left = await q.query<{ n: number }>(`SELECT count(*)::int AS n FROM public.analytics_deletion WHERE accepted_at IS NULL`)
  return { requested, pending: left.rows[0]?.n ?? 0, configured, problems: [...problems] }
}
