import { describe, expect, it, vi } from "vitest"

const getSecretString = vi.hoisted(() => vi.fn(async () => '{"key":"phx_test_key_value"}'))
// 131: the client moved to the shared library, with this test; it reads its secret through `./secrets`.
vi.mock("./secrets", () => ({ getSecretString }))

import { analyticsDeleter } from "./analytics-deletion"

const env = { POSTHOG_API_HOST: "https://us.posthog.com", POSTHOG_PROJECT_ID: "42", POSTHOG_PRIVATE_KEY_ARN: "arn" } as NodeJS.ProcessEnv
const answering = (status: number, body: unknown) => vi.fn(async (..._a: unknown[]) => new Response(JSON.stringify(body), { status }))

describe("122/131: asking the analytics provider to delete a person", () => {
  it("sends the ids with their events and recordings, and the key only as a header", async () => {
    const f = answering(202, { persons_queued_for_deletion: 1, deletion_errors: [] })
    await (await analyticsDeleter(env, f as never))!(["c-1", "sub-1"])
    const [url, init] = f.mock.calls[0] as [string, RequestInit]
    expect(url).toBe("https://us.posthog.com/api/projects/42/persons/bulk_delete/")
    expect(JSON.parse(String(init.body))).toEqual({ distinct_ids: ["c-1", "sub-1"], delete_events: true, delete_recordings: true })
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer phx_test_key_value")
  })

  it("someone the provider never met is done (they never agreed to analytics)", async () => {
    const f = answering(202, { persons_found: 0, deletion_errors: [] })
    await expect((await analyticsDeleter(env, f as never))!(["c-1"])).resolves.toBeUndefined()
  })

  it("an error status, or a 202 that lists errors, is a refusal", async () => {
    for (const [status, body] of [[500, {}], [403, {}], [202, { deletion_errors: [{ person_uuid: "x" }] }]] as const) {
      const f = answering(status, body)
      await expect((await analyticsDeleter(env, f as never))!(["c-1"])).rejects.toMatchObject({ name: `AnalyticsRefused${status}` })
    }
  })

  it("not configured is null; an unseeded key throws", async () => {
    expect(await analyticsDeleter({ ...env, POSTHOG_PROJECT_ID: "none" })).toBeNull()
    expect(await analyticsDeleter({ ...env, POSTHOG_API_HOST: undefined })).toBeNull()
    getSecretString.mockResolvedValueOnce("{}")
    await expect(analyticsDeleter(env)).rejects.toMatchObject({ name: "AnalyticsKeyMissing" })
  })
})
