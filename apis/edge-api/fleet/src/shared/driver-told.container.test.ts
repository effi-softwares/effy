import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** 123: every moment a driver is told, once, in words that name the run - against real Postgres. */

const holder = vi.hoisted(() => ({ pool: null as Pool | null }));

vi.mock("@effy/edge-shared", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("@effy/edge-shared");
  return {
    ...actual,
    query: (text: string, params?: unknown[]) => holder.pool!.query(text, params as never[]),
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

import { migrationSql } from "@effy/edge-shared/testing";

import { endDutySession } from "../duty/service";
import { clearVehicleCheck } from "../vehicle-checks/service";
import { enqueueVehicleChanged } from "./driver-push";

const d = process.env.CONTAINER_TESTS === "1" ? describe : describe.skip;

let container: StartedPostgreSqlContainer;
let pool: Pool;
let driverId: string;

const one = async <T,>(sql: string, params: unknown[] = []) => (await pool.query(sql, params as never[])).rows[0] as T;
const told = async () =>
  (await pool.query<{ type: string; title: string; body: string; destination: { kind: string } }>(
    `SELECT n.type, n.title, n.body, n.destination FROM public.notification n
       JOIN public.notification_delivery dl ON dl.notification_id = n.id AND dl.channel = 'push'
      WHERE n.recipient_sub = 'sub-told' ORDER BY n.created_at, n.type`,
  )).rows;

d("123 - what a driver is told by back-office's fleet tools", () => {
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:16-alpine").start();
    pool = new Pool({ connectionString: container.getConnectionUri() });
    holder.pool = pool;
    await pool.query(migrationSql());
  }, 300_000);

  afterAll(async () => {
    await pool?.end();
    await container?.stop();
  });

  beforeEach(async () => {
    await pool.query(`TRUNCATE public.notification_delivery, public.notification, public.vehicle_check, public.vehicle_holding, public.vehicle,
                               public.driver_duty_session, public.driver CASCADE`);
    driverId = (await one<{ id: string }>(
      `INSERT INTO public.driver (cognito_sub, name, work_email) VALUES ('sub-told', 'Told Driver', 'told.fleet@effyshopping.com') RETURNING id`,
    )).id;
  });

  it("a vehicle issued, returned and cleared, and being taken off duty - each once, a repeat says nothing", async () => {
    const vehicle = await one<{ id: string }>(
      `INSERT INTO public.vehicle (registration_plate, make, model, body_type) VALUES ('TLD123', 'Toyota', 'HiAce', 'van') RETURNING id`,
    );
    const holding = await one<{ id: string }>(`INSERT INTO public.vehicle_holding (vehicle_id, driver_id, issued_by_sub) VALUES ($1, $2, 'staff-1') RETURNING id`, [vehicle.id, driverId]);
    await enqueueVehicleChanged(pool, holding.id, "issued");
    await enqueueVehicleChanged(pool, holding.id, "returned");
    const check = await one<{ id: string }>(
      `INSERT INTO public.vehicle_check (driver_id, vehicle_id, local_date, answers, unsafe, minor, change_id) VALUES ($1, $2, now()::date, '[]'::jsonb, true, false, gen_random_uuid()) RETURNING id`,
      [driverId, vehicle.id],
    );
    await clearVehicleCheck(check.id, "New tyre", "staff-1");
    await clearVehicleCheck(check.id, "New tyre", "staff-1");

    const session = await one<{ id: string }>(`INSERT INTO public.driver_duty_session (driver_id, started_at) VALUES ($1, now()) RETURNING id`, [driverId]);
    await endDutySession(session.id, "staff-1");

    expect((await told()).map((r) => [r.type, r.title, r.destination.kind])).toEqual([
      ["vehicle_changed", "You have a vehicle", "account"],
      ["vehicle_changed", "Your vehicle was returned", "account"],
      ["vehicle_cleared", "Your vehicle is cleared to drive", "today"],
      ["duty_ended", "Dispatch took you off duty", "today"],
    ]);
  });

  it("a driver who is not active is told nothing", async () => {
    await pool.query(`UPDATE public.driver SET status = 'suspended'`);
    const session = await one<{ id: string }>(`INSERT INTO public.driver_duty_session (driver_id, started_at) VALUES ($1, now()) RETURNING id`, [driverId]);
    await endDutySession(session.id, "staff-1");
    expect(await told()).toEqual([]);
  });
});
