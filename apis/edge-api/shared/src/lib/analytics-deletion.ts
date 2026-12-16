// The analytics provider's person deletion (PostHog), shared by customer erasure (122) and driver erasure (131). It deletes
// the person within minutes and their events later, on its own schedule. ONE client: never re-implemented per service.
import { getSecretString } from "./secrets";

export type DeletePerson = (distinctIds: string[]) => Promise<void>

const TIMEOUT_MS = 8_000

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

export class AnalyticsKeyMissing extends Error {
  override name = "AnalyticsKeyMissing"
}
export class AnalyticsRefused extends Error {
  constructor(status: number) {
    super("the analytics provider refused")
    this.name = `AnalyticsRefused${status}`
  }
}

