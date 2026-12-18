import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** Where a package is, read from its own stored state (134), against the real schema. */

const holder = vi.hoisted(() => ({ pool: null as Pool | null }));

vi.mock("@effy/edge-shared", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  query: (text: string, params?: unknown[]) => holder.pool!.query(text, params as never[]),
  withTransaction: async (fn: (c: unknown) => unknown) => fn(holder.pool),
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

describe.skipIf(!RUN)("134 - package status on the order reads (real migrations)", () => {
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
    const shop = await one<{ id: string }>(`INSERT INTO public.shop (code, name, latitude, longitude) VALUES ($1, 'Shop', -37.8136, 144.9631) RETURNING id`, [`S${seq}`]);
    const sf = await one<{ id: string }>(
      `INSERT INTO public.shop_fulfillment (order_id, shop_id, item_count, subtotal_amount, status, courier_sent_at)
       VALUES ($1, $2, 1, 10, $3, CASE WHEN $3 = 'sent_by_courier' THEN now() END) RETURNING id`,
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

  it("each stored state reads as its one word, on the order and in the list", async () => {
    const cases: Array<[string, string, string | null]> = [
      ["pending", "preparing", null],
      ["received", "preparing", null],
      ["picking", "preparing", null],
      ["ready_for_pickup", "ready", null],
      ["returned", "ready", "Back from a failed delivery"],
      ["with_driver", "with_driver", null],
      ["delivered", "delivered", null],
      ["returning", "returning", "Coming back to the warehouse"],
      ["could_not_deliver", "could_not_deliver", null],
      ["sent_by_courier", "sent_by_courier", null],
    ];
    for (const [stored, status, detail] of cases) {
      const p = await aPackage(stored);
      expect(await statusOf(p.orderId), stored).toMatchObject({ status, detail });
      const { items } = await listOrders(req({}));
      expect(items.find((i) => i.id === p.orderId)!.statusView!.status, stored).toBe(status);
    }
  });

  it("a package the warehouse could not supply is Cancelled, saying so", async () => {
    const p = await aPackage("pending");
    await pool.query(
      `UPDATE public.shop_fulfillment SET status = 'cant_supply', cant_supply_reason = 'supplier_out' WHERE id = $1`,
      [p.sfId],
    );
    expect(await statusOf(p.orderId)).toMatchObject({ status: "cancelled", detail: "Couldn't supply" });
    // 134: the order says why, once, naming the warehouse.
    const o = (await getOrder(p.orderId))!;
    expect(o.cancelCause).toBe("cant_supply");
    expect(o.cantSupplyWarehouse).toEqual(expect.any(String));
  });

  it("an order nobody cancelled has no cancel cause", async () => {
    const p = await aPackage("picking");
    const o = (await getOrder(p.orderId))!;
    expect(o.cancelCause).toBeNull();
    expect(o.cantSupplyWarehouse).toBeNull();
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
    const p = await aPackage("delivered");
    await pool.query(`INSERT INTO public.package_arrival (shop_fulfillment_id, source, recorded_by_sub) VALUES ($1, 'staff_recorded', 'staff')`, [p.sfId]);
    expect((await getOrder(p.orderId))!.packages[0]!.arrival!.proof).toBeUndefined();
  });
});
