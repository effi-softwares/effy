import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { transactorFor, type Transactor } from "@effy/edge-shared";
import { notify } from "@effy/edge-shared/notifications";
import { migrationSql } from "@effy/edge-shared/testing";

import { catchUpNotice } from "./catch-up";

/** 110 R11 / FR-031 (135: routes) - the catch-up notice, against real PostgreSQL. */
const RUN = process.env.CONTAINER_TESTS === "1";
const d = RUN ? describe : describe.skip;
const TZ = "Australia/Melbourne";
const SUB = "sub-catch-up";

let container: StartedPostgreSqlContainer;
let pool: Pool;
let transact: Transactor;
let driverId: string;
let runId: string;
let vanId: string;
let seq = 0;

/** A route for the driver in `status`. */
async function route(status = "planned") {
  const r = await pool.query<{ id: string }>(
    `INSERT INTO public.route (run_id, number, driver_id, vehicle_id, status, start_kind, start_latitude, start_longitude,
                               length_km, minutes, grams, started_at, finished_at)
     VALUES ($1, (SELECT coalesce(max(number), 0) + 1 FROM public.route WHERE run_id = $1), $2, $3, $4, 'quarters', -37.8, 144.9, 5, 30, 100,
             CASE WHEN $4 IN ('started', 'finished') THEN now() END, CASE WHEN $4 = 'finished' THEN now() END) RETURNING id`,
    [runId, driverId, vanId, status],
  );
  return r.rows[0]!.id;
}

/** A route_assigned for the driver, its push ending `status`, created `when`. */
async function assigned(status: "no_device" | "sent", when = "now()") {
  const scope = `r-${++seq}`;
  await transact((tx) => notify(tx, { type: "route_assigned", recipients: [{ sub: SUB }], subject: { entityId: scope }, dedupeScope: scope, channels: ["push"] }));
  await pool.query(
    `UPDATE public.notification_delivery d SET status = $2
       FROM public.notification n WHERE n.id = d.notification_id AND n.dedupe_key LIKE $1`,
    [`%:${scope}`, status],
  );
  await pool.query(`UPDATE public.notification SET created_at = ${when} WHERE dedupe_key LIKE $1`, [`%:${scope}`]);
}

const notices = async () =>
  (await pool.query(`SELECT title, importance, pinned_until, destination FROM public.notification WHERE recipient_sub = $1 AND type = 'driver_routes_today'`, [SUB])).rows;

d("driver catch-up notice (110)", () => {
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:16-alpine").start();
    pool = new Pool({ connectionString: container.getConnectionUri() });
    await pool.query(migrationSql());
    transact = transactorFor(pool);
  }, 300_000);

  afterAll(async () => {
    await pool?.end();
    await container?.stop();
  });

  beforeEach(async () => {
    await pool.query("TRUNCATE public.notification_delivery, public.notification, public.route_stop, public.route, public.delivery_run, public.vehicle, public.driver CASCADE");
    driverId = (await pool.query<{ id: string }>(
      `INSERT INTO public.driver (cognito_sub, name, work_email) VALUES ($1, 'Catch Up', 'catch-up@effyshopping.com') RETURNING id`,
      [SUB],
    )).rows[0]!.id;
    runId = (await pool.query<{ id: string }>(
      `INSERT INTO public.delivery_run (run_date, run_time, status, planned_at) VALUES (current_date, '13:00', 'planned', now()) RETURNING id`,
    )).rows[0]!.id;
    vanId = (await pool.query<{ id: string }>(
      `INSERT INTO public.vehicle (registration_plate, make, model, body_type, payload_kg) VALUES ('CU-1', 'Toyota', 'HiAce', 'van', 800) RETURNING id`,
    )).rows[0]!.id;
  });

  it("a route that found no phone, still live: one pinned notice", async () => {
    await assigned("no_device");
    await route("started");
    expect(await transact((tx) => catchUpNotice(tx, SUB, TZ))).toEqual({ created: 1, routes: 1 });
    const [n] = await notices();
    expect(n).toMatchObject({ title: "You have a route today", importance: "important", destination: { kind: "today" } });
    const endOfDay = (await pool.query(`SELECT (((now() AT TIME ZONE $1)::date + 1)::timestamp AT TIME ZONE $1) AS e`, [TZ])).rows[0].e;
    expect(new Date(n.pinned_until).getTime()).toBe(new Date(endOfDay).getTime());
  });

  it("only once a day, however many times they sign in", async () => {
    await assigned("no_device");
    await route();
    await transact((tx) => catchUpNotice(tx, SUB, TZ));
    expect((await transact((tx) => catchUpNotice(tx, SUB, TZ))).created).toBe(0);
    expect(await notices()).toHaveLength(1);
  });

  it("nothing when their phone was told", async () => {
    await assigned("sent");
    await route();
    expect((await transact((tx) => catchUpNotice(tx, SUB, TZ))).created).toBe(0);
  });

  it("nothing when no route is live", async () => {
    await assigned("no_device");
    await route("finished");
    expect(await transact((tx) => catchUpNotice(tx, SUB, TZ))).toEqual({ created: 0, routes: 0 });
  });

  it("nothing for yesterday's missed push", async () => {
    await assigned("no_device", "now() - interval '2 days'");
    await route();
    expect((await transact((tx) => catchUpNotice(tx, SUB, TZ))).created).toBe(0);
  });
});
