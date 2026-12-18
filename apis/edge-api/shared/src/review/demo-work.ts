// The review sets' demo shops and their small catalogue, a review customer's prepared history, and the end of the demo sets
// (129). Amendment B: everything is per review set; nothing here reads or writes the other set's shop, customer or work.
// 133: demo WORK for review drivers was committed through the hub-and-spoke planner, which spec A removed; spec C rebuilds
// it on routes (C-24). Until then no demo set is built - open ones are only ended.
import { randomBytes, randomUUID } from "node:crypto";

import {
  customerSlot,
  DEMO_SUBURB,
  isReviewSet,
  melbourneDate,
  OPERATING_TZ,
  REVIEW_DEMO_IDLE_HOURS,
  REVIEW_POINTS_TARGET,
  REVIEW_SETS,
  type ReviewSet,
} from "@effy/shared-types";

import { insertProduct } from "../catalog/authoring";
import { createFirstParcels } from "../labels/parcels";
import { credit, hold as holdPoints, spendHeld, usable } from "../points/ledger";
import type { Queryable } from "../lib/db";

const DEMO_ACTOR = "review-upkeep";

/** The demo shop's everyday items: one chilled. Effy's drafts - never on sale to anyone. */
const DEMO_PRODUCTS = [
  { name: "Full cream milk 2 L", price: "4.20", grams: 2100, storage: "chilled" as const },
  { name: "Tasty cheddar 250 g", price: "6.50", grams: 260, storage: "chilled" as const },
  { name: "Sourdough loaf", price: "7.00", grams: 800, storage: "ambient" as const },
  { name: "Bananas 1 kg", price: "4.00", grams: 1000, storage: "ambient" as const },
  { name: "Spaghetti 500 g", price: "2.50", grams: 520, storage: "ambient" as const },
  { name: "Tinned tomatoes 400 g", price: "1.80", grams: 420, storage: "ambient" as const },
  { name: "Coffee beans 250 g", price: "12.00", grams: 260, storage: "ambient" as const },
  { name: "Free-range eggs 12", price: "8.50", grams: 700, storage: "ambient" as const },
];

interface DemoItem {
  productId: string;
  variantId: string;
  name: string;
  price: string;
  grams: number;
  storage: "chilled" | "ambient";
}

export interface DemoPlace {
  set: ReviewSet;
  shopId: string;
  shopName: string;
  postcode: string;
}

/** The demo postcode both sets deliver to (`make review-seed`), or null until it exists. */
export async function demoPostcode(q: Queryable): Promise<string | null> {
  const r = await q.query<{ postcode: string }>(
    `SELECT zp.postcode FROM public.delivery_zone_postcode zp WHERE zp.review_only ORDER BY zp.created_at LIMIT 1`,
  );
  return r.rows[0]?.postcode ?? null;
}

/** A set's demo shop and the demo postcode, or null until `make review-seed` and `make review-ready` have run. */
export async function demoPlace(q: Queryable, set: ReviewSet): Promise<DemoPlace | null> {
  const r = await q.query<{ shop_id: string; shop_name: string }>(
    `SELECT s.id::text AS shop_id, s.name AS shop_name FROM public.shop s WHERE s.review_set = $1`,
    [set],
  );
  const row = r.rows[0];
  const postcode = row ? await demoPostcode(q) : null;
  return row && postcode ? { set, shopId: row.shop_id, shopName: row.shop_name, postcode } : null;
}

/**
 * A set's hidden demo shop, made or brought up to date from `REVIEW_SETS` (name, code, street) at the demo postcode - the
 * one place a demo shop is written. Never sells (its products are Effy's drafts), never receives a real order. Returns
 * null while there is no demo postcode (`make review-seed` first).
 */
/**
 * 134 (B-02): an active warehouse needs its location. A demo one takes its postcode's point from the platform's place
 * data, else Effy's pricing point - the review postcode is one no customer lives at, so it usually has no place data,
 * and nobody visits a demo warehouse. The same rule as the migration.
 */
const POINT_OF = (postcode: string, column: "latitude" | "longitude") =>
  `COALESCE((SELECT l.${column} FROM public.locality l WHERE l.postcode = ${postcode} AND l.latitude IS NOT NULL AND l.longitude IS NOT NULL
              ORDER BY l.address_count DESC, l.name LIMIT 1),
            (SELECT d.pricing_${column} FROM public.delivery_settings d LIMIT 1))`;

export async function ensureReviewShop(tx: Queryable, set: ReviewSet): Promise<{ shopId: string; made: boolean } | null> {
  const postcode = await demoPostcode(tx);
  if (!postcode) return null;
  const f = REVIEW_SETS[set];
  const notes = "Hidden warehouse for app store review (129). Never sells; never receives a real order.";
  const have = await tx.query<{ id: string }>(`SELECT id::text AS id FROM public.shop WHERE review_set = $1 FOR UPDATE`, [set]);
  if (have.rows[0]) {
    await tx.query(
      `UPDATE public.shop SET code = $2, name = $3, address_line1 = $4, suburb = $5, postcode = $6, state = 'VIC', status = 'active',
              latitude = ${POINT_OF("$6", "latitude")}, longitude = ${POINT_OF("$6", "longitude")}
        WHERE id = $1 AND (code, name, address_line1, suburb, postcode, status, latitude IS NULL)
                          IS DISTINCT FROM ($2, $3, $4, $5, $6, 'active', false)`,
      [have.rows[0].id, f.shop.code, f.shop.name, f.shop.line1, DEMO_SUBURB, postcode],
    );
    return { shopId: have.rows[0].id, made: false };
  }
  const ins = await tx.query<{ id: string }>(
    `INSERT INTO public.shop (code, name, status, timezone, address_line1, suburb, postcode, state, notes, review_set, latitude, longitude)
     VALUES ($1, $2, 'active', $3, $4, $5, $6, 'VIC', $7, $8, ${POINT_OF("$6", "latitude")}, ${POINT_OF("$6", "longitude")})
     RETURNING id::text AS id`,
    [f.shop.code, f.shop.name, OPERATING_TZ, f.shop.line1, DEMO_SUBURB, postcode, notes, set],
  );
  return { shopId: ins.rows[0]!.id, made: true };
}

/** The demo shop's items, created once through the one product writer as Effy's drafts (never on sale). */
export async function ensureDemoCatalogue(tx: Queryable, shopId: string): Promise<DemoItem[]> {
  const have = await tx.query<{ product_id: string; variant_id: string; name: string; price: string; grams: number; storage: string }>(
    `SELECT p.id::text AS product_id, v.id::text AS variant_id, p.name, v.shop_price_amount::text AS price, v.weight_grams AS grams, p.storage
       FROM public.product p JOIN public.product_variant v ON v.product_id = p.id AND v.state <> 'removed'
      WHERE p.shop_id = $1
      ORDER BY p.created_at, p.id`,
    [shopId],
  );
  const byName = new Map(have.rows.map((r) => [r.name, r]));
  const missing = DEMO_PRODUCTS.filter((d) => !byName.has(d.name));
  if (missing.length > 0) {
    // Any active leaf: the products are never shown, and their form decides nothing here.
    const leaf = (
      await tx.query<{ id: string }>(
        `SELECT cr.category_id::text AS id FROM public.category_resolved cr
           JOIN public.category c ON c.id = cr.category_id
          WHERE cr.is_leaf AND c.status = 'active'
          ORDER BY cr.depth DESC, c.id LIMIT 1`,
      )
    ).rows[0];
    if (!leaf) throw new Error("review: no active category to file the demo products under");
    for (const d of missing) {
      await insertProduct(
        tx,
        shopId,
        {
          primaryCategoryId: leaf.id,
          name: d.name,
          brand: null,
          shortDescription: "Demo item for store reviewers. Never on sale.",
          longDescription: null,
          gstStatus: "gst_free",
          storage: d.storage,
          ageRestricted: false,
          unitBasis: null,
          options: [],
          variants: [{ id: randomUUID(), position: 0, optionValueIds: [null, null], shopPriceAmount: d.price, weightGrams: d.grams }],
          details: [],
          sectionIds: [],
          media: [],
        },
        { kind: "effy", sub: DEMO_ACTOR, margin: { kind: "percent", value: "0" } },
      );
    }
    return ensureDemoCatalogue(tx, shopId);
  }
  return DEMO_PRODUCTS.map((d) => {
    const r = byName.get(d.name)!;
    return { productId: r.product_id, variantId: r.variant_id, name: d.name, price: r.price, grams: r.grams, storage: d.storage };
  });
}

/** `EFY-` + six characters with no look-alikes, as checkout writes them. */
function orderNumber(): string {
  const alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
  return `EFY-${[...randomBytes(6)].map((b) => alphabet[b % alphabet.length]).join("")}`;
}

const money = (cents: number) => (cents / 100).toFixed(2);
const cents = (amount: string) => Math.round(Number(amount) * 100);

interface MadeOrder {
  orderId: string;
  orderNumber: string;
  packageId: string;
  chilled: boolean;
  grams: number;
  items: number;
  recipient: string;
  address: string;
}

/**
 * One paid order for the demo shop, written whole: no checkout, no finalize - so no receipt, no push, no stock, no
 * window room. `kind` says what it is for (`demo_work` for a driver, `history` for a customer's Orders).
 */
async function writeDemoOrder(
  tx: Queryable,
  o: {
    customerId: string;
    kind: "history";
    place: DemoPlace;
    recipient: { name: string; line1: string; note: string | null };
    lines: { item: DemoItem; quantity: number }[];
    placedAt: Date;
    packageStatus: "ready_for_pickup" | "delivered";
    /** The order's delivery day (yyyy-mm-dd, Effy's clock). */
    deliveryDate: string;
    /** Paid wholly in points, spent through the ledger (a history order that is then cancelled). */
    paidWithPoints?: boolean;
  },
): Promise<MadeOrder> {
  const subtotal = o.lines.reduce((s, l) => s + cents(l.item.price) * l.quantity, 0);
  const address = {
    recipientName: o.recipient.name,
    line1: o.recipient.line1,
    line2: null,
    city: DEMO_SUBURB,
    region: "VIC",
    postalCode: o.place.postcode,
    country: "AU",
  };
  const number = orderNumber();
  const ins = await tx.query<{ id: string }>(
    `INSERT INTO public."order"
         (customer_id, order_number, status, currency, item_subtotal_amount, grand_total_amount, delivery_address,
          placed_at, delivery_fee_amount, delivery_handover, delivery_note, delivery_type, delivery_date, delivery_choice,
          review, created_at)
     VALUES ($1, $2, 'paid', 'AUD', $3::numeric, $3::numeric, $4::jsonb, $5, 0, $6, $7, 'effy', $9::date, 'next', $8, $5)
     RETURNING id::text AS id`,
    [o.customerId, number, money(subtotal), JSON.stringify(address), o.placedAt,
      o.recipient.note ? "leave_at_door" : null, o.recipient.note, o.kind, o.deliveryDate],
  );
  const orderId = ins.rows[0]!.id;
  for (const l of o.lines) {
    const line = cents(l.item.price) * l.quantity;
    await tx.query(
      `INSERT INTO public.order_item
           (order_id, product_id, shop_id, product_name, unit_price_amount, quantity, line_subtotal_amount, storage_class,
            shop_unit_price_amount, shop_line_subtotal_amount, gst_status, variant_id)
       VALUES ($1, $2, $3, $4, $5::numeric, $6, $7::numeric, $8, $5::numeric, $7::numeric, 'gst_free', $9)`,
      [orderId, l.item.productId, o.place.shopId, l.item.name, l.item.price, l.quantity, money(line), l.item.storage, l.item.variantId],
    );
  }
  const items = o.lines.reduce((s, l) => s + l.quantity, 0);
  const pkg = await tx.query<{ id: string }>(
    `INSERT INTO public.shop_fulfillment
         (order_id, shop_id, status, item_count, subtotal_amount, shop_subtotal_amount, created_at, state_changed_at)
     VALUES ($1, $2, $3, $4, $5::numeric, $5::numeric, $6, $6)
     RETURNING id::text AS id`,
    [orderId, o.place.shopId, o.packageStatus, items, money(subtotal), o.placedAt],
  );
  await createFirstParcels(tx, { orderId });
  if (o.paidWithPoints) {
    const cpp = Number(
      (await tx.query<{ c: number }>(`SELECT COALESCE((SELECT cents_per_point FROM public.points_settings WHERE id = 1), 1) AS c`)).rows[0]?.c ?? 1,
    );
    const points = Math.ceil(subtotal / cpp);
    await tx.query(
      `UPDATE public."order" SET points_used = $2, points_cents_per_point = $3, points_value_amount = grand_total_amount WHERE id = $1`,
      [orderId, points, cpp],
    );
    await holdPoints(tx, { customerId: o.customerId, orderId, points, now: o.placedAt });
    await spendHeld(tx, orderId, o.placedAt);
  }
  return {
    orderId,
    orderNumber: number,
    packageId: pkg.rows[0]!.id,
    chilled: o.lines.some((l) => l.item.storage === "chilled"),
    grams: o.lines.reduce((s, l) => s + l.item.grams * l.quantity, 0),
    items,
    recipient: o.recipient.name,
    address: `${o.recipient.line1}, ${DEMO_SUBURB} VIC ${o.place.postcode}`,
  };
}

/** A set's marked review customer, or null. Its demo orders are under this customer's name. */
export async function reviewCustomerOf(q: Queryable, set: ReviewSet): Promise<string | null> {
  return (await q.query<{ id: string }>(`SELECT customer_id::text AS id FROM public.review_account WHERE slot = $1`, [customerSlot(set)])).rows[0]?.id ?? null;
}

/** Cancels a set's unfinished rounds and frees its packages, and ends the set. */
export async function endDemoSet(tx: Queryable, setId: string, reason: "finished" | "idle" | "reset" | "unmarked" | "access_off"): Promise<void> {
  const s = (
    await tx.query<{ c: string | null; d: string | null }>(
      `SELECT collection_round_id::text AS c, delivery_round_id::text AS d FROM public.review_demo_set WHERE id = $1 AND ended_at IS NULL`,
      [setId],
    )
  ).rows[0];
  if (!s) return;
  const rounds = [s.c, s.d].filter((x): x is string => x !== null);
  if (rounds.length > 0) {
    await tx.query(
      `DELETE FROM public.round_package rp USING public.round_stop rs
        WHERE rs.id = rp.stop_id AND rs.round_id = ANY($1::uuid[]) AND rp.state = 'assigned'`,
      [rounds],
    );
    await tx.query(
      `UPDATE public.driver_round SET status = 'cancelled', updated_at = now()
        WHERE id = ANY($1::uuid[]) AND status IN ('planned', 'in_progress')`,
      [rounds],
    );
  }
  await tx.query(`UPDATE public.review_demo_set SET ended_at = now(), end_reason = $2 WHERE id = $1`, [setId, reason]);
}

/** Ends a driver's open set (unmarked, reset). */
export async function endDriverDemoSet(tx: Queryable, driverId: string, reason: "reset" | "unmarked" | "access_off"): Promise<boolean> {
  const s = (await tx.query<{ id: string }>(`SELECT id::text AS id FROM public.review_demo_set WHERE driver_id = $1 AND ended_at IS NULL`, [driverId])).rows[0];
  if (!s) return false;
  await endDemoSet(tx, s.id, reason);
  return true;
}

/**
 * Ends finished sets (both rounds completed) and idle ones (nothing touched for 12 hours). `last_touched_at` follows the
 * latest step on either round. Returns how many ended.
 */
export async function endDoneDemoSets(tx: Queryable): Promise<number> {
  await tx.query(
    `UPDATE public.review_demo_set s
        SET last_touched_at = GREATEST(s.last_touched_at, t.touched)
       FROM (SELECT s2.id, max(GREATEST(dr.updated_at, COALESCE(rs.completed_at, dr.updated_at))) AS touched
               FROM public.review_demo_set s2
               JOIN public.driver_round dr ON dr.id IN (s2.collection_round_id, s2.delivery_round_id)
               LEFT JOIN public.round_stop rs ON rs.round_id = dr.id
              WHERE s2.ended_at IS NULL
              GROUP BY s2.id) t
      WHERE s.id = t.id`,
  );
  const due = await tx.query<{ id: string; why: "finished" | "idle" }>(
    `SELECT s.id::text AS id,
            CASE WHEN s.delivery_round_id IS NOT NULL
                      AND (SELECT status FROM public.driver_round WHERE id = s.delivery_round_id) = 'completed'
                      AND (SELECT status FROM public.driver_round WHERE id = s.collection_round_id) = 'completed'
                 THEN 'finished' ELSE 'idle' END AS why
       FROM public.review_demo_set s
      WHERE s.ended_at IS NULL
        AND ((s.delivery_round_id IS NOT NULL
              AND (SELECT status FROM public.driver_round WHERE id = s.delivery_round_id) IN ('completed', 'cancelled')
              AND (SELECT status FROM public.driver_round WHERE id = s.collection_round_id) IN ('completed', 'cancelled'))
             OR s.last_touched_at < now() - make_interval(hours => $1))`,
    [REVIEW_DEMO_IDLE_HOURS],
  );
  for (const d of due.rows) await endDemoSet(tx, d.id, d.why);
  return due.rows.length;
}

// ── A review customer's points and prepared history (US6, research R12, R13) ─────────────────────────────────────

/**
 * Brings a review customer's usable points back up to `REVIEW_POINTS_TARGET` through the one ledger writer, once a day
 * (the dedupe key). Quiet: no "points credited" message. Returns the points added.
 */
export async function topUpReviewPoints(tx: Queryable, customerId: string, now: Date): Promise<number> {
  const have = await usable(tx, customerId, now);
  const add = REVIEW_POINTS_TARGET - Math.max(0, have);
  if (add <= 0) return 0;
  const day = (await tx.query<{ d: string }>(`SELECT ((now() AT TIME ZONE '${OPERATING_TZ}')::date)::text AS d`)).rows[0]!.d;
  const out = await credit(tx, {
    customerId, points: add, kind: "auto_credit", reason: "review_top_up",
    author: { kind: "system", flow: "review_upkeep" }, dedupeKey: `review_top_up:${customerId}:${day}`, quiet: true, now,
  });
  return out.created ? add : 0;
}

export type HistoryKind = "delivered" | "scheduled" | "cancelled";

/** Which of the three prepared orders a review customer still has as prepared. */
async function historyHave(q: Queryable, customerId: string): Promise<Set<HistoryKind>> {
  const r = await q.query<{ kind: HistoryKind }>(
    `SELECT CASE WHEN o.status = 'canceled' THEN 'cancelled'
                 WHEN sf.status = 'delivered' THEN 'delivered'
                 WHEN sf.status = 'ready_for_pickup' THEN 'scheduled' END AS kind
       FROM public."order" o
       LEFT JOIN public.shop_fulfillment sf ON sf.order_id = o.id
      WHERE o.customer_id = $1 AND o.review = 'history'`,
    [customerId],
  );
  return new Set(r.rows.map((x) => x.kind).filter((k): k is HistoryKind => k !== null));
}

/**
 * The saved address at the demo postcode, on the customer's own set's street, made when missing (the default only when
 * they have none). Returns whether made.
 */
export async function ensureDemoAddress(tx: Queryable, customerId: string, place: DemoPlace): Promise<boolean> {
  const has = await tx.query(
    `SELECT 1 FROM public.customer_address a WHERE a.customer_id = $1 AND btrim(a.postal_code) = $2`,
    [customerId, place.postcode],
  );
  if ((has.rowCount ?? 0) > 0) return false;
  // review-exempt: a store review account's demo address, the one written outside the address book (129 FR-035).
  await tx.query(
    `INSERT INTO public.customer_address (customer_id, label, recipient_name, line1, city, region, postal_code, country, is_default)
     SELECT c.id, 'Home', COALESCE(NULLIF(TRIM(CONCAT_WS(' ', c.given_name, c.family_name)), ''), 'Home'),
            $3, $4, 'VIC', $2, 'AU',
            NOT EXISTS (SELECT 1 FROM public.customer_address d WHERE d.customer_id = c.id AND d.is_default)
       FROM public.customer c WHERE c.id = $1`,
    [customerId, place.postcode, REVIEW_SETS[place.set].customerLine1, DEMO_SUBURB],
  );
  return true;
}

/**
 * The three prepared orders a review customer finds in Orders: delivered, packed and waiting (Scheduled), and cancelled
 * with its points returned. Writes any that is missing; returns the ids the caller must cancel after this commits
 * (through the refund service - money logic lives once).
 */
export async function ensureHistory(tx: Queryable, customerId: string, now: Date): Promise<{ made: number; toCancel: string[] }> {
  const set = (await tx.query<{ set_key: string }>(`SELECT set_key FROM public.review_account WHERE customer_id = $1`, [customerId])).rows[0]?.set_key;
  if (!isReviewSet(set)) return { made: 0, toCancel: [] };
  const place = await demoPlace(tx, set);
  if (!place) return { made: 0, toCancel: [] };
  let made = (await ensureDemoAddress(tx, customerId, place)) ? 1 : 0;
  const have = await historyHave(tx, customerId);
  const items = await ensureDemoCatalogue(tx, place.shopId);
  const [milk, cheese, bread, bananas, pasta, tomatoes, coffee, eggs] = items as DemoItem[];
  const name = (await tx.query<{ n: string }>(
    `SELECT COALESCE(NULLIF(TRIM(CONCAT_WS(' ', given_name, family_name)), ''), 'Home') AS n FROM public.customer WHERE id = $1`,
    [customerId],
  )).rows[0]?.n ?? "Home";
  const recipient = { name, line1: REVIEW_SETS[set].customerLine1, note: null };
  const day = 86_400_000;
  const toCancel: string[] = [];
  if (!have.has("delivered")) {
    const at = new Date(now.getTime() - 3 * day);
    await writeDemoOrder(tx, {
      customerId, kind: "history", place, recipient, placedAt: at, packageStatus: "delivered",
      lines: [{ item: milk!, quantity: 1 }, { item: bread!, quantity: 1 }, { item: eggs!, quantity: 1 }],
      deliveryDate: melbourneDate(at),
    });
    made += 1;
  }
  if (!have.has("scheduled")) {
    const at = new Date(now.getTime() - 3_600_000);
    await writeDemoOrder(tx, {
      customerId, kind: "history", place, recipient, placedAt: at, packageStatus: "ready_for_pickup",
      lines: [{ item: pasta!, quantity: 2 }, { item: tomatoes!, quantity: 2 }, { item: cheese!, quantity: 1 }],
      deliveryDate: melbourneDate(now),
    });
    made += 1;
  }
  if (!have.has("cancelled")) {
    const at = new Date(now.getTime() - 2 * day);
    const o = await writeDemoOrder(tx, {
      customerId, kind: "history", place, recipient, placedAt: at, packageStatus: "ready_for_pickup",
      lines: [{ item: coffee!, quantity: 1 }, { item: bananas!, quantity: 1 }],
      deliveryDate: melbourneDate(at), paidWithPoints: true,
    });
    toCancel.push(o.orderId);
    made += 1;
  }
  return { made, toCancel };
}

/** Marked review customers. */
export async function reviewCustomers(q: Queryable): Promise<string[]> {
  return (await q.query<{ id: string }>(`SELECT customer_id::text AS id FROM public.review_account WHERE customer_id IS NOT NULL ORDER BY slot`)).rows.map((r) => r.id);
}

export { writeDemoOrder, type MadeOrder, type DemoItem };
