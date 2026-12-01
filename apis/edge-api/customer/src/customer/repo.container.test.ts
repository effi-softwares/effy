import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql"
import { migrationSql } from "@effy/edge-shared/testing"
import { Pool } from "pg"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"

/** Only the transport is replaced (the shared query forces RDS TLS); the statements are the real ones. */
const holder = vi.hoisted(() => ({ pool: null as Pool | null }))

vi.mock("@effy/edge-shared", () => ({
  query: (text: string, params?: unknown[]) => holder.pool!.query(text, params as never[]),
}))

import { findByCognitoSub, setAvatar } from "./repo"

const RUN = process.env.CONTAINER_TESTS === "1"

/** The avatar a customer chose, against every migration: written only for a usable account, and only an id the column allows. */
describe.skipIf(!RUN)("customer avatar - against real PostgreSQL", () => {
  let container: StartedPostgreSqlContainer
  let pool: Pool

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:16-alpine").start()
    pool = new Pool({ connectionString: container.getConnectionUri() })
    holder.pool = pool
    await pool.query(migrationSql())
  }, 120_000)

  afterAll(async () => {
    await pool?.end()
    await container?.stop()
  })

  async function customer(over: { status?: string; closure?: string } = {}): Promise<string> {
    const sub = `sub-${Math.random().toString(36).slice(2)}`
    await pool.query(
      `INSERT INTO public.customer (cognito_sub, email, status, closure_state) VALUES ($1, $1 || '@example.test', $2, $3)`,
      [sub, over.status ?? "active", over.closure ?? "open"],
    )
    return sub
  }

  it("starts with none, and writes the one chosen", async () => {
    const sub = await customer()
    expect((await findByCognitoSub(sub))!.avatar).toBeNull()

    const row = await setAvatar(sub, "t03")
    expect(row!.avatar).toBe("t03")
    expect((await findByCognitoSub(sub))!.avatar).toBe("t03")
  })

  it("writes nothing for a barred or closing customer, or one that does not exist", async () => {
    for (const sub of [await customer({ status: "barred" }), await customer({ closure: "closing" })]) {
      expect(await setAvatar(sub, "m01")).toBeNull()
      expect((await findByCognitoSub(sub))!.avatar).toBeNull()
    }
    expect(await setAvatar("nobody", "m01")).toBeNull()
  })

  it("the column refuses anything that is not an avatar's id", async () => {
    const sub = await customer()
    await expect(setAvatar(sub, "not-an-id")).rejects.toThrow(/customer_avatar_ck/)
  })
})
