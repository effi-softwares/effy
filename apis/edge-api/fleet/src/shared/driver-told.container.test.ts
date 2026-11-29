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
import { resolveException } from "../exceptions/service";
import { clearVehicleCheck, resolveHold, waiveSequence } from "../sequence/service";
import {
  enqueueReturnsDue,
  enqueueRoundChanged,
  enqueueRoundsOpen,
  enqueueRunAssigned,
  enqueueRunsOverdue,
  enqueueVehicleChanged,
} from "./driver-push";

const d = process.env.CONTAINER_TESTS === "1" ? describe : describe.skip;

let container: StartedPostgreSqlContainer;
let pool: Pool;
let driverId: string;
let shopId: string;

const one = async <T,>(sql: string, params: unknown[] = []) => (await pool.query(sql, params as never[])).rows[0] as T;
const told = async () =>
  (await pool.query<{ type: string; title: string; body: string; destination: { kind: string } }>(
    `SELECT n.type, n.title, n.body, n.destination FROM public.notification n
       JOIN public.notification_delivery dl ON dl.notification_id = n.id AND dl.channel = 'push'
      WHERE n.recipient_sub = 'sub-told' ORDER BY n.created_at, n.type`,
  )).rows;

async function aPackage(n: string): Promise<{ sf: string; order: string }> {
  const cust = await one<{ id: string }>(
    `INSERT INTO public.customer (cognito_sub, email) VALUES ('c-' || gen_random_uuid(), (gen_random_uuid() || '@effyshopping.com')::citext) RETURNING id`,
  );
  const order = await one<{ id: string }>(
    `INSERT INTO public."order" (customer_id, order_number, item_subtotal_amount, grand_total_amount, delivery_address, status, delivery_type, delivery_type_reason)
     VALUES ($1, $2, 10, 12, '{"city":"Fitzroy","postalCode":"3065"}'::jsonb, 'paid', 'effy', 'in_coverage') RETURNING id`, [cust.id, `EFY-TD${n}`],
  );
  const sf = await one<{ id: string }>(
    `INSERT INTO public.shop_fulfillment (order_id, shop_id, item_count, subtotal_amount, status, delivery_method)
     VALUES ($1, $2, 1, 10, 'collected', 'same_day') RETURNING id`, [order.id, shopId],
  );
  return { sf: sf.id, order: order.id };
}

async function aRound(opts: { kind?: "collection" | "delivery"; status?: string; deadline?: string; start?: string | null } = {}): Promise<string> {
  const kind = opts.kind ?? "delivery";
  const wave = await one<{ id: string }>(`INSERT INTO public.dispatch_wave (kind, planned_for, trigger) VALUES ($1, now(), 'schedule') RETURNING id`, [kind]);
  return (await one<{ id: string }>(
    `INSERT INTO public.driver_round (wave_id, driver_id, kind, status, deadline_at, window_start_at, created_at)
     VALUES ($1, $2, $3, $4, ${opts.deadline ?? "now() + interval '6 hours'"}, ${opts.start ?? "NULL"}, now() - interval '3 hours') RETURNING id`,
    [wave.id, driverId, kind, opts.status ?? "planned"],
  )).id;
}

async function aDrop(roundId: string, n: string, status = "pending", extra = ""): Promise<string> {
  const { sf, order } = await aPackage(n);
  const stop = await one<{ id: string }>(
    `INSERT INTO public.round_stop (round_id, kind, order_id, status, completed_at) VALUES ($1, 'customer_drop', $2, $3, ${extra || "NULL"}) RETURNING id`,
    [roundId, order, status],
  );
  await pool.query(`INSERT INTO public.round_package (stop_id, shop_fulfillment_id) VALUES ($1, $2)`, [stop.id, sf]);
  return stop.id;
}

d("123 - what a driver is told", () => {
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
    await pool.query(`TRUNCATE public.notification_delivery, public.notification, public.vehicle_check, public.package_hold,
                               public.round_sequence_waiver, public.round_package, public.round_stop, public.driver_round, public.dispatch_wave,
                               public.shop_fulfillment, public."order", public.customer, public.vehicle_holding, public.vehicle,
                               public.driver_duty_session, public.driver, public.shop, public.delivery_settings CASCADE`);
    driverId = (await one<{ id: string }>(
      `INSERT INTO public.driver (cognito_sub, name, work_email) VALUES ('sub-told', 'Told Driver', 'told.fleet@effyshopping.com') RETURNING id`,
    )).id;
    shopId = (await one<{ id: string }>(`INSERT INTO public.shop (code, name) VALUES ('TDF', 'Told Shop') RETURNING id`)).id;
  });

  it("a run assigned, changed and taken away names the run and what is left", async () => {
    const roundId = await aRound({ status: "in_progress", start: "now() + interval '4 hours'" });
    await aDrop(roundId, "1");
    await aDrop(roundId, "2", "done", "now()");
    await enqueueRunAssigned(pool, roundId);
    await enqueueRunAssigned(pool, roundId);
    await enqueueRoundChanged(pool, roundId, driverId, "added");
    await pool.query(`UPDATE public.driver_round SET status = 'cancelled' WHERE id = $1`, [roundId]);
    await enqueueRoundChanged(pool, roundId, driverId, "removed");
    const rows = await told();
    expect(rows.map((r) => [r.type, r.title])).toEqual([
      ["run_assigned", "New run assigned"],
      ["run_changed", "Work was added to your run"],
      ["run_withdrawn", "A run was taken off you"],
    ]);
    expect(rows[0]!.body).toMatch(/^Delivery run · .+ – .+ · 1 drop$/);
    expect(rows[1]!.body).toMatch(/1 drop now$/);
    expect(rows[2]!.body).not.toMatch(/drop/);
  });

  it("open: once, when it opened a moment ago and was assigned before that", async () => {
    // Opens at start − lead (45 min by default): five minutes ago.
    const roundId = await aRound({ start: "now() + interval '40 minutes'" });
    await aDrop(roundId, "3");
    await enqueueRoundsOpen(pool, new Date());
    expect(await told()).toEqual([]); // never assigned before it opened
    await enqueueRunAssigned(pool, roundId);
    await pool.query(`UPDATE public.notification SET created_at = now() - interval '2 hours'`);
    await enqueueRoundsOpen(pool, new Date());
    await enqueueRoundsOpen(pool, new Date());
    expect((await told()).map((r) => r.title)).toEqual(["New run assigned", "Your delivery run is open"]);
  });

  it("late: once, by the Exceptions screen's own rule, and not for an old one", async () => {
    const justNow = await aRound({ start: "now() + interval '20 minutes'" }); // opened 25 min ago, overdue 20 after
    await aDrop(justNow, "4");
    const old = await aRound({ start: "now() - interval '3 hours'" });
    await aDrop(old, "5");
    await enqueueRunsOverdue(pool, new Date());
    await enqueueRunsOverdue(pool, new Date());
    const rows = await told();
    expect(rows.map((r) => [r.type, r.title])).toEqual([["run_overdue", "Load your van"]]);
    expect(rows[0]!.body).toMatch(/running late$/);
  });

  it("returns: after the last drop, when something failed and has not come back", async () => {
    const roundId = await aRound({ status: "in_progress" });
    await aDrop(roundId, "6", "done", "now() - interval '50 minutes'");
    await aDrop(roundId, "7", "skipped", "now() - interval '40 minutes'");
    const open = await aDrop(roundId, "8");
    await enqueueReturnsDue(pool, new Date());
    expect(await told()).toEqual([]);
    await pool.query(`UPDATE public.round_stop SET status = 'skipped', completed_at = now() - interval '35 minutes' WHERE id = $1`, [open]);
    await enqueueReturnsDue(pool, new Date());
    await enqueueReturnsDue(pool, new Date());
    expect((await told()).map((r) => [r.title, r.destination.kind])).toEqual([["You still have 2 packages to return", "today"]]);
  });

  it("dispatch's answers: go ahead, hold, report, clearance, duty - each once, a repeat says nothing", async () => {
    const roundId = await aRound({ status: "in_progress" });
    const stop = await aDrop(roundId, "9", "skipped", "now()");
    await waiveSequence(roundId, "Phone failed", "staff-1");
    await waiveSequence(roundId, "Phone failed", "staff-1");

    const { sf } = await aPackage("10");
    const hold = await one<{ id: string }>(
      `INSERT INTO public.package_hold (shop_fulfillment_id, step, reason, driver_id, round_id, change_id) VALUES ($1, 'load', 'damaged', $2, $3, gen_random_uuid()) RETURNING id`,
      [sf, driverId, roundId],
    );
    await resolveHold(hold.id, "lost", "staff-1");
    await resolveHold(hold.id, "found", "staff-1");

    const ex = await one<{ id: string }>(
      `INSERT INTO public.delivery_attempt_failure (stop_id, reason, driver_id, failed_at, change_id) VALUES ($1, 'nobody_home', $2, now(), gen_random_uuid()) RETURNING id`, [stop, driverId],
    );
    await resolveException(ex.id, "staff-1", null, "redelivered");
    await resolveException(ex.id, "staff-1", null, "redelivered");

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
      ["run_go_ahead", "You can go ahead", "run"],
      ["package_hold_settled", "The package you reported is lost", "today"],
      ["delivery_report_closed", "Dispatch closed your report", "today"],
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
