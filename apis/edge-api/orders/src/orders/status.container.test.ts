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
                               public.hub_checkin, public.round_package,
                               public.round_stop, public.driver_round, public.dispatch_wave,
                               public.shop_fulfillment, public."order", public.customer,
                               public.driver, public.shop CASCADE`);
  });

  /** A paid order with one package from one shop, in `status`. */
  async function aPackage(status = "ready_for_pickup") {
    seq += 1;
    const cust = await one<{ id: string }>(
      `INSERT INTO public.customer (cognito_sub, email) VALUES ($1, $2) RETURNING id`,
      [`c-${seq}`, `c${seq}@example.com`],
    );
    const order = await one<{ id: string }>(
      `INSERT INTO public."order" (customer_id, order_number, status, item_subtotal_amount, delivery_fee_amount,
                                   grand_total_amount, delivery_address, placed_at, delivery_type, delivery_date, delivery_choice)
       VALUES ($1, $2, 'paid', 10, 0, 10, '{"city":"Richmond","postalCode":"3121"}'::jsonb, now(), 'effy', current_date + 1, 'next') RETURNING id`,
      [cust.id, `EFY-ST${seq}`],
    );
    const shop = await one<{ id: string }>(`INSERT INTO public.shop (code, name) VALUES ($1, 'Shop') RETURNING id`, [`S${seq}`]);
    const sf = await one<{ id: string }>(
      `INSERT INTO public.shop_fulfillment (order_id, shop_id, item_count, subtotal_amount, status)
       VALUES ($1, $2, 1, 10, $3) RETURNING id`,
      [order.id, shop.id, status],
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
  it("S2 - a package just collected is With driver, naming them", async () => {
    const p = await aPackage("collected");
    await onRound("collection", p, await aDriver("Ada"), "picked_up", "done");

    expect(await statusOf(p.orderId)).toEqual({ status: "with_driver", word: "With driver", detail: null, driverName: "Ada" });
    const { items } = await listOrders(req({}));
    expect(items.find((i) => i.id === p.orderId)!.statusView!.status).toBe("with_driver");
  });

  it("checked in at the hub → At hub", async () => {
    const p = await aPackage("collected");
    const ada = await aDriver("Ada");
    const { roundId } = await onRound("collection", p, ada, "picked_up", "done");
    await pool.query(`INSERT INTO public.hub_checkin (round_id, driver_id, packages_expected, packages_arrived) VALUES ($1, $2, 1, 1)`, [roundId, ada]);

    expect((await statusOf(p.orderId)).status).toBe("at_hub");
  });

  it("S4 - on a round → At hub; drop started → Out for delivery; proof → Delivered", async () => {
    const p = await aPackage("collected");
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
    const p = await aPackage("collected");
    const ben = await aDriver("Ben");
    const d = await onRound("delivery", p, ben, "assigned", "skipped");
    await pool.query(
      `INSERT INTO public.delivery_attempt_failure (stop_id, reason, driver_id, failed_at, change_id)
       VALUES ($1, 'nobody_home', $2, now(), gen_random_uuid())`,
      [d.stopId, ben],
    );
    expect(await statusOf(p.orderId)).toMatchObject({ status: "problem", detail: "Delivery attempt failed — nobody home" });
  });

  it("pilot fix 23 - a delivered package shows the driver's proof: how, who, when and a signed picture", async () => {
    const p = await aPackage("delivered");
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
    const p = await aPackage("collected");
    await pool.query(`INSERT INTO public.package_arrival (shop_fulfillment_id, source, recorded_by_sub) VALUES ($1, 'staff_recorded', 'staff')`, [p.sfId]);
    expect((await getOrder(p.orderId))!.packages[0]!.arrival!.proof).toBeUndefined();
  });

;

  it("not collected at the shop → Problem, not Ready", async () => {
    const p = await aPackage("ready_for_pickup");
    await onRound("collection", p, await aDriver("Ada"), "not_available", "done");
    expect(await statusOf(p.orderId)).toMatchObject({ status: "problem", detail: "Not collected at the shop" });
  });

  it("ready with nobody yet → Ready", async () => {
    const p = await aPackage();
    expect((await statusOf(p.orderId)).status).toBe("ready");
  });

});

