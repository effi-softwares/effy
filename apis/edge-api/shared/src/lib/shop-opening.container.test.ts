import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { productAvailableSql } from "./availability";
import { readOpening, replaceOpening, ShopOpeningError } from "./shop-opening";
import { migrationSql } from "../testing";
import { OPERATING_TZ } from "./operating-time";

/** Pilot fix 29: a shop that is not selling sells nothing - against the real schema. */
const d = process.env.CONTAINER_TESTS === "1" ? describe : describe.skip;
let container: StartedPostgreSqlContainer;
let pool: Pool;
let shop: string;
let product: string;

async function onSale(): Promise<boolean> {
  return (await pool.query<{ ok: boolean }>(`SELECT ${productAvailableSql("p")} AS ok FROM public.product p WHERE p.id = $1`, [product])).rows[0]!.ok;
}
const today = async () => (await pool.query<{ d: string }>(`SELECT (now() AT TIME ZONE '${OPERATING_TZ}')::date::text AS d`)).rows[0]!.d;
const tomorrow = async () => (await pool.query<{ d: string }>(`SELECT ((now() AT TIME ZONE '${OPERATING_TZ}')::date + 1)::text AS d`)).rows[0]!.d;
const save = (body: unknown, kind: "shop" | "effy" = "shop") => replaceOpening(pool, shop, body, { kind, sub: `${kind}-sub` });

async function refusal(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "none";
  } catch (e) {
    if (e instanceof ShopOpeningError) return e.code;
    throw e;
  }
}

d("pilot fix 29 - shop pause and closed days", () => {
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:16-alpine").start();
    pool = new Pool({ connectionString: container.getConnectionUri() });
    await pool.query(migrationSql());
    shop = (await pool.query<{ id: string }>(`INSERT INTO public.shop (code, name, latitude, longitude) VALUES ('OPN', 'Open Shop', -37.8136, 144.9631) RETURNING id`)).rows[0]!.id;
    const cat = (await pool.query<{ id: string }>(`INSERT INTO public.category (key, name) VALUES ('opn', 'Opn') RETURNING id`)).rows[0]!.id;
    product = (await pool.query<{ id: string }>(
      `WITH p AS (INSERT INTO public.product (shop_id, primary_category_id, storage, gst_status, age_restricted, name, short_description, created_by, status, approved_at)
                  VALUES ($1, $2, 'ambient', 'gst_free', false, 'Bread', 'x', 't', 'active', now()) RETURNING *),
            v AS (INSERT INTO public.product_variant (product_id, shop_id, shop_price_amount, price_amount, stock_tracked) SELECT p.id, p.shop_id, 4, 5, false FROM p RETURNING id)
       SELECT id FROM p`, [shop, cat])).rows[0]!.id;
  }, 300_000);

  afterAll(async () => {
    await pool?.end();
    await container?.stop();
  });

  beforeEach(async () => {
    await pool.query(`UPDATE public.shop SET status = 'active', paused_at = NULL, paused_until = NULL, paused_by = NULL, pause_note = NULL WHERE id = $1`, [shop]);
    await pool.query(`DELETE FROM public.shop_closed_day`);
  });

  it("an open shop sells; a paused one does not, until it unpauses", async () => {
    expect(await onSale()).toBe(true);
    const paused = await save({ pause: { until: null, note: "Fridge broke" }, closedDays: [] });
    expect(paused).toMatchObject({ sellingNow: false, pause: { by: "shop", until: null, note: "Fridge broke" } });
    expect(await onSale()).toBe(false);
    await save({ pause: null, closedDays: [] });
    expect(await onSale()).toBe(true);
  });

  it("a pause that has ended is over by itself", async () => {
    await pool.query(`UPDATE public.shop SET paused_at = now() - interval '2 hours', paused_until = now() - interval '1 hour', paused_by = 'shop' WHERE id = $1`, [shop]);
    expect(await onSale()).toBe(true);
    expect((await readOpening(pool, shop)).pause).toBeNull();
  });

  it("closed today on Effy's clock sells nothing; closed tomorrow still sells today", async () => {
    await save({ pause: null, closedDays: [{ day: await tomorrow(), note: "Public holiday" }] });
    expect(await onSale()).toBe(true);
    await save({ pause: null, closedDays: [{ day: await today(), note: null }, { day: await tomorrow(), note: "Public holiday" }] });
    expect(await onSale()).toBe(false);
    expect((await readOpening(pool, shop)).closedDays.map((x) => x.day)).toEqual([await today(), await tomorrow()]);
  });

  it("a suspended shop sells nothing (it did, before this)", async () => {
    await pool.query(`UPDATE public.shop SET status = 'suspended' WHERE id = $1`, [shop]);
    expect(await onSale()).toBe(false);
  });

  it("the shop cannot lift what Effy set; Effy can lift anything", async () => {
    await save({ pause: { until: null, note: "Hygiene check" }, closedDays: [{ day: await tomorrow(), note: null }] }, "effy");
    expect(await refusal(save({ pause: null, closedDays: [{ day: await tomorrow(), note: null }] }))).toBe("set_by_effy");
    await save({ pause: null, closedDays: [] }, "effy");
    expect(await onSale()).toBe(true);
  });

  it("refuses a day that has passed and a pause that ends in the past", async () => {
    expect(await refusal(save({ pause: null, closedDays: [{ day: "2020-01-01", note: null }] }))).toBe("validation_failed");
    expect(await refusal(save({ pause: { until: "2020-01-01T00:00:00Z", note: null }, closedDays: [] }))).toBe("validation_failed");
  });
});
