import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { addDays, melbourneDate } from "@effy/shared-types";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { migrationSql } from "../testing/migrations";
import { coverageForPostcode } from "./coverage";
import { loadDayInputs, loadDaySettings, lockDeliveryDay, nextDeliveryDay } from "./days";
import { effyFee, feeLines } from "./engine";
import { effyValues, loadActivePlan, loadPlan, NoActivePlanError } from "./plan";
import { quote } from "./quote";

/** The delivery reads against the real schema: plans, coverage, the quote, and the day's settings, closures and load. */
const RUN = process.env.CONTAINER_TESTS === "1";
const d = RUN ? describe : describe.skip;

const PLAN = "00000000-0000-0000-0000-0000000000d1";
const COURIER = "00000000-0000-0000-0000-0000000000c1";

let container: StartedPostgreSqlContainer;
let pool: Pool;
let shopA: string;
let shopB: string;
let customer: string;

/** An order on a day, as checkout would write it. */
async function order(day: string, over: { status?: string; type?: "effy" | "courier"; review?: boolean; customerId?: string } = {}): Promise<string> {
  const type = over.type ?? "effy";
  return (
    await pool.query<{ id: string }>(
      `INSERT INTO public."order" (customer_id, order_number, status, item_subtotal_amount, grand_total_amount, delivery_address,
                                   delivery_type, delivery_date, delivery_choice, courier_estimate, review)
       VALUES ($1, 'EFY-' || substr(md5(random()::text), 1, 6), $2, 10, 10, '{}', $3,
               CASE WHEN $3 = 'effy' THEN $4::date END, CASE WHEN $3 = 'effy' THEN 'next' END,
               CASE WHEN $3 = 'courier' THEN 'usually 3-5 business days' END, CASE WHEN $5 THEN 'order' END)
       RETURNING id::text AS id`,
      [over.customerId ?? customer, over.status ?? "paid", type, day, over.review === true],
    )
  ).rows[0]!.id;
}

d("133 - delivery reads against the real schema", () => {
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:16-alpine").start();
    pool = new Pool({ connectionString: container.getConnectionUri(), max: 12 });
    await pool.query(migrationSql());
    await pool.query(`DELETE FROM public.delivery_fee_plan`);

    [shopA, shopB] = (
      await pool.query<{ id: string }>(`INSERT INTO public.shop (code, name, latitude, longitude) VALUES ('DLVA', 'Delivery A', -37.8136, 144.9631), ('DLVB', 'Delivery B', -37.8136, 144.9631) RETURNING id::text AS id`)
    ).rows.map((r) => r.id) as [string, string];
    customer = (await pool.query<{ id: string }>(`INSERT INTO public.customer (cognito_sub, email) VALUES ('reads', 'reads@example.test') RETURNING id::text AS id`)).rows[0]!.id;

    await pool.query(`
      INSERT INTO public.delivery_zone_postcode (postcode, distance_km, distance_source, added_by) VALUES ('3121', 3.40, 'manual', 'test');
      INSERT INTO public.delivery_fee_plan (id, name, kind, is_active, base_amount, rounding_step, floor_amount, cap_amount, created_by)
        VALUES ('${PLAN}', 'Test plan', 'effy', true, 1.00, 0.50, 4.00, 40.00, 'test');
      INSERT INTO public.delivery_distance_band (plan_id, upper_km, add_amount) VALUES ('${PLAN}', 10, 5.00), ('${PLAN}', NULL, 11.00);
      INSERT INTO public.delivery_weight_band (plan_id, upper_grams, add_amount) VALUES ('${PLAN}', 2000, 0.00), ('${PLAN}', 5000, 2.00), ('${PLAN}', 10000, 5.50);
      INSERT INTO public.locality (name, state, postcode) VALUES ('RICHMOND', 'VIC', '3121'), ('HOBART', 'TAS', '7000') ON CONFLICT DO NOTHING;
      INSERT INTO public.delivery_settings (id, pricing_latitude, pricing_longitude, updated_by) VALUES (1, -37.81, 144.96, 'test') ON CONFLICT (id) DO NOTHING;
      UPDATE public.delivery_settings SET cutoff_time = '23:59', closed_weekdays = '{}', daily_order_limit = 3, days_ahead = 5,
             courier_offered = true, courier_estimate = 'usually 3-5 business days' WHERE id = 1;
    `);
  }, 180_000);

  afterAll(async () => {
    await pool?.end();
    await container?.stop();
  });

  it("loads the active plan into integer cents, bands in order, the open-ended band last", async () => {
    const plan = await loadActivePlan(pool);
    expect(plan).toMatchObject({ kind: "effy", name: "Test plan", isActive: true, baseCents: 100, maxParcelGrams: 0 });
    expect(plan).not.toHaveProperty("todayPremiumCents");
    expect([plan.stepCents, plan.floorCents, plan.capCents]).toEqual([50, 400, 4000]);
    expect(plan.distanceBands).toEqual([{ upperKm: 10, addCents: 500 }, { upperKm: null, addCents: 1100 }]);
    expect(plan.weightBands.map((b) => b.upperGrams)).toEqual([2000, 5000, 10000]);
    // Unset rules arrive as "not set", never zero.
    expect(plan.freeOverCents).toBeNull();
    expect(plan.smallOrderUnderCents).toBeNull();
  });

  it("loads a plan by id, and null for one that does not exist", async () => {
    expect((await loadPlan(pool, PLAN))?.id).toBe(PLAN);
    expect(await loadPlan(pool, "00000000-0000-0000-0000-000000000000")).toBeNull();
  });

  it("there is no courier plan until someone makes one; a courier plan carries its heaviest parcel", async () => {
    await expect(loadActivePlan(pool, "courier")).rejects.toBeInstanceOf(NoActivePlanError);
    await pool.query(`
      INSERT INTO public.delivery_fee_plan (id, name, kind, is_active, base_amount, rounding_step, floor_amount, cap_amount, max_parcel_grams, created_by)
        VALUES ('${COURIER}', 'Courier', 'courier', true, 11.50, 0.50, 11.50, 150.00, 22000, 'test');
      INSERT INTO public.delivery_weight_band (plan_id, upper_grams, add_amount) VALUES ('${COURIER}', 5000, 0.00), ('${COURIER}', 22000, 4.00);`);
    expect(await loadActivePlan(pool, "courier")).toMatchObject({ kind: "courier", baseCents: 1150, maxParcelGrams: 22000 });
  });

  it("a courier plan whose heaviest band stops short of its heaviest parcel is a blocking gap", async () => {
    const gaps = async (id: string) => (await pool.query<{ code: string; blocking: boolean }>(`SELECT code, blocking FROM public.delivery_plan_gaps($1)`, [id])).rows;
    expect(await gaps(COURIER)).toEqual([]);
    await pool.query(`UPDATE public.delivery_fee_plan SET max_parcel_grams = 30000 WHERE id = $1`, [COURIER]);
    expect(await gaps(COURIER)).toContainEqual({ code: "courier_top_band_below_parcel", blocking: true });
    await pool.query(`UPDATE public.delivery_fee_plan SET max_parcel_grams = 22000 WHERE id = $1`, [COURIER]);
  });

  it("coverage: on the list Effy, else a courier when one can be sold, else none", async () => {
    expect(await coverageForPostcode(pool, "3121")).toMatchObject({ kind: "effy", reason: "listed", distanceKm: 3.4 });
    expect(await coverageForPostcode(pool, "7000")).toMatchObject({ kind: "courier", reason: "courier_offered" });
    expect((await coverageForPostcode(pool, "3999")).kind).toBe("none");
  });

  it("the day settings come back as numbers", async () => {
    expect(await loadDaySettings(pool)).toEqual({ cutoffHour: 23, cutoffMinute: 59, dailyOrderLimit: 3, daysAhead: 5, closedWeekdays: new Set() });
  });

  it("the quote: Effy's next day, the choosable days and ONE fee for a basket of two warehouses", async () => {
    const res = await quote(pool, null, "3121", [{ shopId: shopA, grams: 1500 }, { shopId: shopB, grams: 1500 }], new Date(), 5000);
    if (!res.serviced || res.coverage !== "effy") throw new Error("expected Effy");
    const today = melbourneDate(new Date());
    expect(res.nextDay === today || res.nextDay === addDays(today, 1)).toBe(true);
    expect(res.choosableDays[0]).toBe(res.nextDay);
    expect(res.choosableDays.at(-1)).toBe(addDays(today, 5));
    // 1.00 + 5.00 + 2.00 (3 kg) = 8.00
    expect(res.fee.totalCents).toBe(800);
    expect(res.shopIds.sort()).toEqual([shopA, shopB].sort());
  });

  it("the quote: a courier fee per warehouse parcel, the estimate as set", async () => {
    const res = await quote(pool, null, "7000", [{ shopId: shopA, grams: 1500 }, { shopId: shopB, grams: 6000 }], new Date(), 5000);
    if (!res.serviced || res.coverage !== "courier") throw new Error("expected courier");
    expect(res.estimate).toBe("usually 3-5 business days");
    expect(res.fee.totalCents).toBe(1150 + 1550);
    expect(res.fee.lines).toEqual([{ kind: "courier", cents: 2700 }]);
  });

  it("the day load counts Effy orders paid or being paid, never courier, failed or review ones", async () => {
    const day = addDays(melbourneDate(new Date()), 10);
    await order(day);
    await order(day, { status: "pending_payment" });
    await order(day, { status: "failed" });
    await order(day, { type: "courier" });
    await order(day, { review: true });
    expect((await loadDayInputs(pool, [shopA], new Date())).load.get(day)).toBe(2);
    // A customer's own unpaid order does not count against their own quote.
    expect((await loadDayInputs(pool, [shopA], new Date(), { excludeCustomerId: customer })).load.get(day)).toBe(1);
  });

  it("closed dates, a warehouse's closed day and its pause reach the day rule", async () => {
    const next = nextDeliveryDay(new Date(), await loadDayInputs(pool, [shopA], new Date()))!;
    await pool.query(`INSERT INTO public.delivery_closed_date (day, created_by) VALUES ($1::date, 'test')`, [next]);
    expect(nextDeliveryDay(new Date(), await loadDayInputs(pool, [shopA], new Date()))).toBe(addDays(next, 1));
    await pool.query(`INSERT INTO public.shop_closed_day (shop_id, day, created_by, created_by_kind) VALUES ($1, $2::date, 'test', 'effy')`, [shopB, addDays(next, 1)]);
    // Only a basket with that warehouse's products skips its closed day.
    expect(nextDeliveryDay(new Date(), await loadDayInputs(pool, [shopA], new Date()))).toBe(addDays(next, 1));
    expect(nextDeliveryDay(new Date(), await loadDayInputs(pool, [shopA, shopB], new Date()))).toBe(addDays(next, 2));
    await pool.query(`UPDATE public.shop SET paused_at = now(), paused_until = NULL WHERE id = $1`, [shopB]);
    expect(nextDeliveryDay(new Date(), await loadDayInputs(pool, [shopB], new Date()))).toBeNull();
    await pool.query(`UPDATE public.shop SET paused_at = NULL WHERE id = $1`, [shopB]);
    await pool.query(`DELETE FROM public.delivery_closed_date; DELETE FROM public.shop_closed_day;`);
  });

  it("lockDeliveryDay serialises a day: the second transaction waits, then counts the first's order", async () => {
    const day = addDays(melbourneDate(new Date()), 20);
    const a = await pool.connect();
    const b = await pool.connect();
    try {
      await a.query("BEGIN");
      expect(await lockDeliveryDay(a, day, null)).toBe(0);
      await a.query(`INSERT INTO public."order" (customer_id, order_number, status, item_subtotal_amount, grand_total_amount, delivery_address, delivery_type, delivery_date, delivery_choice)
                     VALUES ($1, 'EFY-LOCK1', 'pending_payment', 10, 10, '{}', 'effy', $2::date, 'chosen')`, [customer, day]);
      await b.query("BEGIN");
      let bCount: number | null = null;
      const waiting = lockDeliveryDay(b, day, null).then((n) => { bCount = n; });
      await new Promise((r) => setTimeout(r, 150));
      expect(bCount).toBeNull(); // still waiting on a's lock
      await a.query("COMMIT");
      await waiting;
      expect(bCount).toBe(1);
      await b.query("ROLLBACK");
      // Another day never waits.
      await b.query("BEGIN");
      await a.query("BEGIN");
      await lockDeliveryDay(a, day, null);
      expect(await lockDeliveryDay(b, addDays(day, 1), null)).toBe(0);
      await a.query("ROLLBACK");
      await b.query("ROLLBACK");
    } finally {
      a.release();
      b.release();
    }
  });

  it("T075 - the fee grid: 250 baskets through the real quote equal the engine, to the cent, lines summing to the total", async () => {
    await pool.query(`UPDATE public.delivery_fee_plan SET free_over_amount = 80.00, small_order_under_amount = 20.00, small_order_fee_amount = 3.00 WHERE id = '${PLAN}'`);
    const kms = [0.5, 4.99, 9.99, 10, 10.01, 12.5, 25, 40, 75, 140];
    const postcodes = kms.map((_, i) => String(3800 + i));
    for (const [i, pc] of postcodes.entries()) {
      await pool.query(`INSERT INTO public.locality (name, state, postcode) VALUES ($1, 'VIC', $2) ON CONFLICT DO NOTHING`, [`GRID ${i}`, pc]);
      await pool.query(`INSERT INTO public.delivery_zone_postcode (postcode, distance_km, distance_source, added_by) VALUES ($1, $2, 'manual', 'test')
                        ON CONFLICT (postcode) DO UPDATE SET distance_km = EXCLUDED.distance_km`, [pc, kms[i]]);
    }
    try {
      const plan = effyValues(await loadActivePlan(pool));
      let n = 0;
      for (const [i, pc] of postcodes.entries())
        for (const grams of [1, 2000, 2001, 9999, 40000])
          for (const basket of [500, 1999, 2000, 7999, 8000]) {
            const res = await quote(pool, null, pc, [{ shopId: shopA, grams }], new Date(), basket);
            if (!res.serviced || res.coverage !== "effy") throw new Error(`${pc} not Effy`);
            const want = effyFee({ km: kms[i]!, grams, basketCents: basket, plan });
            expect(res.fee.totalCents, `${kms[i]} km ${grams} g ${basket}c`).toBe(want.totalCents);
            expect(res.fee.lines).toEqual(feeLines(want));
            expect(res.fee.lines.reduce((t, l) => t + l.cents, 0)).toBe(res.fee.totalCents);
            n += 1;
          }
      expect(n).toBe(250);
    } finally {
      await pool.query(`UPDATE public.delivery_fee_plan SET free_over_amount = NULL, small_order_under_amount = NULL, small_order_fee_amount = NULL WHERE id = '${PLAN}'`);
      await pool.query(`DELETE FROM public.delivery_zone_postcode WHERE postcode = ANY($1::text[])`, [postcodes]);
    }
  }, 120_000);

  it("no active plan fails loud - never free delivery", async () => {
    await pool.query(`UPDATE public.delivery_fee_plan SET is_active = false WHERE kind = 'effy'`);
    await expect(loadActivePlan(pool)).rejects.toBeInstanceOf(NoActivePlanError);
    await expect(quote(pool, null, "3121", [{ shopId: shopA, grams: 1500 }], new Date(), 5000)).rejects.toBeInstanceOf(NoActivePlanError);
    await pool.query(`UPDATE public.delivery_fee_plan SET is_active = true WHERE id = '${PLAN}'`);
  });
});
