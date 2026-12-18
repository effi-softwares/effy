import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const holder = vi.hoisted(() => ({ pool: null as Pool | null, failNext: null as RegExp | null }));

vi.mock("@effy/edge-shared", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("@effy/edge-shared");
  return {
    ...actual,
    presignRead: async (key: string) => `signed:${key}`,
    query: (text: string, params?: unknown[]) => holder.pool!.query(text, params as never[]),
    pooled: { query: (text: string, params?: unknown[]) => holder.pool!.query(text, params as never[]) },
    withTransaction: async (fn: (c: unknown) => unknown) => {
      const client = await holder.pool!.connect();
      // A client whose query can be made to fail on a chosen statement, to kill a decision midway.
      const proxied = {
        query: (text: string, params?: unknown[]) => {
          if (holder.failNext && holder.failNext.test(text)) {
            holder.failNext = null;
            return Promise.reject(new Error("injected failure"));
          }
          return client.query(text, params as never[]);
        },
      };
      try {
        await client.query("BEGIN");
        const out = await fn(proxied);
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

import { ReviewError } from "./errors";
import { approve, item, marginNotSet, oldestWaitingHours, queue as queueReq, queueViewCounts, sendBack, setMargin } from "./service";
import { parseListQuery } from "@effy/edge-shared";
import { MARGIN_NOT_SET_SPEC, REVIEW_QUEUE_SPEC } from "./list";

/** The queue as its route parses it (103). */
const queue = (qs: Record<string, string>) => queueReq(parseListQuery(qs, REVIEW_QUEUE_SPEC));

const RUN = process.env.CONTAINER_TESTS === "1";
const d = RUN ? describe : describe.skip;

const ADMIN = "staff-sub-admin";

let container: StartedPostgreSqlContainer;
let pool: Pool;
let shopId: string;
/** The seeded Scent attribute (optional on Household leaves) and two of its values. */
let scentId: string;
let lavender: string;
let lemon: string;

const kindOf = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
    return "no-throw";
  } catch (e) {
    return e instanceof ReviewError ? e.kind : `other:${(e as Error).message}`;
  }
};

async function makeShop(code: string, staff = 2): Promise<string> {
  const id = (await pool.query<{ id: string }>(
    `INSERT INTO public.shop (code, name, latitude, longitude) VALUES ($1, $1 || ' shop', -37.8136, 144.9631) RETURNING id`, [code],
  )).rows[0]!.id;
  for (let i = 0; i < staff; i += 1) {
    await pool.query(
      `INSERT INTO public.shop_staff (cognito_sub, email, name, status, shop_id)
       VALUES ($1, $1 || '@effyshopping.com', 'Op', 'active', $2)`,
      [`${code}-staff-${i}`, id],
    );
  }
  // …and one disabled operator, who must never be notified.
  await pool.query(
    `INSERT INTO public.shop_staff (cognito_sub, email, name, status, shop_id)
     VALUES ($1, $1 || '@effyshopping.com', 'Gone', 'disabled', $2)`,
    [`${code}-staff-disabled`, id],
  );
  return id;
}

interface Opts {
  name?: string;
  price?: string;
  was?: string | null;
  approved?: boolean;
  inReview?: boolean;
  shop?: string;
  submittedAgo?: string;
}

async function makeProduct(o: Opts = {}): Promise<string> {
  const approved = o.approved ?? false;
  const inReview = o.inReview ?? !approved;
  const id = (await pool.query<{ id: string }>(
    `WITH p AS (INSERT INTO public.product (shop_id, primary_category_id, storage, gst_status, age_restricted, name, short_description, created_by, status, approved_at, review_state, submitted_at) VALUES ($1, (SELECT id FROM public.category WHERE key = 'laundry-liquid'), 'ambient', 'taxable', false, $2, 'A thing', 'seed', $5, $6, $7, CASE WHEN $7 = 'in_review' THEN now() - $8::interval ELSE NULL END) RETURNING *),
     pv AS (INSERT INTO public.product_variant (product_id, shop_id, weight_is_assumed, shop_price_amount, price_amount, compare_at_amount, shop_compare_at_amount) SELECT p.id, p.shop_id, false, COALESCE($3::numeric, $3::numeric)::numeric, ($3::numeric)::numeric, $4::numeric, $4::numeric FROM p RETURNING id)
SELECT id FROM p`,
    [
      o.shop ?? shopId, o.name ?? "Sourdough", o.price ?? "10.00", o.was ?? null,
      approved ? "active" : "draft", approved ? new Date() : null,
      !approved && inReview ? "in_review" : "none", o.submittedAgo ?? "0 seconds",
    ],
  )).rows[0]!.id;
  await pool.query(
    `INSERT INTO public.product_media (product_id, storage_key, is_primary, display_order)
     VALUES ($1, 'live/one.jpg', true, 0), ($1, 'live/two.jpg', false, 1)`, [id],
  );
  return id;
}

async function proposeChange(productId: string, proposed: Record<string, unknown>, media?: string[]): Promise<void> {
  const changeId = (await pool.query<{ id: string }>(
    `INSERT INTO public.product_change (product_id, shop_id, proposed, media_changed)
     SELECT id, shop_id, $2::jsonb, $3 FROM public.product WHERE id = $1 RETURNING id`,
    [productId, JSON.stringify(proposed), media !== undefined],
  )).rows[0]!.id;
  for (const [i, key] of (media ?? []).entries()) {
    await pool.query(
      `INSERT INTO public.product_change_media (change_id, storage_key, is_primary, display_order)
       VALUES ($1, $2, $3, $4)`, [changeId, key, i === 0, i],
    );
  }
}

async function live(id: string) {
  const p = (await pool.query(
    `SELECT p.name, p.brand, p.status, v.price_amount::text, v.compare_at_amount::text, v.shop_price_amount::text,
            v.shop_compare_at_amount::text, p.margin_kind, p.margin_value::text, p.approved_at IS NOT NULL AS approved,
            p.review_state, p.review_reason
       FROM public.product p
       JOIN LATERAL (SELECT * FROM public.product_variant WHERE product_id = p.id ORDER BY position LIMIT 1) v ON true
      WHERE p.id = $1`, [id],
  )).rows[0];
  const media = (await pool.query(
    `SELECT storage_key, is_primary FROM public.product_media WHERE product_id = $1 ORDER BY display_order, storage_key`, [id],
  )).rows;
  const attrs = (await pool.query(
    `SELECT allowed_value_ids::text[] AS allowed_value_ids FROM public.product_attribute_value WHERE product_id = $1`, [id],
  )).rows;
  return { p, media, attrs };
}

/** The product's one live variant at a new shop price. */
async function repriced(productId: string, shopPriceAmount: string) {
  const v = (await pool.query<{ id: string }>(`SELECT id FROM public.product_variant WHERE product_id = $1`, [productId])).rows[0]!;
  return {
    options: [],
    variants: [{
      id: v.id, position: 0, optionValueIds: [null, null], sku: null, gtin: null, shopPriceAmount, shopCompareAtAmount: null,
      weightGrams: 500, packQuantity: null, packUnit: null, mediaStorageKey: null,
    }],
  };
}

const variantIdOf = async (productId: string) =>
  (await pool.query<{ id: string }>(`SELECT id FROM public.product_variant WHERE product_id = $1`, [productId])).rows[0]!.id;

const setCustomerPrice = (productId: string, amount: string) =>
  pool.query(`UPDATE public.product_variant SET price_amount = $2 WHERE product_id = $1`, [productId, amount]);

const audits = async (id: string) =>
  (await pool.query(`SELECT actor_sub, action, detail FROM admin.audit_log WHERE target_id = $1 ORDER BY created_at`, [id])).rows;

const notifications = async () =>
  (await pool.query(`SELECT recipient_sub, type, payload FROM (SELECT n.recipient_sub, n.audience, n.type, n.dedupe_key, n.created_at, d.channel, d.recipient_email, d.status, jsonb_strip_nulls(jsonb_build_object('entityId', n.entity_id)) AS payload FROM public.notification n JOIN public.notification_delivery d ON d.notification_id = n.id) AS notification_request ORDER BY recipient_sub`)).rows;

d("067 — product review against real PostgreSQL", () => {
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:16-alpine").start();
    pool = new Pool({ connectionString: container.getConnectionUri() });
    holder.pool = pool;
    await pool.query(migrationSql());
    scentId = (await pool.query<{ id: string }>(`SELECT id::text FROM public.attribute_definition WHERE key = 'scent'`)).rows[0]!.id;
    const value = async (label: string) => (await pool.query<{ id: string }>(
      `SELECT id::text FROM public.attribute_allowed_value WHERE attribute_definition_id = $1 AND label = $2`, [scentId, label],
    )).rows[0]!.id;
    lavender = await value("Lavender");
    lemon = await value("Lemon");
  }, 300_000);

  afterAll(async () => {
    await pool?.end();
    await container?.stop();
  });

  beforeEach(async () => {
    holder.failNext = null;
    await pool.query("DELETE FROM public.notification");
    await pool.query("DELETE FROM admin.audit_log");
    await pool.query("DELETE FROM public.product_change");
    await pool.query("DELETE FROM public.product_attribute_value");
    await pool.query("DELETE FROM public.product");
    await pool.query("DELETE FROM public.shop_staff");
    await pool.query("DELETE FROM public.shop");
    shopId = await makeShop("SA");
  });

  it("lists new products and pending changes as ONE queue, longest-waiting first", async () => {
    const older = await makeProduct({ name: "Old loaf", submittedAgo: "3 hours" });
    const newer = await makeProduct({ name: "New loaf", submittedAgo: "1 hour" });
    const liveOne = await makeProduct({ name: "Live milk", approved: true });
    await proposeChange(liveOne, { name: "Live oat milk" });
    await pool.query(`UPDATE public.product_change SET submitted_at = now() - interval '2 hours'`);
    await makeProduct({ name: "Unsubmitted draft", inReview: false });

    const out = await queue({});
    expect(out.items.map((i) => [i.productId, i.kind, i.waitingHours])).toEqual([
      [older, "new_product", 3],
      [liveOne, "change", 2],
      [newer, "new_product", 1],
    ]);
    // For a change the reviewer sees the live name — the one they would recognise.
    expect(out.items[1]!.productName).toBe("Live milk");
    expect(out.items[0]!.shopName).toBe("SA shop");
    expect(out).toMatchObject({ total: 3, page: 1 });
    // What each row says about itself: a change names what it proposes; a new product proposes nothing.
    expect(out.items[1]!.changes).toEqual(["Name"]);
    expect(out.items[0]!.changes).toEqual([])
    expect(typeof out.items[0]!.sizeCount).toBe("number");
    expect(out.items[0]!.imageUrl).toBeNull();
  });

  it("filters by shop, by kind and by name", async () => {
    const other = await makeShop("SB");
    const mine = await makeProduct({ name: "Sourdough" });
    const theirs = await makeProduct({ name: "Rye", shop: other });
    const changed = await makeProduct({ name: "Milk", approved: true });
    await proposeChange(changed, { name: "Oat milk" });

    expect((await queue({ shopId: other })).items.map((i) => i.productId)).toEqual([theirs]);
    expect((await queue({ kind: "change" })).items.map((i) => i.productId)).toEqual([changed]);
    expect((await queue({ q: "sour" })).items.map((i) => i.productId)).toEqual([mine]);
  });

  it("pages without repeating or skipping an item, ties included (103)", async () => {
    const ids: string[] = [];
    for (let i = 30; i >= 1; i -= 1) ids.push(await makeProduct({ name: `P${i}`, submittedAgo: `${i} hours` }));
    // Five of them submitted in the same instant: the id breaks the tie at the page edge.
    await pool.query(`UPDATE public.product SET submitted_at = '2026-01-01T00:00:00Z' WHERE name IN ('P1','P2','P3','P4','P5')`);
    const seen: string[] = [];
    for (let page = 1; page <= 2; page += 1) seen.push(...(await queue({ pageSize: "25", page: String(page) })).items.map((i) => i.productId));
    expect(seen).toHaveLength(30);
    expect(new Set(seen)).toEqual(new Set(ids));
  });

  // The back-office rail's count beside "Product review" (redesign): every page, the same filters.
  it("counts the whole filtered queue, not the page — and the cursor does not shrink it", async () => {
    const other = await makeShop("SC");
    for (let i = 3; i >= 1; i -= 1) await makeProduct({ name: `Q${i}`, submittedAgo: `${i} hours` });
    await makeProduct({ name: "Elsewhere", shop: other });
    const changed = await makeProduct({ name: "Milk", approved: true });
    await proposeChange(changed, { name: "Oat milk" });

    const first = await queue({});
    expect(first.total).toBe(5);
    expect((await queueViewCounts(parseListQuery({ kind: "change" }, REVIEW_QUEUE_SPEC)))).toEqual({ all: 5, new_product: 4, change: 1 });
    expect((await queue({ shopId: other })).total).toBe(1);
    expect((await queue({ kind: "change" })).total).toBe(1);
    expect((await queue({ q: "q" })).total).toBe(3);
  });

  it("reports the age of the oldest waiting item, and nothing when the queue is empty", async () => {
    expect(await oldestWaitingHours()).toBeNull();
    await makeProduct({ submittedAgo: "5 hours" });
    await makeProduct({ submittedAgo: "1 hour" });
    expect(await oldestWaitingHours()).toBe(5);
  });

  it("shows a reviewer everything the shop entered, with its images", async () => {
    const id = await makeProduct({ was: "12.00" });
    const out = await item(id);
    expect(out.kind).toBe("new_product");
    expect(out.marginRequired).toBe(true);
    expect(out.changes).toEqual([]);
    expect(out.details.find((r) => r.label === "Name")!.value).toBe("Sourdough");
    expect(out.variants).toEqual([expect.objectContaining({ shopPriceAmount: "10.00", shopCompareAtAmount: "12.00", label: null, change: "unchanged" })]);
    expect(out.images.current.map((i) => i.url)).toEqual(["signed:live/one.jpg", "signed:live/two.jpg"]);
    expect(out.images.proposed).toBeNull();
  });

  it("⚠ refuses to approve a new product without a margin", async () => {
    const id = await makeProduct();
    const { version } = await item(id);
    expect(await kindOf(approve(id, { version }, ADMIN))).toBe("validation");
    expect(await kindOf(approve(id, { version, margin: null }, ADMIN))).toBe("validation");
    expect((await live(id)).p.approved).toBe(false);
    expect(await audits(id)).toEqual([]);
  });

  it("approving puts the product on sale at shop price plus margin, in one step", async () => {
    const id = await makeProduct({ was: "12.00" });
    const { version } = await item(id);
    const out = await approve(id, { version, margin: { kind: "percent", value: "20" } }, ADMIN);

    expect(out.variants).toEqual([expect.objectContaining({ shopPriceAmount: "10.00", customerPriceAmount: "12.00" })]);
    expect((await live(id)).p).toMatchObject({
      status: "active", approved: true, review_state: "none",
      shop_price_amount: "10.00", price_amount: "12.00",
      // The "was" price carries the same margin.
      shop_compare_at_amount: "12.00", compare_at_amount: "14.40",
      margin_kind: "percent", margin_value: "20.0000",
    });
  });

  it("zero is a margin: the product goes on sale at the shop's price", async () => {
    const id = await makeProduct();
    const { version } = await item(id);
    await approve(id, { version, margin: { kind: "amount", value: "0" } }, ADMIN);
    expect((await live(id)).p).toMatchObject({ price_amount: "10.00", margin_kind: "amount", margin_value: "0.0000", status: "active" });
  });

  it("refuses a negative margin and writes nothing", async () => {
    const id = await makeProduct();
    const { version } = await item(id);
    expect(await kindOf(approve(id, { version, margin: { kind: "percent", value: "-5" } }, ADMIN))).toBe("validation");
    expect((await live(id)).p.approved).toBe(false);
  });

  it("⚠ refuses a decision on an item the shop edited after the reviewer opened it", async () => {
    const id = await makeProduct();
    const { version } = await item(id);
    await pool.query(`UPDATE public.product SET name = 'Something else', updated_at = now() WHERE id = $1`, [id]);

    expect(await kindOf(approve(id, { version, margin: { kind: "percent", value: "20" } }, ADMIN))).toBe("conflict");
    expect(await kindOf(sendBack(id, { version, reason: "No" }, ADMIN))).toBe("conflict");
    expect((await live(id)).p).toMatchObject({ approved: false, review_state: "in_review" });
  });

  /** A version that went through a JS Date would never match its own row. */
  it("⚠ accepts the version it handed out, to the microsecond", async () => {
    const id = await makeProduct();
    await pool.query(`UPDATE public.product SET updated_at = '2026-10-04 10:00:00.123456+00' WHERE id = $1`, [id]);
    const { version } = await item(id);
    expect(version).toContain("123456");
    expect(await kindOf(approve(id, { version, margin: { kind: "percent", value: "10" } }, ADMIN))).toBe("no-throw");
  });

  it("the second of two reviewers is told it is already decided", async () => {
    const id = await makeProduct();
    const { version } = await item(id);
    await approve(id, { version, margin: { kind: "percent", value: "20" } }, ADMIN);
    expect(await kindOf(approve(id, { version, margin: { kind: "percent", value: "50" } }, "staff-sub-other"))).toBe("conflict");
    expect((await live(id)).p.price_amount).toBe("12.00");
    expect(await kindOf(item(id))).toBe("not_found");
  });

  it("sending back needs a reason, keeps the product off sale, and shows the shop why", async () => {
    const id = await makeProduct();
    const { version } = await item(id);
    expect(await kindOf(sendBack(id, { version, reason: "   " }, ADMIN))).toBe("validation");
    expect(await kindOf(sendBack(id, { version, reason: "x".repeat(501) }, ADMIN))).toBe("validation");

    await sendBack(id, { version, reason: "The photo is blurry" }, ADMIN);
    expect((await live(id)).p).toMatchObject({
      status: "draft", approved: false, review_state: "sent_back", review_reason: "The photo is blurry",
    });
    expect((await queue({})).items).toEqual([]);
  });

  it("shows ONLY what the shop is changing, before and after", async () => {
    const id = await makeProduct({ approved: true });
    await pool.query(
      `INSERT INTO public.product_attribute_value (product_id, attribute_definition_id, allowed_value_ids) VALUES ($1, $2, ARRAY[$3]::uuid[])`,
      [id, scentId, lavender],
    );
    await proposeChange(
      id,
      { name: "Rye", ...(await repriced(id, "12.50")), details: [{ attributeId: scentId, value: { valueIds: [lemon] } }] },
      ["new/three.jpg", "live/one.jpg"],
    );
    const out = await item(id);

    expect(out.kind).toBe("change");
    expect(out.productName).toBe("Sourdough");
    expect(out.changes).toEqual([
      { field: "name", label: "Name", before: "Sourdough", after: "Rye" },
      { field: `variant:${await variantIdOf(id)}:shopPriceAmount`, label: "The product — Shop price", before: "10.00", after: "12.50" },
      { field: "detail:scent", label: "Scent", before: "Lavender", after: "Lemon" },
    ]);
    expect(out.images.proposed!.map((i) => [i.url, i.isNew, i.isPrimary])).toEqual([
      ["signed:new/three.jpg", true, true],
      ["signed:live/one.jpg", false, false],
    ]);
    expect(out.variants[0]).toMatchObject({ shopPriceAmount: "12.50", change: "changed" });
    expect(out.marginRequired).toBe(true); // the shop price is changing
  });

  it("approving a change applies every proposed value together, images included", async () => {
    const id = await makeProduct({ approved: true });
    await pool.query(`UPDATE public.product SET margin_kind = 'percent', margin_value = 20 WHERE id = $1`, [id]);
    await setCustomerPrice(id, "12.00");
    await proposeChange(
      id,
      { name: "Rye", brand: "Acme", ...(await repriced(id, "20.00")), details: [{ attributeId: scentId, value: { valueIds: [lemon] } }] },
      ["new/three.jpg", "live/one.jpg"],
    );
    const { version } = await item(id);
    await approve(id, { version, margin: { kind: "percent", value: "20" } }, ADMIN);

    const after = await live(id);
    expect(after.p).toMatchObject({ name: "Rye", brand: "Acme", shop_price_amount: "20.00", price_amount: "24.00", status: "active" });
    expect(after.media).toEqual([
      { storage_key: "new/three.jpg", is_primary: true },
      { storage_key: "live/one.jpg", is_primary: false },
    ]);
    expect(after.attrs).toEqual([{ allowed_value_ids: [lemon] }]);
    expect((await pool.query(`SELECT count(*) AS n FROM public.product_change`)).rows[0].n).toBe("0");
  });

  it("⚠ a failure midway through applying a change leaves NOTHING changed", async () => {
    const id = await makeProduct({ approved: true });
    await proposeChange(id, { name: "Rye" }, ["new/three.jpg"]);
    const before = JSON.stringify(await live(id));
    const { version } = await item(id);

    // The product row has been updated; the image set has been deleted; then the INSERT of the new
    // images fails.
    holder.failNext = /INSERT INTO public\.product_media/;
    await expect(approve(id, { version, margin: { kind: "percent", value: "10" } }, ADMIN)).rejects.toThrow("injected failure");

    expect(JSON.stringify(await live(id))).toBe(before);
    expect((await pool.query(`SELECT count(*) AS n FROM public.product_change`)).rows[0].n).toBe("1");
    expect(await audits(id)).toEqual([]);
    expect(await notifications()).toEqual([]);
  });

  it("⚠ sending a change back leaves the live product byte-identical", async () => {
    const id = await makeProduct({ approved: true });
    await proposeChange(id, { name: "Rye", ...(await repriced(id, "99.00")) }, ["new/three.jpg"]);
    const before = JSON.stringify(await live(id));
    const { version } = await item(id);

    await sendBack(id, { version, reason: "That name is misleading" }, ADMIN);

    expect(JSON.stringify(await live(id))).toBe(before);
    const change = (await pool.query(`SELECT state, reason FROM public.product_change WHERE product_id = $1`, [id])).rows[0];
    expect(change).toEqual({ state: "sent_back", reason: "That name is misleading" });
    expect((await queue({})).items).toEqual([]);
  });

  it("refuses a change the shop edited while the reviewer had it open", async () => {
    const id = await makeProduct({ approved: true });
    await proposeChange(id, { name: "Rye" });
    const { version } = await item(id);
    await pool.query(
      `UPDATE public.product_change SET proposed = '{"name":"Something else"}'::jsonb, updated_at = now() WHERE product_id = $1`, [id],
    );
    expect(await kindOf(approve(id, { version }, ADMIN))).toBe("conflict");
    expect((await live(id)).p.name).toBe("Sourdough");
  });

  it("refuses a change proposing a category Effy has since retired", async () => {
    const id = await makeProduct({ approved: true });
    const retired = (await pool.query<{ id: string }>(
      `INSERT INTO public.category (key, name, status) VALUES ('gone', 'Gone', 'retired') RETURNING id`,
    )).rows[0]!.id;
    await proposeChange(id, { primaryCategoryId: retired });
    const { version } = await item(id);
    expect(await kindOf(approve(id, { version, margin: { kind: "percent", value: "10" } }, ADMIN))).toBe("validation");
    await pool.query(`DELETE FROM public.product_change`);
    await pool.query(`DELETE FROM public.category WHERE id = $1`, [retired]);
  });

  it("a change to the shop price cannot be approved without confirming the margin", async () => {
    const id = await makeProduct({ approved: true });
    await pool.query(`UPDATE public.product SET margin_kind = 'percent', margin_value = 20 WHERE id = $1`, [id]);
    await setCustomerPrice(id, "12.00");
    await proposeChange(id, await repriced(id, "20.00"));
    const { version, marginRequired } = await item(id);
    expect(marginRequired).toBe(true);
    expect(await kindOf(approve(id, { version }, ADMIN))).toBe("validation");
    expect((await live(id)).p.shop_price_amount).toBe("10.00");
  });

  it("a change that leaves the price alone keeps the margin without asking", async () => {
    const id = await makeProduct({ approved: true });
    await pool.query(`UPDATE public.product SET margin_kind = 'amount', margin_value = 2 WHERE id = $1`, [id]);
    await setCustomerPrice(id, "12.00");
    await proposeChange(id, { name: "Rye" });
    const { version, marginRequired, currentMargin } = await item(id);
    expect(marginRequired).toBe(false);
    expect(currentMargin).toEqual({ kind: "amount", value: "2" });
    await approve(id, { version }, ADMIN);
    expect((await live(id)).p).toMatchObject({ name: "Rye", price_amount: "12.00", margin_kind: "amount", margin_value: "2.0000" });
  });

  it("096 — a proposed GST status is shown as GST, and approving it applies it with its history", async () => {
    const id = await makeProduct({ approved: true });
    await pool.query(`UPDATE public.product SET margin_kind = 'amount', margin_value = 2, gst_status = 'taxable' WHERE id = $1`, [id]);
    await setCustomerPrice(id, "12.00");
    await proposeChange(id, { gstStatus: "gst_free" });
    const detail = await item(id);
    expect(detail.changes).toEqual(expect.arrayContaining([{ field: "gstStatus", label: "GST", before: "Taxable", after: "GST-free" }]));
    await approve(id, { version: detail.version }, ADMIN);
    const row = await pool.query(`SELECT gst_status FROM public.product WHERE id = $1`, [id]);
    expect(row.rows[0].gst_status).toBe("gst_free");
    const history = await pool.query(`SELECT from_status, to_status, actor_kind, admin_sub, via FROM public.product_gst_change WHERE product_id = $1`, [id]);
    expect(history.rows).toEqual([{ from_status: "taxable", to_status: "gst_free", actor_kind: "admin_staff", admin_sub: ADMIN, via: "review" }]);
  });

  it("101 — the item shows path, facts, overrides and empty recommended details; approval refuses a missing required one", async () => {
    const id = await makeProduct({});
    // Household defaults to taxable and room temperature: chilled is an override.
    await pool.query(`UPDATE public.product SET storage = 'chilled' WHERE id = $1`, [id]);
    const out = await item(id);
    expect(out.categoryPath).toEqual(["Household & Cleaning", "Laundry", "Laundry Liquid"]);
    expect(out.facts).toEqual({ storage: "chilled", gstStatus: "taxable", ageRestricted: false });
    expect(out.factOverrides).toEqual(["storage"]);
    expect(out.missingRequired).toEqual([]);
    expect(out.placements).toEqual([]);

    // Staff make Scent required on the leaf: the product cannot be approved without it.
    const leaf = (await pool.query<{ id: string }>(`SELECT id::text FROM public.category WHERE key = 'laundry-liquid'`)).rows[0]!.id;
    await pool.query(`INSERT INTO public.category_attribute (category_id, attribute_id, level) VALUES ($1, $2, 'required')`, [leaf, scentId]);
    await pool.query(`SELECT public.rebuild_category_derived()`);
    const now = await item(id);
    expect(now.missingRequired).toEqual(["Scent"]);
    await expect(approve(id, { version: now.version, margin: { kind: "percent", value: "10" } }, ADMIN)).rejects.toMatchObject({ message: "missing_required_details" });
    await pool.query(`DELETE FROM public.category_attribute WHERE category_id = $1 AND attribute_id = $2`, [leaf, scentId]);
    await pool.query(`SELECT public.rebuild_category_derived()`);
  });

  it("a product that never had a margin needs one before its change is approved", async () => {
    const id = await makeProduct({ approved: true });
    await proposeChange(id, { name: "Rye" });
    const { version, marginRequired } = await item(id);
    expect(marginRequired).toBe(true);
    expect(await kindOf(approve(id, { version }, ADMIN))).toBe("validation");
  });

  it("setting a live product's margin moves the customer price at once", async () => {
    const id = await makeProduct({ approved: true, was: "12.00" });
    const out = await setMargin(id, { margin: { kind: "amount", value: "2.50" }, expectedCurrent: null }, ADMIN);
    expect(out.variants[0]!.customerPriceAmount).toBe("12.50");
    expect((await live(id)).p).toMatchObject({ price_amount: "12.50", compare_at_amount: "14.50", shop_price_amount: "10.00" });

    // A second reviewer working from the old view is refused…
    expect(await kindOf(setMargin(id, { margin: { kind: "percent", value: "50" }, expectedCurrent: null }, ADMIN))).toBe("conflict");
    // …and one who saw the current margin is not.
    await setMargin(id, { margin: { kind: "percent", value: "50" }, expectedCurrent: { kind: "amount", value: "2.5" } }, ADMIN);
    expect((await live(id)).p.price_amount).toBe("15.00");
  });

  it("refuses to set a margin on a product that has never been approved", async () => {
    const id = await makeProduct();
    expect(await kindOf(setMargin(id, { margin: { kind: "percent", value: "10" }, expectedCurrent: null }, ADMIN))).toBe("conflict");
  });

  it("lists approved products with no margin, and nothing else", async () => {
    const none = await makeProduct({ name: "No margin", approved: true });
    const has = await makeProduct({ name: "Has margin", approved: true });
    await pool.query(`UPDATE public.product SET margin_kind = 'percent', margin_value = 5 WHERE id = $1`, [has]);
    await makeProduct({ name: "Not approved" });
    const out = await marginNotSet(parseListQuery({}, MARGIN_NOT_SET_SPEC));
    expect(out.items.map((i) => i.productId)).toEqual([none]);
    expect(out.total).toBe(1);
    expect((await marginNotSet(parseListQuery({ q: "nothing like it" }, MARGIN_NOT_SET_SPEC))).total).toBe(0);
    expect(out.items[0]).toMatchObject({ productName: "No margin", shopPriceAmount: "10.00" });
  });

  it("writes exactly one audit row per decision, with who, what and the margin before and after", async () => {
    const fresh = await makeProduct();
    await approve(fresh, { version: (await item(fresh)).version, margin: { kind: "percent", value: "20" } }, ADMIN);
    await setMargin(fresh, { margin: { kind: "percent", value: "25" }, expectedCurrent: { kind: "percent", value: "20" } }, ADMIN);

    const rows = await audits(fresh);
    expect(rows.map((r) => [r.actor_sub, r.action])).toEqual([
      [ADMIN, "product.approved"],
      [ADMIN, "product.margin_set"],
    ]);
    const vid = await variantIdOf(fresh);
    expect(rows[0]!.detail).toMatchObject({
      marginBefore: null, marginAfter: { kind: "percent", value: "20" },
      variants: [{ id: vid, shopPriceAmount: "10.00", customerPriceAmount: "12.00" }],
    });
    expect(rows[1]!.detail).toMatchObject({
      marginBefore: { kind: "percent", value: "20" }, marginAfter: { kind: "percent", value: "25" },
      customerPricesBefore: [{ id: vid, customerPriceAmount: "12.00" }],
      customerPricesAfter: [{ id: vid, customerPriceAmount: "12.50" }],
    });

    const sent = await makeProduct({ name: "Other" });
    await sendBack(sent, { version: (await item(sent)).version, reason: "Blurry" }, ADMIN);
    expect((await audits(sent)).map((r) => r.action)).toEqual(["product.sent_back"]);
  });

  it("⚠ leaves no trace of the reviewer on anything the shop can see", async () => {
    const id = await makeProduct();
    await sendBack(id, { version: (await item(id)).version, reason: "Blurry" }, ADMIN);
    const row = (await pool.query(`SELECT to_jsonb(p)::text AS all FROM public.product p WHERE id = $1`, [id])).rows[0];
    expect(row.all).not.toContain(ADMIN);
  });

  it("tells every ACTIVE member of the shop, once, with a routing id and nothing else", async () => {
    const id = await makeProduct();
    await approve(id, { version: (await item(id)).version, margin: { kind: "percent", value: "20" } }, ADMIN);
    expect(await notifications()).toEqual([
      { recipient_sub: "SA-staff-0", type: "shop_product_approved", payload: { entityId: id } },
      { recipient_sub: "SA-staff-1", type: "shop_product_approved", payload: { entityId: id } },
    ]);

    const other = await makeProduct({ name: "Other" });
    await sendBack(other, { version: (await item(other)).version, reason: "Blurry" }, ADMIN);
    const sentBack = (await notifications()).filter((n) => n.type === "shop_product_sent_back");
    expect(sentBack).toHaveLength(2);
    // The reason is on the product's own screen — never in a banner on a shared counter tablet.
    expect(JSON.stringify(sentBack)).not.toContain("Blurry");
  });

  it("a margin change tells the shop nothing", async () => {
    const id = await makeProduct({ approved: true });
    await setMargin(id, { margin: { kind: "percent", value: "10" }, expectedCurrent: null }, ADMIN);
    expect(await notifications()).toEqual([]);
  });
});
