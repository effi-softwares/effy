import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { migrationSql } from "@effy/edge-shared/testing";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const holder = vi.hoisted(() => ({ pool: null as Pool | null }));

vi.mock("@effy/edge-shared", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("@effy/edge-shared");
  return {
    ...actual,
    query: (text: string, params?: unknown[]) => holder.pool!.query(text, params as never[]),
    pooled: { query: (text: string, params?: unknown[]) => holder.pool!.query(text, params as never[]) },
    withTransaction: async (fn: (c: unknown) => unknown) => {
      const client = await holder.pool!.connect();
      try {
        await client.query("BEGIN");
        const out = await fn(client);
        await client.query("COMMIT");
        return out;
      } catch (e) {
        await client.query("ROLLBACK");
        throw e;
      } finally {
        client.release();
      }
    },
  };
});

// 135: standing a driver down mirrors to Cognito and ends phone sign-ins; neither is under test here.
vi.mock("../drivers/cognito", () => ({
  createDriverUser: vi.fn(), disableDriverUser: vi.fn(async () => undefined), enableDriverUser: vi.fn(async () => undefined),
  lookupDriverUser: vi.fn(), DriverUserExistsError: class extends Error {},
}));
vi.mock("../phones/service", async () => ({ ...(await vi.importActual<object>("../phones/service")), finishSignOut: vi.fn(async () => undefined) }));

import { transactorFor } from "@effy/edge-shared";
import { setStatus } from "../drivers/service";
import { runRetention } from "./job";
import * as repo from "./repository";
import { RETENTION_PERIODS } from "./periods";

/** 131: a departed driver's data against the real schema. */
const RUN = process.env.CONTAINER_TESTS === "1";

describe.skipIf(!RUN)("131 - a driver's data when they leave", () => {
  let container: StartedPostgreSqlContainer;
  let pool: Pool;
  let seq = 0;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:16-alpine").start();
    pool = new Pool({ connectionString: container.getConnectionUri() });
    holder.pool = pool;
    await pool.query(migrationSql());
  }, 180_000);

  afterAll(async () => {
    await pool?.end();
    await container?.stop();
  });

  /** A driver who left `daysAgo` days ago, with every personal detail, a PIN, a notification, a push token and history. */
  async function leaver(daysAgo: number): Promise<{ id: string; sub: string }> {
    const sub = `sub-ret-${++seq}`;
    const id = (await pool.query<{ id: string }>(
      `INSERT INTO public.driver (cognito_sub, name, work_email, status, contact_phone, emergency_contact_name, emergency_contact_phone,
                                  notes, licence_reference, licence_expires_on, licence_class, avatar, started_on, left_on, status_changed_at)
       VALUES ($1, $2, $3, 'offboarded', '0400000000', 'Kim', '0400000001', 'Good driver', 'L123', '2030-01-01', 'C', 'a14',
               '2025-06-01', current_date - $4::int, now() - make_interval(days => $4::int))
       RETURNING id`,
      [sub, `Sam Rivera ${seq}`, `sam.${seq}@effyshopping.com`, daysAgo],
    )).rows[0]!.id;
    await pool.query(`INSERT INTO public.driver_pin (driver_id, pin_hash, pin_salt) VALUES ($1, '\\x01', '\\x02')`, [id]);
    await pool.query(
      `INSERT INTO public.device_token (subject_sub, audience, platform, fcm_token) VALUES ($1, 'driver', 'android', $2)`,
      [sub, `tok-${seq}`],
    );
    await pool.query(
      `INSERT INTO public.driver_duty_session (driver_id, started_at, ended_at) VALUES ($1, now() - interval '200 days', now() - interval '199 days 20 hours')`,
      [id],
    );
    await pool.query(
      `INSERT INTO admin.audit_log (actor_sub, action, target_type, target_id, detail)
       VALUES ('staff', 'driver.updated', 'driver', $1, '{"changed":["notes","licenceClass","name"],"values":{"notes":"Good driver","licenceClass":"C","name":"Sam"}}'::jsonb)`,
      [id],
    );
    return { id, sub };
  }

  const row = (id: string) =>
    pool.query(`SELECT * FROM public.driver WHERE id = $1`, [id]).then((r) => r.rows[0] as Record<string, unknown>);

  const deps = (over: Partial<Parameters<typeof runRetention>[0]> = {}) => ({
    db: pool,
    transact: transactorFor(pool),
    deleteSignIn: vi.fn(async () => undefined),
    analytics: vi.fn(async () => vi.fn(async () => undefined)),
    remindHold: vi.fn(async () => undefined),
    ...over,
  });

  it("135: a driver who leaves or is suspended has their location forgotten at once", async () => {
    const id = (await pool.query<{ id: string }>(
      `INSERT INTO public.driver (cognito_sub, name, work_email, status) VALUES ('sub-loc', 'Lee Park', 'lee.park@effyshopping.com', 'active') RETURNING id`,
    )).rows[0]!.id;
    await pool.query(`INSERT INTO public.driver_location (driver_id, latitude, longitude, recorded_at) VALUES ($1, -37.8, 144.9, now())`, [id]);
    const scope = { log: { error: vi.fn(), info: vi.fn(), warn: vi.fn() } } as never;
    await setStatus(id, "offboarded", "Moved interstate", "staff-sub", scope);
    const left = await pool.query(`SELECT 1 FROM public.driver_location WHERE driver_id = $1`, [id]);
    expect(left.rowCount).toBe(0);
  });

  it("erases personal extras at 90 days and keeps the work record; not a day before", async () => {
    const due = await leaver(91);
    const early = await leaver(10);
    const d = deps();
    const out = await runRetention(d);
    expect(out.erased).toBeGreaterThanOrEqual(1);

    const r = await row(due.id);
    for (const col of ["contact_phone", "emergency_contact_name", "emergency_contact_phone", "notes", "licence_reference", "licence_expires_on", "licence_class", "avatar"]) {
      expect(r[col], col).toBeNull();
    }
    expect(r.personal_erased_at).not.toBeNull();
    expect(String(r.name)).toMatch(/^Sam Rivera/);
    expect(await pool.query(`SELECT 1 FROM public.driver_pin WHERE driver_id = $1`, [due.id]).then((x) => x.rowCount)).toBe(0);
    expect(await pool.query(`SELECT 1 FROM public.device_token WHERE subject_sub = $1`, [due.sub]).then((x) => x.rowCount)).toBe(0);
    expect(await pool.query(`SELECT 1 FROM public.driver_duty_session WHERE driver_id = $1`, [due.id]).then((x) => x.rowCount)).toBe(1);
    const audit = (await pool.query<{ detail: { values: Record<string, unknown> } }>(
      `SELECT detail FROM admin.audit_log WHERE target_id = $1 AND action = 'driver.updated'`, [due.id])).rows[0]!.detail;
    expect(audit.values).toEqual({ name: "Sam" });
    expect(d.deleteSignIn).toHaveBeenCalledWith(expect.stringMatching(/^sam\./));
    expect((await pool.query(`SELECT done_at FROM public.driver_erasure WHERE driver_id = $1`, [due.id])).rows[0]!.done_at).not.toBeNull();

    expect((await row(early.id)).personal_erased_at).toBeNull();
  });

  it("an outside step that fails is finished by the next run, never reported done", async () => {
    const d = await leaver(120);
    const failing = deps({ deleteSignIn: vi.fn(async () => { throw Object.assign(new Error("down"), { name: "ServiceUnavailable" }); }) });
    const first = await runRetention(failing);
    expect(first.failures).toBeGreaterThanOrEqual(1);
    const pending = (await pool.query(`SELECT done_at, last_error FROM public.driver_erasure WHERE driver_id = $1`, [d.id])).rows[0]!;
    expect(pending).toMatchObject({ done_at: null, last_error: "ServiceUnavailable" });

    await runRetention(deps());
    expect((await pool.query(`SELECT done_at FROM public.driver_erasure WHERE driver_id = $1`, [d.id])).rows[0]!.done_at).not.toBeNull();
  });

  it("a hold stops it; released, the next run erases", async () => {
    const d = await leaver(95);
    await pool.query(`INSERT INTO public.driver_erasure_hold (driver_id, reason, placed_by) VALUES ($1, 'Accident claim', 'admin-1')`, [d.id]);
    await runRetention(deps());
    expect((await row(d.id)).personal_erased_at).toBeNull();
    await transactorFor(pool)((tx) => repo.releaseHold(tx, d.id, "admin-1"));
    await runRetention(deps());
    expect((await row(d.id)).personal_erased_at).not.toBeNull();
  });

  it("after 7 years the work record stops naming them, and their hours still count", async () => {
    const d = await leaver(7 * 366);
    await runRetention(deps());
    const r = await row(d.id);
    expect(String(r.name)).toMatch(/^Former driver \d+$/);
    expect(String(r.work_email)).toMatch(/^former-driver-\d+@erased\.invalid$/);
    expect(r.anonymised_at).not.toBeNull();
    expect(await pool.query(`SELECT 1 FROM public.driver WHERE name ILIKE 'Sam Rivera%' AND id = $1`, [d.id]).then((x) => x.rowCount)).toBe(0);
    expect(await pool.query(`SELECT 1 FROM public.driver_duty_session WHERE driver_id = $1`, [d.id]).then((x) => x.rowCount)).toBe(1);
  });

  it("the profile states the dates, and a hold", async () => {
    const d = await leaver(5);
    await pool.query(`INSERT INTO public.driver_erasure_hold (driver_id, reason, placed_by) VALUES ($1, 'Claim', 'admin-1')`, [d.id]);
    const { retention, personalErased } = await repo.retentionOf(pool, d.id, RETENTION_PERIODS);
    expect(personalErased).toBe(false);
    expect(retention).toMatchObject({ personalErasedAt: null, hold: { reason: "Claim", placedBy: "admin-1" } });
    expect(Date.parse(retention!.personalEraseOn) - Date.parse(retention!.leftOn)).toBe(90 * 86_400_000);
  });
});
