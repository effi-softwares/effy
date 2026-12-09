// Demo work for store review drivers (129 research R10), and the demo shop's small catalogue. The ONE writer of
// `review = 'demo_work'` orders and of `review_demo_set`. A demo set is three orders at the hidden demo shop (one chilled,
// one in two bags), owned by the same store's review customer (an order needs a customer, and no other address may
// exist), never shown or told to that customer. Its collection round is committed through the planner's own round writer
// (passed in as `commit`); its delivery round once every parcel has been picked up. `round_opens_at` stays the one
// derivation: the upkeep keeps an open demo round's due time ahead, so it is open at any hour and never late.
import { randomBytes, randomUUID } from "node:crypto";

import { DEMO_RECIPIENTS, OPERATING_TZ, REVIEW_DEMO_IDLE_HOURS, REVIEW_POINTS_TARGET, sameStoreSlot, type ReviewSlot } from "@effy/shared-types";

import { insertProduct } from "../catalog/authoring";
import { recordDeliveryType } from "../delivery/delivery-type";
import { createFirstParcels } from "../labels/parcels";
import { credit, hold as holdPoints, spendHeld, usable } from "../points/ledger";
import type { Queryable } from "../lib/db";

/** The fields of a planner package a committed round needs (fleet's `PlannablePackage`). */
export interface DemoPackage {
  packageId: string;
  orderNumber: string;
  shopId: string;
  shopName: string;
  address: string;
  orderId: string | null;
  recipientName: string | null;
  deliveredBy: "effy" | "courier";
  zoneId: string | null;
  zoneName: string | null;
  readySince: string;
  weightGrams: number;
  itemCount: number;
  requiresChilled: boolean;
  requiresFrozen: boolean;
  windowStart: Date | null;
  windowEnd: Date | null;
}

/** The planner's round writer, as fleet adapts it: one round for one driver; returns the round id. */
export type CommitDemoRound = (
  tx: Queryable,
  round: { kind: "collection" | "delivery"; driverId: string; deadlineAt: Date; windowStartAt: Date | null; packages: DemoPackage[] },
) => Promise<string | null>;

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
  shopId: string;
  shopName: string;
  postcode: string;
}

/** The demo shop and the demo postcode, or null until `make review-seed` has run. */
export async function demoPlace(q: Queryable): Promise<DemoPlace | null> {
  const r = await q.query<{ shop_id: string; shop_name: string; postcode: string | null }>(
    `SELECT s.id::text AS shop_id, s.name AS shop_name,
            (SELECT zp.postcode FROM public.delivery_zone_postcode zp WHERE zp.review_only ORDER BY zp.created_at LIMIT 1) AS postcode
       FROM public.shop s WHERE s.is_demo`,
  );
  const row = r.rows[0];
  return row && row.postcode ? { shopId: row.shop_id, shopName: row.shop_name, postcode: row.postcode } : null;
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
    kind: "demo_work" | "history";
    place: DemoPlace;
    recipient: { name: string; line1: string; note: string | null };
    lines: { item: DemoItem; quantity: number }[];
    placedAt: Date;
    packageStatus: "ready_for_pickup" | "collected" | "delivered";
    windowStart: Date;
    windowEnd: Date;
    /** Paid wholly in points, spent through the ledger (a history order that is then cancelled). */
    paidWithPoints?: boolean;
  },
): Promise<MadeOrder> {
  const subtotal = o.lines.reduce((s, l) => s + cents(l.item.price) * l.quantity, 0);
  const address = {
    recipientName: o.recipient.name,
    line1: o.recipient.line1,
    line2: null,
    city: "Demo",
    region: "VIC",
    postalCode: o.place.postcode,
    country: "AU",
  };
  const number = orderNumber();
  const ins = await tx.query<{ id: string }>(
    `INSERT INTO public."order"
         (customer_id, order_number, status, currency, item_subtotal_amount, grand_total_amount, delivery_address,
          placed_at, delivery_fee_amount, delivery_handover, delivery_note, delivery_type, delivery_type_reason,
          delivery_promise, review, created_at)
     VALUES ($1, $2, 'paid', 'AUD', $3::numeric, $3::numeric, $4::jsonb, $5, 0, $6, $7, 'effy', 'in_coverage', 'day', $8, $5)
     RETURNING id::text AS id`,
    [o.customerId, number, money(subtotal), JSON.stringify(address), o.placedAt,
      o.recipient.note ? "leave_at_door" : null, o.recipient.note, o.kind],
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
  await recordDeliveryType(tx, { orderId, actor: { kind: "checkout" } });
  const items = o.lines.reduce((s, l) => s + l.quantity, 0);
  const pkg = await tx.query<{ id: string }>(
    `INSERT INTO public.shop_fulfillment
         (order_id, shop_id, status, item_count, subtotal_amount, shop_subtotal_amount, delivery_method, created_at, state_changed_at)
     VALUES ($1, $2, $3, $4, $5::numeric, $5::numeric, 'same_day', $6, $6)
     RETURNING id::text AS id`,
    [orderId, o.place.shopId, o.packageStatus, items, money(subtotal), o.placedAt],
  );
  const placedDay = `(($1::timestamptz) AT TIME ZONE '${OPERATING_TZ}')::date`;
  await tx.query(
    // The day only: a window is a place in a window's room (a slot), which demo work never takes.
    `INSERT INTO public.order_package_delivery (order_id, shop_id, method, promised_from, promised_to)
     VALUES ($2, $3, 'same_day', ${placedDay}, ${placedDay})`,
    [o.placedAt, orderId, o.place.shopId],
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
    address: `${o.recipient.line1}, Demo VIC ${o.place.postcode}`,
  };
}

function asPackage(m: MadeOrder, place: DemoPlace, windowStart: Date, windowEnd: Date, now: Date): DemoPackage {
  return {
    packageId: m.packageId,
    orderNumber: m.orderNumber,
    shopId: place.shopId,
    shopName: place.shopName,
    address: m.address,
    orderId: m.orderId,
    recipientName: m.recipient,
    deliveredBy: "effy",
    zoneId: null,
    zoneName: null,
    readySince: now.toISOString(),
    weightGrams: m.grams,
    itemCount: m.items,
    requiresChilled: m.chilled,
    requiresFrozen: false,
    windowStart,
    windowEnd,
  };
}

async function leadMinutes(q: Queryable): Promise<number> {
  const r = await q.query<{ lead: number }>(`SELECT COALESCE((SELECT planning_lead_min FROM public.delivery_settings WHERE id = 1), 45) AS lead`);
  return Number(r.rows[0]?.lead ?? 45);
}

/** The end of today on Effy's clock. */
async function endOfToday(q: Queryable): Promise<Date> {
  const r = await q.query<{ at: Date }>(
    `SELECT ((((now() AT TIME ZONE '${OPERATING_TZ}')::date + 1)::timestamp AT TIME ZONE '${OPERATING_TZ}') - interval '1 millisecond') AS at`,
  );
  return r.rows[0]!.at;
}

/** The review customer whose name the demo orders are under: the same store's. */
async function ownerFor(q: Queryable, driverId: string): Promise<string | null> {
  const slot = (await q.query<{ slot: ReviewSlot }>(`SELECT slot FROM public.review_account WHERE driver_id = $1`, [driverId])).rows[0]?.slot;
  if (!slot) return null;
  const owner = sameStoreSlot(slot, "customer");
  return (await q.query<{ id: string }>(`SELECT customer_id::text AS id FROM public.review_account WHERE slot = $1`, [owner])).rows[0]?.id ?? null;
}

export type DemoBuildOutcome = { built: true; setId: string } | { built: false; reason: "no_demo_place" | "no_review_customer" | "already_open" | "not_committed" };

/** A fresh demo set for one review driver: three orders and their collection round, open now. */
export async function buildDemoSet(tx: Queryable, driverId: string, now: Date, commit: CommitDemoRound): Promise<DemoBuildOutcome> {
  const open = await tx.query(`SELECT 1 FROM public.review_demo_set WHERE driver_id = $1 AND ended_at IS NULL FOR UPDATE`, [driverId]);
  if ((open.rowCount ?? 0) > 0) return { built: false, reason: "already_open" };
  const place = await demoPlace(tx);
  if (!place) return { built: false, reason: "no_demo_place" };
  const owner = await ownerFor(tx, driverId);
  if (!owner) return { built: false, reason: "no_review_customer" };

  const items = await ensureDemoCatalogue(tx, place.shopId);
  const [milk, cheese, bread, bananas, pasta, tomatoes] = items as [DemoItem, DemoItem, DemoItem, DemoItem, DemoItem, DemoItem, ...DemoItem[]];
  const windowEnd = await endOfToday(tx);
  const orders: MadeOrder[] = [];
  const baskets = [
    [{ item: milk, quantity: 1 }, { item: cheese, quantity: 1 }],
    [{ item: pasta, quantity: 3 }, { item: tomatoes, quantity: 4 }, { item: bread, quantity: 1 }],
    [{ item: bananas, quantity: 1 }],
  ];
  for (let i = 0; i < DEMO_RECIPIENTS.length; i++) {
    orders.push(
      await writeDemoOrder(tx, {
        customerId: owner,
        kind: "demo_work",
        place,
        recipient: DEMO_RECIPIENTS[i]!,
        lines: baskets[i]!,
        placedAt: now,
        packageStatus: "ready_for_pickup",
        windowStart: now,
        windowEnd,
      }),
    );
  }
  // The second order travels in two bags (096): bag 2 beside the first, so every step accounts for both.
  // review-exempt: a demo package's own bags, written with it; no shop ever packs a demo order.
  await tx.query(
    `INSERT INTO public.package_parcel (shop_fulfillment_id, parcel_code, seq, zone, declared)
     VALUES ($1, public.new_parcel_code(), 2, 'ambient', true)`,
    [orders[1]!.packageId],
  );
  await tx.query(`UPDATE public.package_parcel SET declared = true WHERE shop_fulfillment_id = $1`, [orders[1]!.packageId]);

  const lead = await leadMinutes(tx);
  const deadline = new Date(now.getTime() + lead * 60_000);
  const roundId = await commit(tx, {
    kind: "collection",
    driverId,
    deadlineAt: deadline,
    windowStartAt: null,
    packages: orders.map((m) => asPackage(m, place, now, windowEnd, now)),
  });
  if (!roundId) return { built: false, reason: "not_committed" };
  const set = await tx.query<{ id: string }>(
    `INSERT INTO public.review_demo_set (driver_id, collection_round_id) VALUES ($1, $2) RETURNING id::text AS id`,
    [driverId, roundId],
  );
  return { built: true, setId: set.rows[0]!.id };
}

interface OpenSet {
  id: string;
  driver_id: string;
  collection_round_id: string | null;
  delivery_round_id: string | null;
}

async function openSets(q: Queryable): Promise<OpenSet[]> {
  return (
    await q.query<OpenSet>(
      `SELECT id::text AS id, driver_id::text AS driver_id, collection_round_id::text AS collection_round_id,
              delivery_round_id::text AS delivery_round_id
         FROM public.review_demo_set WHERE ended_at IS NULL ORDER BY created_at FOR UPDATE`,
    )
  ).rows;
}

/**
 * Once every package of a set's collection has been picked up, its delivery round: the same driver (the collector
 * delivers, 093), open now, to the end of the day. The sequence gates make them check in and load first.
 */
export async function advanceDemoSets(tx: Queryable, now: Date, commit: CommitDemoRound): Promise<number> {
  let made = 0;
  const place = await demoPlace(tx);
  if (!place) return 0;
  for (const s of await openSets(tx)) {
    if (s.delivery_round_id || !s.collection_round_id) continue;
    const r = await tx.query<{ total: number; picked: number }>(
      `SELECT count(*)::int AS total, count(*) FILTER (WHERE rp.state = 'picked_up')::int AS picked
         FROM public.round_package rp JOIN public.round_stop rs ON rs.id = rp.stop_id
        WHERE rs.round_id = $1 AND rs.kind = 'shop_pickup'`,
      [s.collection_round_id],
    );
    const { total, picked } = r.rows[0]!;
    if (total === 0 || picked < total) continue;
    const pkgs = await tx.query<{ package_id: string; order_id: string; order_number: string; recipient: string; address: string; grams: number; items: number; chilled: boolean }>(
      `SELECT sf.id::text AS package_id, o.id::text AS order_id, o.order_number,
              o.delivery_address->>'recipientName' AS recipient,
              concat_ws(', ', o.delivery_address->>'line1', o.delivery_address->>'city') AS address,
              COALESCE(SUM(oi.quantity * v.weight_grams), 0)::int AS grams, COALESCE(SUM(oi.quantity), 0)::int AS items,
              COALESCE(bool_or(oi.storage_class = 'chilled'), false) AS chilled
         FROM public.round_package rp
         JOIN public.round_stop rs ON rs.id = rp.stop_id
         JOIN public.shop_fulfillment sf ON sf.id = rp.shop_fulfillment_id
         JOIN public."order" o ON o.id = sf.order_id
         LEFT JOIN public.order_item oi ON oi.order_id = o.id
         LEFT JOIN public.product_variant v ON v.id = oi.variant_id
        WHERE rs.round_id = $1 AND rp.state = 'picked_up'
        GROUP BY sf.id, o.id
        ORDER BY o.order_number`,
      [s.collection_round_id],
    );
    const windowEnd = await endOfToday(tx);
    const roundId = await commit(tx, {
      kind: "delivery",
      driverId: s.driver_id,
      deadlineAt: new Date(now.getTime() + 2 * 3_600_000),
      windowStartAt: now,
      packages: pkgs.rows.map((p) => ({
        packageId: p.package_id, orderNumber: p.order_number, shopId: place.shopId, shopName: place.shopName, address: p.address,
        orderId: p.order_id, recipientName: p.recipient, deliveredBy: "effy" as const, zoneId: null, zoneName: null,
        readySince: now.toISOString(), weightGrams: p.grams, itemCount: p.items, requiresChilled: p.chilled, requiresFrozen: false,
        windowStart: now, windowEnd,
      })),
    });
    if (!roundId) continue;
    await tx.query(`UPDATE public.review_demo_set SET delivery_round_id = $2, last_touched_at = now() WHERE id = $1`, [s.id, roundId]);
    made += 1;
  }
  return made;
}

/** Keeps every open demo round open and never late (research R10). Returns how many rounds moved. */
export async function keepDemoOpen(tx: Queryable, now: Date): Promise<number> {
  const lead = await leadMinutes(tx);
  const r = await tx.query(
    `UPDATE public.driver_round dr
        SET deadline_at = GREATEST(dr.deadline_at,
                                   CASE WHEN dr.kind = 'collection' THEN $1::timestamptz + make_interval(mins => $2)
                                        ELSE $1::timestamptz + interval '2 hours' END)
       FROM public.review_demo_set s
      WHERE s.ended_at IS NULL
        AND dr.id IN (s.collection_round_id, s.delivery_round_id)
        AND dr.status IN ('planned', 'in_progress')
        AND dr.deadline_at < CASE WHEN dr.kind = 'collection' THEN $1::timestamptz + make_interval(mins => $2) - interval '1 minute'
                                  ELSE $1::timestamptz + interval '2 hours' - interval '1 minute' END`,
    [now, lead],
  );
  return r.rowCount ?? 0;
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

/** Marked review drivers without an open set. */
export async function driversWithoutDemoWork(q: Queryable): Promise<string[]> {
  return (
    await q.query<{ id: string }>(
      `SELECT ra.driver_id::text AS id FROM public.review_account ra
        WHERE ra.driver_id IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM public.review_demo_set s WHERE s.driver_id = ra.driver_id AND s.ended_at IS NULL)
        ORDER BY ra.slot`,
    )
  ).rows.map((r) => r.id);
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
                 WHEN sf.status = 'collected' THEN 'scheduled' END AS kind
       FROM public."order" o
       LEFT JOIN public.shop_fulfillment sf ON sf.order_id = o.id
      WHERE o.customer_id = $1 AND o.review = 'history'`,
    [customerId],
  );
  return new Set(r.rows.map((x) => x.kind).filter((k): k is HistoryKind => k !== null));
}

/** The saved address at the demo postcode, made when missing (the default only when they have none). Returns whether made. */
export async function ensureDemoAddress(tx: Queryable, customerId: string, place: DemoPlace): Promise<boolean> {
  const has = await tx.query(
    `SELECT 1 FROM public.customer_address a WHERE a.customer_id = $1 AND btrim(a.postal_code) = $2`,
    [customerId, place.postcode],
  );
  if ((has.rowCount ?? 0) > 0) return false;
  // review-exempt: a store review account's demo address, the one written outside the address book (129 FR-035).
  await tx.query(
    `INSERT INTO public.customer_address (customer_id, label, recipient_name, line1, city, region, postal_code, country, is_default)
     SELECT c.id, 'Demo address', COALESCE(NULLIF(TRIM(CONCAT_WS(' ', c.given_name, c.family_name)), ''), 'App reviewer'),
            '10 Demo Street', 'Demo', 'VIC', $2, 'AU',
            NOT EXISTS (SELECT 1 FROM public.customer_address d WHERE d.customer_id = c.id AND d.is_default)
       FROM public.customer c WHERE c.id = $1`,
    [customerId, place.postcode],
  );
  return true;
}

/**
 * The three prepared orders a review customer finds in Orders: delivered, packed and waiting (Scheduled), and cancelled
 * with its points returned. Writes any that is missing; returns the ids the caller must cancel after this commits
 * (through the refund service - money logic lives once).
 */
export async function ensureHistory(tx: Queryable, customerId: string, now: Date): Promise<{ made: number; toCancel: string[] }> {
  const place = await demoPlace(tx);
  if (!place) return { made: 0, toCancel: [] };
  let made = (await ensureDemoAddress(tx, customerId, place)) ? 1 : 0;
  const have = await historyHave(tx, customerId);
  const items = await ensureDemoCatalogue(tx, place.shopId);
  const [milk, cheese, bread, bananas, pasta, tomatoes, coffee, eggs] = items as DemoItem[];
  const name = (await tx.query<{ n: string }>(
    `SELECT COALESCE(NULLIF(TRIM(CONCAT_WS(' ', given_name, family_name)), ''), 'App reviewer') AS n FROM public.customer WHERE id = $1`,
    [customerId],
  )).rows[0]?.n ?? "App reviewer";
  const recipient = { name, line1: "10 Demo Street", note: null };
  const day = 86_400_000;
  const toCancel: string[] = [];
  if (!have.has("delivered")) {
    const at = new Date(now.getTime() - 3 * day);
    await writeDemoOrder(tx, {
      customerId, kind: "history", place, recipient, placedAt: at, packageStatus: "delivered",
      lines: [{ item: milk!, quantity: 1 }, { item: bread!, quantity: 1 }, { item: eggs!, quantity: 1 }],
      windowStart: at, windowEnd: new Date(at.getTime() + 4 * 3_600_000),
    });
    made += 1;
  }
  if (!have.has("scheduled")) {
    const at = new Date(now.getTime() - 3_600_000);
    await writeDemoOrder(tx, {
      customerId, kind: "history", place, recipient, placedAt: at, packageStatus: "collected",
      lines: [{ item: pasta!, quantity: 2 }, { item: tomatoes!, quantity: 2 }, { item: cheese!, quantity: 1 }],
      windowStart: new Date(now.getTime() + 3 * 3_600_000), windowEnd: new Date(now.getTime() + 7 * 3_600_000),
    });
    made += 1;
  }
  if (!have.has("cancelled")) {
    const at = new Date(now.getTime() - 2 * day);
    const o = await writeDemoOrder(tx, {
      customerId, kind: "history", place, recipient, placedAt: at, packageStatus: "ready_for_pickup",
      lines: [{ item: coffee!, quantity: 1 }, { item: bananas!, quantity: 1 }],
      windowStart: at, windowEnd: new Date(at.getTime() + 4 * 3_600_000), paidWithPoints: true,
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
