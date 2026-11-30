import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** Where a package is, derived from the dispatch rows across six tables, against the real schema. */

const holder = vi.hoisted(() => ({ pool: null as Pool | null }));

vi.mock("@effy/edge-shared", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  query: (text: string, params?: unknown[]) => holder.pool!.query(text, params as never[]),
  withTransaction: async (fn: (c: unknown) => unknown) => fn(holder.pool),
  proposedRefunds: async () => [],
  // Pilot fix 23: a signed link, without signing.
  imageUrlOrNull: async (key: string | null | undefined) => (key ? `https://signed.example/${key}` : null),
}));

import { migrationSql } from "@effy/edge-shared/testing";
import { parseListQuery } from "@effy/edge-shared";
import { ORDER_LIST_SPEC } from "./list";

/** A list request as the route parses it (103). */
const req = (qs: Record<string, string | undefined>) => parseListQuery({ pageSize: "100", ...qs }, ORDER_LIST_SPEC);

import { getOrder, listOrders } from "./service";

const RUN = process.env.CONTAINER_TESTS === "1";

describe.skipIf(!RUN)("073 - package status on the order reads (real migrations)", () => {
  let container: StartedPostgreSqlContainer;
  let pool: Pool;
  let seq = 0;

  const one = async <T extends Record<string, unknown>>(sql: string, params: unknown[] = []) =>
    (await pool.query<T>(sql, params as never[])).rows[0]!;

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
    await pool.query(`TRUNCATE public.delivery_attempt_failure, public.delivery_proof, public.package_arrival,
                               public.carrier_handoff, public.hub_checkin, public.round_package,
                               public.round_stop, public.driver_round, public.dispatch_wave,
                               public.shop_fulfillment, public."order", public.customer,
                               public.driver, public.shop CASCADE`);
  });

  /** A paid order with one package from one shop, in `status`. */
  async function aPackage(method: "standard" | "same_day", status = "ready_for_pickup") {
    seq += 1;
    const cust = await one<{ id: string }>(
      `INSERT INTO public.customer (cognito_sub, email) VALUES ($1, $2) RETURNING id`,
      [`c-${seq}`, `c${seq}@example.com`],
    );
    const order = await one<{ id: string }>(
      `INSERT INTO public."order" (customer_id, order_number, status, item_subtotal_amount, delivery_fee_amount,
                                   grand_total_amount, delivery_address, placed_at, delivery_type, delivery_type_reason)
       VALUES ($1, $2, 'paid', 10, 0, 10, '{"city":"Richmond","postalCode":"3121"}'::jsonb, now(), 'effy', 'in_coverage') RETURNING id`,
      [cust.id, `EFY-ST${seq}`],
    );
    const shop = await one<{ id: string }>(`INSERT INTO public.shop (code, name) VALUES ($1, 'Shop') RETURNING id`, [`S${seq}`]);
    const sf = await one<{ id: string }>(
      `INSERT INTO public.shop_fulfillment (order_id, shop_id, item_count, subtotal_amount, status, delivery_method)
       VALUES ($1, $2, 1, 10, $3, $4) RETURNING id`,
      [order.id, shop.id, status, method],
    );
    return { orderId: order.id, sfId: sf.id, shopId: shop.id };
  }

  async function aDriver(name: string) {
    return (await one<{ id: string }>(
      `INSERT INTO public.driver (cognito_sub, name, work_email) VALUES ($1, $2, $3) RETURNING id`,
      [`sub-${name}-${seq}`, name, `${name.toLowerCase()}${seq}@effyshopping.com`],
    )).id;
  }

  /** Put the package on a round of `kind` for `driverId`, in `state`, at a stop in `stopStatus`. */
  async function onRound(kind: "collection" | "delivery", p: { sfId: string; shopId: string; orderId: string }, driverId: string, state: string, stopStatus = "pending") {
    const wave = await one<{ id: string }>(`INSERT INTO public.dispatch_wave (kind, planned_for, trigger) VALUES ($1, now(), 'schedule') RETURNING id`, [kind]);
    const round = await one<{ id: string }>(
      `INSERT INTO public.driver_round (wave_id, driver_id, kind, deadline_at) VALUES ($1, $2, $3, now() + interval '2 hours') RETURNING id`,
      [wave.id, driverId, kind],
    );
    const stop = await one<{ id: string }>(
      kind === "collection"
        ? `INSERT INTO public.round_stop (round_id, kind, shop_id, status) VALUES ($1, 'shop_pickup', $2, $3) RETURNING id`
        : `INSERT INTO public.round_stop (round_id, kind, order_id, status) VALUES ($1, 'customer_drop', $2, $3) RETURNING id`,
      [round.id, kind === "collection" ? p.shopId : p.orderId, stopStatus],
    );
    await pool.query(`INSERT INTO public.round_package (stop_id, shop_fulfillment_id, state) VALUES ($1, $2, $3)`, [stop.id, p.sfId, state]);
    return { roundId: round.id, stopId: stop.id };
  }

  const statusOf = async (orderId: string) => (await getOrder(orderId))!.packages[0]!.statusView!;

  // Read "At hub" / "Out for delivery" from the shop status alone before.
  it.each(["standard", "same_day"] as const)("S2 - a %s package just collected is With driver, naming them", async (method) => {
    const p = await aPackage(method, "collected");
    await onRound("collection", p, await aDriver("Ada"), "picked_up", "done");

    expect(await statusOf(p.orderId)).toEqual({ status: "with_driver", word: "With driver", detail: null, driverName: "Ada" });
    const { items } = await listOrders(req({}));
    expect(items.find((i) => i.id === p.orderId)!.statusView!.status).toBe("with_driver");
  });

  it("checked in at the hub → At hub", async () => {
    const p = await aPackage("standard", "collected");
    const ada = await aDriver("Ada");
    const { roundId } = await onRound("collection", p, ada, "picked_up", "done");
    await pool.query(`INSERT INTO public.hub_checkin (round_id, driver_id, packages_expected, packages_arrived) VALUES ($1, $2, 1, 1)`, [roundId, ada]);

    expect((await statusOf(p.orderId)).status).toBe("at_hub");
  });

  it("S4 - same-day: on a round → At hub; drop started → Out for delivery; proof → Delivered", async () => {
    const p = await aPackage("same_day", "collected");
    const ada = await aDriver("Ada");
    const ben = await aDriver("Ben");
    const c = await onRound("collection", p, ada, "picked_up", "done");
    await pool.query(`INSERT INTO public.hub_checkin (round_id, driver_id, packages_expected, packages_arrived) VALUES ($1, $2, 1, 1)`, [c.roundId, ada]);
    const d = await onRound("delivery", p, ben, "assigned", "pending");
    expect((await statusOf(p.orderId)).status).toBe("at_hub");

    await pool.query(`UPDATE public.round_stop SET status = 'out_for_delivery' WHERE id = $1`, [d.stopId]);
    expect(await statusOf(p.orderId)).toMatchObject({ status: "out_for_delivery", driverName: "Ben" });

    await pool.query(`UPDATE public.shop_fulfillment SET status = 'delivered' WHERE id = $1`, [p.sfId]);
    expect((await statusOf(p.orderId)).status).toBe("delivered");
  });

  it("S4 - a failed attempt → Problem, saying why", async () => {
    const p = await aPackage("same_day", "collected");
    const ben = await aDriver("Ben");
    const d = await onRound("delivery", p, ben, "assigned", "skipped");
    await pool.query(
      `INSERT INTO public.delivery_attempt_failure (stop_id, reason, driver_id, failed_at, change_id)
       VALUES ($1, 'nobody_home', $2, now(), gen_random_uuid())`,
      [d.stopId, ben],
    );
    expect(await statusOf(p.orderId)).toMatchObject({ status: "problem", detail: "Delivery attempt failed - nobody home" });
  });

  it("pilot fix 23 - a delivered package shows the driver's proof: how, who, when and a signed picture", async () => {
    const p = await aPackage("same_day", "delivered");
    const sam = await aDriver("Sam");
    const d = await onRound("delivery", p, sam, "delivered", "done");
    await pool.query(
      `INSERT INTO public.delivery_proof (stop_id, method, media_key, note, captured_by_driver_id, captured_at, change_id)
       VALUES ($1, 'photo', 'proof/x/abc.jpg', 'Behind the pot plant', $2, now(), gen_random_uuid())`,
      [d.stopId, sam],
    );
    await pool.query(`INSERT INTO public.package_arrival (shop_fulfillment_id, source) VALUES ($1, 'driver_proof')`, [p.sfId]);
    const arrival = (await getOrder(p.orderId))!.packages[0]!.arrival!;
    expect(arrival.proof).toMatchObject({
      method: "photo", imageUrl: "https://signed.example/proof/x/abc.jpg", driverName: "Sam", note: "Behind the pot plant",
    });
  });

  it("pilot fix 23 - an arrival back-office recorded carries no proof", async () => {
    const p = await aPackage("same_day", "collected");
    await pool.query(`INSERT INTO public.package_arrival (shop_fulfillment_id, source, recorded_by_sub) VALUES ($1, 'staff_recorded', 'staff')`, [p.sfId]);
    expect((await getOrder(p.orderId))!.packages[0]!.arrival!.proof).toBeUndefined();
  });

  it("S5 - standard: handed over → With carrier; arrival → Delivered", async () => {
    const p = await aPackage("standard", "collected");
    await pool.query(`INSERT INTO public.carrier_handoff (shop_fulfillment_id, recorded_by_sub) VALUES ($1, 'staff')`, [p.sfId]);
    expect((await statusOf(p.orderId)).status).toBe("with_carrier");
    await pool.query(`INSERT INTO public.package_arrival (shop_fulfillment_id, source, recorded_by_sub) VALUES ($1, 'staff_recorded', 'staff')`, [p.sfId]);
    expect((await statusOf(p.orderId)).status).toBe("delivered");
  });

  it("not collected at the shop → Problem, not Ready", async () => {
    const p = await aPackage("standard", "ready_for_pickup");
    await onRound("collection", p, await aDriver("Ada"), "not_available", "done");
    expect(await statusOf(p.orderId)).toMatchObject({ status: "problem", detail: "Not collected at the shop" });
  });

  it("ready with nobody yet → Ready", async () => {
    const p = await aPackage("standard");
    expect((await statusOf(p.orderId)).status).toBe("ready");
  });

  it("shows the collecting driver, how they were chosen, and whether it can still be moved", async () => {
    const p = await aPackage("standard");
    const ada = await aDriver("Ada");
    await onRound("collection", p, ada, "assigned");
    await pool.query(`UPDATE public.round_package SET assigned_note = 'Auto-assigned - fewest packages today (2)'`);

    const pkg = (await getOrder(p.orderId))!.packages[0]!;
    expect(pkg.collect).toMatchObject({ driver: { id: ada, name: "Ada" }, how: "Auto-assigned - fewest packages today (2)", movable: true });
    expect(pkg.deliver).toBeNull();
    const row = (await listOrders(req({}))).items.find((i) => i.id === p.orderId)!;
    expect(row.drivers.collect).toEqual(["Ada"]);
    expect(row.needsDriver).toBe(false);
  });

  it("a collected package is not movable", async () => {
    const p = await aPackage("standard", "collected");
    await onRound("collection", p, await aDriver("Ada"), "picked_up", "done");
    expect((await getOrder(p.orderId))!.packages[0]!.collect).toMatchObject({ movable: false });
  });

  it("an unassigned package says why in one line, and the list filter finds it", async () => {
    const waiting = await aPackage("standard");
    const placed = await aPackage("standard");
    await onRound("collection", placed, await aDriver("Ada"), "assigned");
    await pool.query(
      `INSERT INTO public.assignment_exclusion (kind, shop_fulfillment_id, driver_id, reason) VALUES ('collection', $1, NULL, 'not_on_duty')`,
      [waiting.sfId],
    );

    const pkg = (await getOrder(waiting.orderId))!.packages[0]!;
    expect(pkg.collect).toMatchObject({ assignmentId: null, unassignedReason: "No driver is on duty", movable: true });

    const filtered = (await listOrders(req({ view: "driver" }))).items.map((i) => i.id);
    expect(filtered).toEqual([waiting.orderId]);
  });

  it("a same-day package at the hub with nobody to deliver it needs a driver", async () => {
    const p = await aPackage("same_day", "collected");
    const ada = await aDriver("Ada");
    const c = await onRound("collection", p, ada, "picked_up", "done");
    await pool.query(`INSERT INTO public.hub_checkin (round_id, driver_id, packages_expected, packages_arrived) VALUES ($1, $2, 1, 1)`, [c.roundId, ada]);

    const pkg = (await getOrder(p.orderId))!.packages[0]!;
    expect(pkg.collect).toMatchObject({ movable: false, driver: { name: "Ada" } });
    expect(pkg.deliver).toMatchObject({ assignmentId: null, unassignedReason: "Waiting for auto-assign (every 5 minutes)" });
    expect((await listOrders(req({ view: "driver" }))).items.map((i) => i.id)).toEqual([p.orderId]);
  });
  /** "Needs a driver" lists an Effy parcel once its round opens; one waiting for a later day is not listed. */
  it("082 P8 - a later-day window at the hub needs a driver only once its round has opened", async () => {
    const hubbed = async (windowStart: string, windowEnd: string) => {
      const p = await aPackage("standard", "collected");
      const ada = await aDriver(`Ada${Math.random()}`);
      const c = await onRound("collection", p, ada, "picked_up", "done");
      await pool.query(`INSERT INTO public.hub_checkin (round_id, driver_id, packages_expected, packages_arrived) VALUES ($1, $2, 1, 1)`, [c.roundId, ada]);
      const slot = (await pool.query<{ id: string }>(
        `INSERT INTO public.delivery_slot (start_time, end_time, cutoff_time, capacity, updated_by)
         VALUES ('00:00'::time + (floor(random() * 80000) || ' seconds')::interval, '23:59:59', '00:00', 9, 'test') RETURNING id::text AS id`)).rows[0]!.id;
      await pool.query(
        `INSERT INTO public.order_package_delivery (order_id, shop_id, method, slot_id, window_start, window_end)
         SELECT sf.order_id, sf.shop_id, 'standard', $2, $3::timestamptz, $4::timestamptz FROM public.shop_fulfillment sf WHERE sf.id = $1
         ON CONFLICT (order_id, shop_id) DO UPDATE SET method = 'standard', slot_id = EXCLUDED.slot_id, window_start = EXCLUDED.window_start, window_end = EXCLUDED.window_end`,
        [p.sfId, slot, windowStart, windowEnd],
      );
      return p;
    };
    const iso = (ms: number) => new Date(Date.now() + ms).toISOString();
    const HOUR = 3600_000;
    // Its window started ten minutes ago: the round is open and nobody has it.
    const due = await hubbed(iso(-HOUR / 6), iso(2 * HOUR));
    // Its window is two days off: it is waiting at the hub for its day.
    const waiting = await hubbed(iso(48 * HOUR), iso(50 * HOUR));

    expect((await getOrder(due.orderId))!.packages[0]!.deliver).toMatchObject({ assignmentId: null, movable: true });
    expect((await getOrder(waiting.orderId))!.packages[0]!.deliver).toBeNull();
    const listed = (await listOrders(req({ view: "driver" }))).items.map((i) => i.id);
    expect(listed).toContain(due.orderId);
    expect(listed).not.toContain(waiting.orderId);
  });
});

