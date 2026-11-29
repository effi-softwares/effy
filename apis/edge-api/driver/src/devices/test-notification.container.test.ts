import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { listInbox } from "@effy/edge-shared/notifications";
import { migrationSql } from "@effy/edge-shared/testing";

import { sendTestNotification } from "./test-notification";

/** 123 US4 - the driver's test: to their own phones, once a minute, and gone in fifteen. */
const d = process.env.CONTAINER_TESTS === "1" ? describe : describe.skip;
let container: StartedPostgreSqlContainer;
let pool: Pool;

d("the driver's test notification", () => {
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:16-alpine").start();
    pool = new Pool({ connectionString: container.getConnectionUri() });
    await pool.query(migrationSql());
  }, 300_000);
  afterAll(async () => {
    await pool?.end();
    await container?.stop();
  });
  beforeEach(async () => {
    await pool.query("TRUNCATE public.notification_delivery, public.notification, public.device_token CASCADE");
  });

  it("sends nothing without a phone", async () => {
    expect(await sendTestNotification(pool, "dr-1")).toBe("no_phone");
    expect((await pool.query("SELECT 1 FROM public.notification")).rowCount).toBe(0);
  });

  it("goes to that driver once a minute and expires", async () => {
    await pool.query(`INSERT INTO public.device_token (subject_sub, audience, platform, fcm_token) VALUES ('dr-1', 'driver', 'android', 'tok-1')`);
    const now = new Date();
    expect(await sendTestNotification(pool, "dr-1", now)).toBe("sent");
    expect(await sendTestNotification(pool, "dr-1", now)).toBe("too_soon");
    expect(await sendTestNotification(pool, "dr-1", new Date(now.getTime() + 61_000))).toBe("sent");
    const rows = (await pool.query(`SELECT recipient_sub, category, expires_at - $1::timestamptz AS lasts FROM public.notification ORDER BY created_at`, [now.toISOString()])).rows;
    expect(rows.map((r) => [r.recipient_sub, r.category])).toEqual([["dr-1", "work"], ["dr-1", "work"]]);
    await pool.query(`UPDATE public.notification SET expires_at = now() - interval '1 second'`);
    expect((await listInbox("dr-1", "driver", {}, pool)).items).toEqual([]);
  });
});
