import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { transactorFor, type Transactor } from "@effy/edge-shared";
import { insertTestProduct, migrationSql } from "@effy/edge-shared/testing";
import { loadCartPolicy } from "@effy/edge-shared/cart-policy";
import { loadDayInputs, nextDeliveryDay } from "@effy/edge-shared/delivery";
import {
  finalizeFailed, finalizeSucceeded, WebhookSignatureError,
  type IntentStatus, type PaymentGateway, type PaymentIntent, type WebhookEvent,
} from "@effy/edge-shared/payments";
import { credit, debit, usable } from "@effy/edge-shared/points";
import { addDays, melbourneDate } from "@effy/shared-types";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createRefundRepository } from "@effy/edge-shared/payments";
import { createCartRepository } from "../cart/repository";
import { createCartService } from "../cart/service";
import { pricePromotionsFor, promotionPort } from "../promotions/pricing";
import { flatPricing, NO_PROMOTIONS } from "../promotions/testing";

import { createOrdersRepository } from "../orders/repository";
import { createOrdersService, OrderNotFoundError as ReceiptNotFoundError } from "../orders/service";
import { createWebhookHandler } from "../webhook/handler";
import { runUnpaidOrders } from "../housekeeping/job";
import { DeliveryChoiceError } from "./delivery-choice";
import { defaultQuoter, quoteForCheckout, type PromoSource } from "./quote";
import {
  createCheckoutService, DeliveryFeeChangedError, EmptyCartError, ItemUnavailableError, NotServiceableError, OrderNotFoundError,
  PhoneRequiredError, PointsExceedTotalError, PromotionsChangedRefusal, type CheckoutService, type IntentInput,
} from "./service";
import { createCheckoutStore, type CheckoutStore } from "./store";

/**
 * Checkout, payment finalisation and the provider webhook against the real schema.
 *
 * These cannot be unit tests. "Exactly once" is a row lock on the order; a day's limit is an advisory lock per day; and
 * "an event is recorded only if it was handled" is a property of a transaction. A fake store proves none of them. The
 * payment provider is the one thing faked - it is behind a port for exactly this.
 *
 * Why the real clock. The day rule reads Effy's clock; the fixture is open at any time of day: the cut-off is 23:59 and
 * no weekday is closed, so the next delivery day is today (tomorrow in the last minute of the day).
 */
const RUN = process.env.CONTAINER_TESTS === "1";
const d = RUN ? describe : describe.skip;

const log = { warn: () => undefined, error: () => undefined, info: () => undefined } as never;
const scope = { log };

/** Unique across the whole run: the payment table outlives one test's gateway. */
let intentSeq = 0;
/** The provider, in memory. Intents are keyed on the idempotency key, as the real one keys them. */
function fakeGateway() {
  const byKey = new Map<string, PaymentIntent & { amount: number }>();
  const byId = new Map<string, PaymentIntent & { amount: number }>();
  const events = new Map<string, WebhookEvent>();
  const gw: PaymentGateway = {
    paymentInFlight: async () => false,
    async createPaymentIntent(input) {
      const had = byKey.get(input.idempotencyKey);
      if (had) return had;
      const intent = { id: `pi_${++intentSeq}`, clientSecret: `pi_${intentSeq}_secret`, status: "requires_payment" as IntentStatus, availableMethods: ["card"], amount: input.amountMinor };
      byKey.set(input.idempotencyKey, intent);
      byId.set(intent.id, intent);
      return intent;
    },
    async retrievePaymentIntent(id) {
      const i = byId.get(id);
      if (!i) throw new Error("no such intent");
      return i;
    },
    // As the real provider: a paid or processing intent cannot be cancelled; it says what it is.
    async cancelPaymentIntent(id) {
      const i = byId.get(id);
      if (!i) throw new Error("no such intent");
      if (i.status === "requires_payment") i.status = "canceled";
      return i.status;
    },
    async constructWebhookEvent(_raw, signature) {
      const evt = events.get(signature);
      if (!evt) throw new WebhookSignatureError();
      return evt;
    },
    createRefund: async () => { throw new Error("not used"); },
    listRefunds: async () => [],
    describePaymentMethod: async () => ({ type: "card", brand: "visa", last4: "4242" }),
    ensureCustomer: async (i) => i.existing || `cus_${i.customerId.slice(0, 8)}`,
    createCustomerSession: async () => ({ clientSecret: "cuss_secret" }),
    listSavedCards: async () => [],
    detachPaymentMethod: async () => undefined,
    deleteCustomer: async () => undefined,
  };
  return {
    gw,
    created: () => byId.size,
    amountOf: (id: string) => byId.get(id)!.amount,
    settle: (id: string, status: IntentStatus) => { byId.get(id)!.status = status; },
    /** Register an event; the returned string is the "signature" that verifies it. */
    sign: (evt: WebhookEvent) => { events.set(evt.id, evt); return evt.id; },
  };
}
let container: StartedPostgreSqlContainer;
let pool: Pool;
let transact: Transactor;
let store: CheckoutStore;
let gateway: ReturnType<typeof fakeGateway>;
let svc: CheckoutService;
let shopId: string;
const product: Record<string, string> = {};
/** The ids every test product is filed under. */
const catalogIds = async () => ({
  primaryCategoryId: (await one<{ id: string }>(`SELECT id::text AS id FROM public.category WHERE key='chk-cat'`)).id,
});
const PLAN = "00000000-0000-0000-0000-0000000000d1";
const COURIER_PLAN = "00000000-0000-0000-0000-0000000000c1";
const LIMIT = 1000;
let seq = 0;

const one = async <T>(sql: string, args: unknown[] = []) => (await pool.query(sql, args)).rows[0] as T;
const count = async (sql: string, args: unknown[] = []) => Number((await one<{ n: string }>(`SELECT count(*) AS n FROM (${sql}) q`, args)).n);

/** A fresh shopper with an address in Effy's area (or at `postcode`) and a cart. */
async function shopper(cart: Record<string, number>, postcode = "3121") {
  const tag = `chk-${++seq}`;
  const { id: customerId } = await one<{ id: string }>(
    `INSERT INTO public.customer (cognito_sub, email, given_name, family_name) VALUES ($1, $2, 'Test', 'Shopper') RETURNING id::text AS id`,
    [tag, `${tag}@example.test`],
  );
  const { id: addressId } = await one<{ id: string }>(
    `INSERT INTO public.customer_address (customer_id, recipient_name, phone, line1, city, region, postal_code)
     VALUES ($1, 'Recipient Name', '0412 345 678', '1 Test St', 'Richmond', 'VIC', $2) RETURNING id::text AS id`,
    [customerId, postcode],
  );
  const { id: cartId } = await one<{ id: string }>(`INSERT INTO public.cart (customer_id) VALUES ($1) RETURNING id::text AS id`, [customerId]);
  for (const [name, qty] of Object.entries(cart)) {
    // A line is a variant; each test product has exactly one.
    await pool.query(
      `INSERT INTO public.cart_item (cart_id, product_id, variant_id, quantity)
       SELECT $1, v.product_id, v.id, $3 FROM public.product_variant v WHERE v.product_id = $2`,
      [cartId, product[name], qty],
    );
  }
  return { customerId, addressId, cartId, sub: tag };
}

/** F1's next delivery day for the test warehouse, now. */
const nextDay = async (shops: string[] = [shopId]) => nextDeliveryDay(new Date(), await loadDayInputs(pool, shops, new Date()));

/**
 * What the client showed. A test that does not say otherwise shows exactly what the server would sell it now (as a
 * correct client does): the payable lines, and for Effy the next day kept. `withShown` fills them in.
 */
const SHOWN_AS_SERVED: IntentInput["shownLines"] = Object.freeze([]);
const NEXT_DAY = "next-day";
function withShown(base: CheckoutService): CheckoutService {
  return {
    ...base,
    async createIntent(customerId, i, now) {
      const lines = await store.cartLines(customerId);
      const shownLines = i.shownLines === SHOWN_AS_SERVED ? lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity })) : i.shownLines;
      const deliveryDate = i.deliveryDate === NEXT_DAY ? await nextDay([...new Set(lines.map((l) => l.shopId)), shopId]) : i.deliveryDate;
      return base.createIntent(customerId, { ...i, shownLines, deliveryDate }, now);
    },
  };
}

const input = (addressId: string, over: Partial<IntentInput> = {}): IntentInput => ({
  shownLines: SHOWN_AS_SERVED,
  addressId, billingAddressId: "",
  deliveryType: "effy", deliveryDate: NEXT_DAY, deliveryChoice: "next",
  deliveryInstructions: { handover: null, note: null }, wantsProviderMethodList: false, pointsToUse: 0, shownDeliveryAmount: "", ...over,
});
const courierInput = (addressId: string, over: Partial<IntentInput> = {}): IntentInput =>
  input(addressId, { deliveryType: "courier", deliveryDate: null, deliveryChoice: null, courierAccepted: true, ...over });

/** Give a shopper points, as back-office would. */
const givePoints = (customerId: string, points: number) =>
  transact((tx) => credit(tx, { customerId, points, kind: "staff_credit", reason: "goodwill", author: { kind: "staff", sub: "s" }, now: new Date() }));
const pointsNow = (customerId: string) => usable(pool, customerId, new Date());

const orderRow = (orderId: string) =>
  one<{ status: string; grand: string; items: string; fee: string; handover: string | null; note: string | null }>(
    `SELECT status, grand_total_amount::text AS grand, item_subtotal_amount::text AS items, delivery_fee_amount::text AS fee,
            delivery_handover AS handover, delivery_note AS note FROM public."order" WHERE id = $1`,
    [orderId],
  );
const soldAs = (orderId: string) =>
  one<{ type: string | null; date: string | null; choice: string | null; estimate: string | null }>(
    `SELECT delivery_type AS type, delivery_date::text AS date, delivery_choice AS choice, courier_estimate AS estimate FROM public."order" WHERE id = $1`,
    [orderId],
  );
const stockOf = async (name: string) => (await one<{ n: number }>(`SELECT stock_on_hand AS n FROM public.product_variant WHERE product_id = $1`, [product[name]])).n;
const pay = (orderId: string) => transact((tx) => finalizeSucceeded(tx, orderId));
const refusal = async (p: Promise<unknown>) => {
  const err = await p.then(() => null, (e: unknown) => e);
  expect(err).toBeInstanceOf(DeliveryChoiceError);
  return (err as DeliveryChoiceError).code;
};

d("070 / 133 - checkout, finalisation and the webhook against the real schema", () => {
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:16-alpine").start();
    pool = new Pool({ connectionString: container.getConnectionUri(), max: 24 });
    await pool.query(migrationSql());
    transact = transactorFor(pool);

    await pool.query(`DELETE FROM public.delivery_fee_plan`);
    shopId = (await one<{ id: string }>(`INSERT INTO public.shop (code, name, latitude, longitude) VALUES ('CHK', 'Checkout shop', -37.8136, 144.9631) RETURNING id::text AS id`)).id;
    await pool.query(`INSERT INTO public.category (key, name) VALUES ('chk-cat', 'Checkout category')`);
    for (const [name, price, shopPrice, tracked, onHand] of [
      ["Milk", "4.50", "4.00", false, null],
      ["Scarce", "2.00", "2.00", true, 2],
      ["Last", "3.00", "3.00", true, 1],
    ] as const) {
      product[name] = (await insertTestProduct(pool, { ...(await catalogIds()), shopId, name, price, shopPrice, tracked, onHand })).productId;
    }

    await pool.query(`
      INSERT INTO public.locality (name, state, postcode, latitude, longitude, address_count) VALUES
        ('RICHMOND', 'VIC', '3121', -37.8230, 144.9980, 9000), ('HOBART', 'TAS', '7000', -42.8820, 147.3270, 6000)
        ON CONFLICT DO NOTHING;
      INSERT INTO public.delivery_zone_postcode (postcode, distance_km, distance_source, added_by) VALUES ('3121', 3.40, 'manual', 'test');
      -- $6.00 anywhere, any weight, whatever day.
      INSERT INTO public.delivery_fee_plan (id, name, kind, is_active, rounding_step, floor_amount, cap_amount, created_by)
        VALUES ('${PLAN}', 'Checkout plan', 'effy', true, 0.50, 4.00, 40.00, 'test');
      INSERT INTO public.delivery_distance_band (plan_id, upper_km, add_amount) VALUES ('${PLAN}', NULL, 6.00);
      INSERT INTO public.delivery_weight_band (plan_id, upper_grams, add_amount) VALUES ('${PLAN}', 100000, 0.00);
      -- Courier: $11.50 a parcel up to 5 kg, $15.50 up to 22 kg; parcels of at most 22 kg.
      INSERT INTO public.delivery_fee_plan (id, name, kind, is_active, base_amount, rounding_step, floor_amount, cap_amount, max_parcel_grams, created_by)
        VALUES ('${COURIER_PLAN}', 'Courier plan', 'courier', true, 11.50, 0.50, 11.50, 150.00, 22000, 'test');
      INSERT INTO public.delivery_weight_band (plan_id, upper_grams, add_amount) VALUES ('${COURIER_PLAN}', 5000, 0.00), ('${COURIER_PLAN}', 22000, 4.00);
      INSERT INTO public.delivery_settings (id, pricing_latitude, pricing_longitude, updated_by) VALUES (1, -37.81, 144.96, 'test')
        ON CONFLICT (id) DO NOTHING;
      UPDATE public.delivery_settings SET cutoff_time = '23:59', closed_weekdays = '{}', daily_order_limit = ${LIMIT}, days_ahead = 7,
             courier_offered = true, courier_estimate = 'usually 3-5 business days' WHERE id = 1;
    `);

    store = createCheckoutStore(pool, transact);
  }, 180_000);

  beforeEach(async () => {
    gateway = fakeGateway();
    svc = withShown(createCheckoutService({
      store, gateway: gateway.gw, policy: () => loadCartPolicy(pool), promos: async () => NO_PROMOTIONS,
      quoter: defaultQuoter(pool), publishableKey: "pk_test_x", transact,
    }));
    await pool.query(`UPDATE public.delivery_settings SET daily_order_limit = ${LIMIT}, closed_weekdays = '{}', days_ahead = 7, courier_offered = true WHERE id = 1`);
    await pool.query(`DELETE FROM public.delivery_closed_date`);
    await pool.query(`UPDATE public.shop SET paused_at = NULL, paused_until = NULL`);
    await pool.query(`DELETE FROM public.shop_closed_day`);
    await pool.query(`UPDATE public.product_variant SET stock_on_hand = 2 WHERE product_id = $1`, [product.Scarce]);
    await pool.query(`UPDATE public.product_variant SET stock_on_hand = 1 WHERE product_id = $1`, [product.Last]);
  });

  afterAll(async () => {
    await pool?.end();
    await container?.stop();
  });

  // The intent

  it("charges items plus the delivery fee, computed by the platform, and records the pending order", async () => {
    const s = await shopper({ Milk: 2 });
    const r = await svc.createIntent(s.customerId, input(s.addressId), new Date());

    const o = await orderRow(r.orderId);
    expect(o.status).toBe("pending_payment");
    expect(o.items).toBe("9.00");
    expect(o.fee).toBe("6.00");
    expect(o.grand).toBe("15.00");
    expect(r.grandTotalAmount).toBe("15.00");
    expect(gateway.amountOf((await one<{ i: string }>(`SELECT stripe_payment_intent_id AS i FROM public.payment WHERE order_id = $1`, [r.orderId])).i)).toBe(1500);
    expect(r.billingDetails).toEqual({
      name: "Recipient Name", email: `${s.sub}@example.test`,
      address: { line1: "1 Test St", line2: "", city: "Richmond", state: "VIC", postalCode: "3121", country: "AU" },
    });
    // Omitted, not null, for a web checkout.
    expect(r).not.toHaveProperty("customerSessionSecret");
    expect(r).not.toHaveProperty("customerId");
    // What was sold: Effy, on the next delivery day, kept.
    expect(r.delivery).toEqual({ type: "effy", date: await nextDay(), courierEstimate: null });
    expect(await soldAs(r.orderId)).toEqual({ type: "effy", date: await nextDay(), choice: "next", estimate: null });
  });

  it("a repeated intent for the same basket resolves to the same order and the same payment intent", async () => {
    const s = await shopper({ Milk: 1 });
    const a = await svc.createIntent(s.customerId, input(s.addressId), new Date());
    const b = await svc.createIntent(s.customerId, input(s.addressId), new Date());
    expect(b.orderId).toBe(a.orderId);
    expect(b.clientSecret).toBe(a.clientSecret);
    expect(gateway.created()).toBe(1);
    expect(await count(`SELECT 1 FROM public."order" WHERE customer_id = $1`, [s.customerId])).toBe(1);
  });

  it("a changed basket keeps the order and gets a NEW intent for the new amount", async () => {
    const s = await shopper({ Milk: 1 });
    const a = await svc.createIntent(s.customerId, input(s.addressId), new Date());
    await pool.query(`UPDATE public.cart_item SET quantity = 3 WHERE cart_id = $1`, [s.cartId]);
    const b = await svc.createIntent(s.customerId, input(s.addressId), new Date());
    expect(b.orderId).toBe(a.orderId);
    expect(b.clientSecret).not.toBe(a.clientSecret);
    expect(b.grandTotalAmount).toBe("19.50");
    expect(await count(`SELECT 1 FROM public.order_item WHERE order_id = $1`, [a.orderId])).toBe(1);
  });

  it("an empty cart is refused before anything is written or the provider is called", async () => {
    const s = await shopper({});
    await expect(svc.createIntent(s.customerId, input(s.addressId), new Date())).rejects.toBeInstanceOf(EmptyCartError);
    expect(gateway.created()).toBe(0);
    expect(await count(`SELECT 1 FROM public."order" WHERE customer_id = $1`, [s.customerId])).toBe(0);
  });

  it("a delivery address with no phone a driver can call is refused before anything is written or the provider is called", async () => {
    for (const phone of [null, "", "not a number"]) {
      const s = await shopper({ Milk: 1 });
      await pool.query(`UPDATE public.customer_address SET phone = $2 WHERE id = $1`, [s.addressId, phone]);
      await expect(svc.createIntent(s.customerId, input(s.addressId), new Date())).rejects.toBeInstanceOf(PhoneRequiredError);
      expect(await count(`SELECT 1 FROM public."order" WHERE customer_id = $1`, [s.customerId])).toBe(0);
    }
    expect(gateway.created()).toBe(0);
  });

  it("133: charges the whole basket whatever the shelf holds, and keeps both the customer's price and the warehouse's", async () => {
    const s = await shopper({ Scarce: 5, Milk: 1 });
    const r = await svc.createIntent(s.customerId, input(s.addressId), new Date());
    expect((await orderRow(r.orderId)).items).toBe("14.50"); // 5 × 2.00 + 4.50: the warehouse buys the 3 it lacks
    const milk = await one<{ unit: string; shop: string; cls: string; sold: boolean; label: string | null }>(
      `SELECT oi.unit_price_amount::text AS unit, oi.shop_unit_price_amount::text AS shop, oi.storage_class AS cls,
              -- 098 - the line names the variant it sold, with its label and codes as they were.
              oi.variant_id = v.id AND oi.sku IS NOT DISTINCT FROM v.sku AND oi.variant_code = v.code AS sold,
              oi.variant_label AS label
         FROM public.order_item oi JOIN public.product_variant v ON v.product_id = oi.product_id
        WHERE oi.order_id = $1 AND oi.product_id = $2`,
      [r.orderId, product.Milk],
    );
    expect(milk).toEqual({ unit: "4.50", shop: "4.00", cls: "ambient", sold: true, label: null });
  });

  it("an order whose earlier payment settled is NOT recycled: the next checkout gets its own order", async () => {
    const s = await shopper({ Milk: 1 });
    const first = await svc.createIntent(s.customerId, input(s.addressId), new Date());
    const intentId = (await one<{ i: string }>(`SELECT stripe_payment_intent_id AS i FROM public.payment WHERE order_id = $1`, [first.orderId])).i;
    gateway.settle(intentId, "succeeded"); // paid, and nothing told the platform

    await pool.query(
      `INSERT INTO public.cart_item (cart_id, product_id, variant_id, quantity)
       SELECT $1, v.product_id, v.id, 1 FROM public.product_variant v WHERE v.product_id = $2 ON CONFLICT DO NOTHING`,
      [s.cartId, product.Milk],
    );
    const second = await svc.createIntent(s.customerId, input(s.addressId), new Date());

    expect(second.orderId).not.toBe(first.orderId);
    expect((await orderRow(first.orderId)).status).toBe("paid"); // settled on the way past
    expect((await orderRow(second.orderId)).status).toBe("pending_payment");
  });

  it("delivery instructions are written on every intent - including with nothing - and never on a paid order", async () => {
    const s = await shopper({ Milk: 1 });
    const a = await svc.createIntent(s.customerId, input(s.addressId, { deliveryInstructions: { handover: "leave_at_door", note: "Gate 4" } }), new Date());
    expect(await orderRow(a.orderId)).toMatchObject({ handover: "leave_at_door", note: "Gate 4" });

    await svc.createIntent(s.customerId, input(s.addressId), new Date());
    expect(await orderRow(a.orderId)).toMatchObject({ handover: null, note: null });

    await pay(a.orderId);
    await store.setOrderDeliveryInstructions(a.orderId, "leave_at_door", "too late");
    expect(await orderRow(a.orderId)).toMatchObject({ handover: null, note: null });
  });

  // Recording a payment

  it("a payment is recorded once: fan-out, stock, receipt, notifications, cart - and a second delivery does nothing", async () => {
    const s = await shopper({ Scarce: 1, Milk: 2 });
    const { orderId } = await svc.createIntent(s.customerId, input(s.addressId), new Date());

    const first = await pay(orderId);
    expect(first).toMatchObject({ applied: true, toBuy: false, dayMoved: false, deliveryType: "effy" });
    // Who is told: the fulfilling shop(s) and the customer's token subject, read from the
    // rows this transaction wrote. A redelivery names nobody.
    expect(first.shopIds).toHaveLength(1);
    expect(first.shopIds[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(first.customerSub).toEqual(expect.any(String));
    // Both products here are tracked, so the fulfilling shop's stock screen is told too.
    expect(first.stockShopIds).toEqual(first.shopIds);
    const second = await pay(orderId);
    expect(second.applied).toBe(false);
    expect(second.shopIds).toEqual([]);
    expect(second.customerSub).toBeNull();

    expect((await orderRow(orderId)).status).toBe("paid");
    expect(await stockOf("Scarce")).toBe(1); // 2 − 1, once
    expect(await count(`SELECT 1 FROM public.stock_movement WHERE order_id = $1`, [orderId])).toBe(1); // untracked Milk writes none
    expect(await count(`SELECT 1 FROM public.receipt_dispatch WHERE order_id = $1`, [orderId])).toBe(1);
    expect(await count(`SELECT 1 FROM public.cart_item WHERE cart_id = $1`, [s.cartId])).toBe(0);
    expect((await one<{ s: string }>(`SELECT status AS s FROM public.payment WHERE order_id = $1`, [orderId])).s).toBe("succeeded");

    const sf = await one<{ items: number; cust: string; shop: string }>(
      `SELECT item_count AS items, subtotal_amount::text AS cust, shop_subtotal_amount::text AS shop FROM public.shop_fulfillment WHERE order_id = $1`,
      [orderId],
    );
    // No fee on a warehouse's portion: delivery is priced once, on the order.
    expect(sf).toEqual({ items: 3, cust: "11.00", shop: "10.00" });
    expect((await orderRow(orderId)).fee).toBe("6.00");
  });

  it("two deliveries of one payment racing on separate connections apply once", async () => {
    const s = await shopper({ Scarce: 1 });
    const { orderId } = await svc.createIntent(s.customerId, input(s.addressId), new Date());
    const outs = await Promise.all([pay(orderId), pay(orderId), pay(orderId), pay(orderId)]);
    expect(outs.filter((o) => o.applied)).toHaveLength(1);
    expect(await stockOf("Scarce")).toBe(1);
    expect(await count(`SELECT 1 FROM public.shop_fulfillment WHERE order_id = $1`, [orderId])).toBe(1);
  });

  // 133: stock never blocks a sale

  it("133: more than the shelf is sold, the shelf never goes below zero, and what is to buy is recorded per line", async () => {
    const s = await shopper({ Scarce: 5, Milk: 1 });
    const r = await svc.createIntent(s.customerId, input(s.addressId), new Date());
    const out = await pay(r.orderId);
    expect(out).toMatchObject({ applied: true, toBuy: true });
    expect(await stockOf("Scarce")).toBe(0);
    const lines = await pool.query<{ name: string; to_buy: number | null }>(
      `SELECT product_name AS name, to_buy_quantity AS to_buy FROM public.order_item WHERE order_id = $1 ORDER BY product_name`, [r.orderId]);
    // Untracked Milk is never "to buy": the shelf is not counted.
    expect(lines.rows).toEqual([{ name: "Milk", to_buy: null }, { name: "Scarce", to_buy: 3 }]);
  });

  it("133: two shoppers for the last unit both pay; the second's unit is to buy", async () => {
    const a = await shopper({ Last: 1 });
    const b = await shopper({ Last: 1 });
    const ra = await svc.createIntent(a.customerId, input(a.addressId), new Date());
    const rb = await svc.createIntent(b.customerId, input(b.addressId), new Date());
    const [oa, ob] = await Promise.all([pay(ra.orderId), pay(rb.orderId)]);
    expect([oa.toBuy, ob.toBuy].sort()).toEqual([false, true]);
    expect(await stockOf("Last")).toBe(0);
  });

  it("133: lines that differ from what can be sold are refused before anything is written - a paused warehouse, a size made unavailable", async () => {
    const s = await shopper({ Milk: 2 });
    const shown = (await store.cartLines(s.customerId)).map((l) => ({ variantId: l.variantId, quantity: l.quantity }));
    await pool.query(`UPDATE public.shop SET paused_at = now() - interval '1 minute' WHERE id = $1`, [shopId]);
    try {
      await expect(svc.createIntent(s.customerId, input(s.addressId, { shownLines: shown }), new Date())).rejects.toBeInstanceOf(ItemUnavailableError);
    } finally {
      await pool.query(`UPDATE public.shop SET paused_at = NULL WHERE id = $1`, [shopId]);
    }
    await pool.query(`INSERT INTO public.shop_closed_day (shop_id, day, created_by, created_by_kind) VALUES ($1, $2::date, 'test', 'effy')`, [shopId, melbourneDate(new Date())]);
    await expect(svc.createIntent(s.customerId, input(s.addressId, { shownLines: shown }), new Date())).rejects.toBeInstanceOf(ItemUnavailableError);
    await pool.query(`DELETE FROM public.shop_closed_day`);
    // A stale screen asking for a different quantity is refused too; the current one is sold.
    await expect(svc.createIntent(s.customerId, input(s.addressId, { shownLines: [{ variantId: shown[0]!.variantId, quantity: 3 }] }), new Date()))
      .rejects.toBeInstanceOf(ItemUnavailableError);
    expect(await count(`SELECT 1 FROM public."order" WHERE customer_id = $1`, [s.customerId])).toBe(0);
    expect(gateway.created()).toBe(0);
    await expect(svc.createIntent(s.customerId, input(s.addressId, { shownLines: shown }), new Date())).resolves.toMatchObject({ grandTotalAmount: "15.00" });
  });

  // 133: the delivery day

  it("133: the quote offers the next day, the choosable days to days ahead, and one fee whatever day", async () => {
    const s = await shopper({ Milk: 2 });
    const q = await quoteForCheckout({ store, quoter: defaultQuoter(pool), promos: async () => NO_PROMOTIONS }, s.customerId, s.addressId, new Date());
    const next = (await nextDay())!;
    expect(q.coverage).toBe("effy");
    expect(q.effy!.nextDay).toBe(next);
    expect(q.effy!.choosableDays[0]).toBe(next);
    expect(q.effy!.choosableDays.at(-1)).toBe(addDays(melbourneDate(new Date()), 7));
    expect(q.effy!.fee).toEqual({ lines: [{ kind: "delivery", amount: "6.00" }], totalAmount: "6.00" });
    // The cut-off is sent only while the next day is today.
    expect(q.effy!.cutoffAt === null).toBe(next !== melbourneDate(new Date()));
    expect(JSON.stringify(q)).not.toMatch(/limit|load|shop/i);
  });

  it("133: a chosen later day is sold at the same fee; a closed or out-of-range day is refused, nothing written", async () => {
    const next = (await nextDay())!;
    const later = addDays(next, 3);
    const s = await shopper({ Milk: 2 });
    const r = await svc.createIntent(s.customerId, input(s.addressId, { deliveryDate: later, deliveryChoice: "chosen" }), new Date());
    expect(await soldAs(r.orderId)).toMatchObject({ date: later, choice: "chosen" });
    expect((await orderRow(r.orderId)).fee).toBe("6.00");

    await pool.query(`INSERT INTO public.delivery_closed_date (day, note, created_by) VALUES ($1::date, 'Stocktake', 'test')`, [addDays(next, 4)]);
    const t = await shopper({ Milk: 1 });
    expect(await refusal(svc.createIntent(t.customerId, input(t.addressId, { deliveryDate: addDays(next, 4), deliveryChoice: "chosen" }), new Date()))).toBe("delivery_day_changed");
    expect(await refusal(svc.createIntent(t.customerId, input(t.addressId, { deliveryDate: addDays(melbourneDate(new Date()), 30), deliveryChoice: "chosen" }), new Date()))).toBe("delivery_day_changed");
    // A kept day that is no longer the next day (the cut-off passed while the button was on screen).
    expect(await refusal(svc.createIntent(t.customerId, input(t.addressId, { deliveryDate: addDays(next, -1), deliveryChoice: "next" }), new Date()))).toBe("delivery_day_changed");
    expect(await count(`SELECT 1 FROM public."order" WHERE customer_id = $1`, [t.customerId])).toBe(0);
    expect(gateway.created()).toBe(1);
  });

  it("133: closed weekdays, closed dates and a warehouse's closed day all skip a day for the next-day rule", async () => {
    const today = melbourneDate(new Date());
    const next = (await nextDay())!;
    await pool.query(`INSERT INTO public.delivery_closed_date (day, note, created_by) VALUES ($1::date, NULL, 'test')`, [next]);
    expect(await nextDay()).toBe(addDays(next, 1));
    await pool.query(`INSERT INTO public.shop_closed_day (shop_id, day, created_by, created_by_kind) VALUES ($1, $2::date, 'test', 'effy')`, [shopId, addDays(next, 1)]);
    expect(await nextDay()).toBe(addDays(next, 2));
    const weekday = ((new Date(`${addDays(next, 2)}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
    await pool.query(`UPDATE public.delivery_settings SET closed_weekdays = ARRAY[$1]::smallint[] WHERE id = 1`, [weekday]);
    expect(await nextDay()).toBe(addDays(next, 3));
    expect(today <= next).toBe(true);
  });

  it("133: twenty shoppers for a day with three places - exactly three are sold, the rest refused before the provider is called", async () => {
    await pool.query(`UPDATE public.delivery_settings SET daily_order_limit = 3 WHERE id = 1`);
    // The limit counts every Effy order on the day: earlier tests' orders are moved off it first.
    const next = (await nextDay())!;
    await pool.query(`UPDATE public."order" SET delivery_date = delivery_date + 90 WHERE delivery_date = $1::date`, [next]);
    const shoppers = await Promise.all(Array.from({ length: 20 }, () => shopper({ Milk: 1 })));
    const before = gateway.created();
    const results = await Promise.allSettled(shoppers.map((s) => svc.createIntent(s.customerId, input(s.addressId, { deliveryDate: next }), new Date())));
    const won = results.filter((r) => r.status === "fulfilled");
    expect(won).toHaveLength(3);
    for (const r of results.filter((x): x is PromiseRejectedResult => x.status === "rejected")) {
      expect(r.reason).toBeInstanceOf(DeliveryChoiceError);
      // Either refused under the lock, or - for a request that read the day after it filled - told the day moved.
      expect(["day_full", "delivery_day_changed"]).toContain((r.reason as DeliveryChoiceError).code);
    }
    expect(gateway.created() - before).toBe(3);
    expect(await count(`SELECT 1 FROM public."order" WHERE delivery_date = $1::date AND status = 'pending_payment'`, [next])).toBe(3);
    // The day is full now: the next day moves on.
    expect(await nextDay()).not.toBe(next);
  });

  it("133 SC-002: fifty intents for ten places, twenty times over - exactly ten each time, never more", async () => {
    await pool.query(`UPDATE public.delivery_settings SET daily_order_limit = 10 WHERE id = 1`);
    for (let run = 0; run < 20; run++) {
      // Each run on a fresh day: the day chosen is the next day, emptied first.
      const next = (await nextDay())!;
      await pool.query(`UPDATE public."order" SET delivery_date = delivery_date + 365 WHERE delivery_date = $1::date`, [next]);
      const shoppers = await Promise.all(Array.from({ length: 50 }, () => shopper({ Milk: 1 })));
      const results = await Promise.allSettled(
        shoppers.map((s) => svc.createIntent(s.customerId, input(s.addressId, { deliveryDate: next, deliveryChoice: "chosen" }), new Date())),
      );
      expect(results.filter((r) => r.status === "fulfilled"), `run ${run}`).toHaveLength(10);
      for (const r of results) if (r.status === "rejected") expect((r.reason as DeliveryChoiceError).code).toBe("day_full");
      expect(await count(`SELECT 1 FROM public."order" WHERE delivery_date = $1::date AND status = 'pending_payment'`, [next])).toBe(10);
    }
  }, 300_000);

  it("133: a pending order's own place is not counted against it - repeating the intent at the limit still works", async () => {
    await pool.query(`UPDATE public.delivery_settings SET daily_order_limit = 1 WHERE id = 1`);
    const next = (await nextDay())!;
    await pool.query(`UPDATE public."order" SET delivery_date = delivery_date + 90 WHERE delivery_date = $1::date`, [next]);
    const s = await shopper({ Milk: 1 });
    const a = await svc.createIntent(s.customerId, input(s.addressId, { deliveryDate: next }), new Date());
    const b = await svc.createIntent(s.customerId, input(s.addressId, { deliveryDate: next, deliveryChoice: "chosen" }), new Date());
    expect(b.orderId).toBe(a.orderId);
    // A failed order no longer counts: the day opens again.
    await transact((tx) => finalizeFailed(tx, a.orderId));
    expect(await nextDay()).toBe(next);
  });

  it("133 R3: a payment that lands after its day has passed moves to the next delivery day, and the customer is told", async () => {
    const s = await shopper({ Milk: 1 });
    const r = await svc.createIntent(s.customerId, input(s.addressId), new Date());
    const yesterday = addDays(melbourneDate(new Date()), -1);
    await pool.query(`UPDATE public."order" SET delivery_date = $2::date WHERE id = $1`, [r.orderId, yesterday]);
    const out = await pay(r.orderId);
    expect(out).toMatchObject({ applied: true, dayMoved: true });
    expect((await soldAs(r.orderId)).date).toBe(await nextDay());
    expect(await one(`SELECT from_date::text AS f, actor_kind AS a FROM public.order_delivery_day_change WHERE order_id = $1`, [r.orderId]))
      .toEqual({ f: yesterday, a: "checkout" });
    expect(await count(`SELECT 1 FROM public.notification n JOIN public.order_delivery_day_change c ON c.id::text = n.entity_id WHERE n.type = 'order_delivery_changed' AND c.order_id = $1`, [r.orderId])).toBe(1);
  });

  it("133: a paid order keeps its day whatever is changed afterwards - a closed date added, the limit lowered", async () => {
    const s = await shopper({ Milk: 1 });
    const r = await svc.createIntent(s.customerId, input(s.addressId), new Date());
    await pay(r.orderId);
    const was = (await soldAs(r.orderId)).date!;
    await pool.query(`INSERT INTO public.delivery_closed_date (day, note, created_by) VALUES ($1::date, NULL, 'test')`, [was]);
    await pool.query(`UPDATE public.delivery_settings SET daily_order_limit = 1 WHERE id = 1`);
    expect((await soldAs(r.orderId)).date).toBe(was);
  });

  // 133: courier delivery

  it("133: outside Effy's list a courier reaches it - the estimate, one courier line priced per parcel, nothing to choose", async () => {
    const s = await shopper({ Milk: 2 }, "7000");
    const q = await quoteForCheckout({ store, quoter: defaultQuoter(pool), promos: async () => NO_PROMOTIONS }, s.customerId, s.addressId, new Date());
    expect(q.coverage).toBe("courier");
    expect(q.courier).toEqual({ estimate: "usually 3-5 business days", fee: { lines: [{ kind: "courier", amount: "11.50" }], totalAmount: "11.50" } });
    expect(q).not.toHaveProperty("effy");

    const r = await svc.createIntent(s.customerId, courierInput(s.addressId), new Date());
    expect(r.delivery).toEqual({ type: "courier", date: null, courierEstimate: "usually 3-5 business days" });
    expect(await soldAs(r.orderId)).toEqual({ type: "courier", date: null, choice: null, estimate: "usually 3-5 business days" });
    expect((await orderRow(r.orderId)).fee).toBe("11.50");
  });

  it("133: courier orders are not counted toward the daily limit", async () => {
    await pool.query(`UPDATE public.delivery_settings SET daily_order_limit = 1 WHERE id = 1`);
    const shoppers = await Promise.all(Array.from({ length: 3 }, () => shopper({ Milk: 1 }, "7000")));
    for (const s of shoppers) await expect(svc.createIntent(s.customerId, courierInput(s.addressId), new Date())).resolves.toBeTruthy();
  });

  it("133: a courier order must be accepted; the type the client showed must be the type that applies - refused both ways, nothing written", async () => {
    const c = await shopper({ Milk: 1 }, "7000");
    expect(await refusal(svc.createIntent(c.customerId, courierInput(c.addressId, { courierAccepted: false }), new Date()))).toBe("courier_not_accepted");
    expect(await refusal(svc.createIntent(c.customerId, input(c.addressId), new Date()))).toBe("delivery_type_changed");
    const e = await shopper({ Milk: 1 });
    expect(await refusal(svc.createIntent(e.customerId, courierInput(e.addressId), new Date()))).toBe("delivery_type_changed");
    expect(await count(`SELECT 1 FROM public."order" WHERE customer_id = ANY($1::uuid[])`, [[c.customerId, e.customerId]])).toBe(0);
    expect(gateway.created()).toBe(0);
  });

  it("133: courier off, or no courier plan in force: the address is refused the one way", async () => {
    await pool.query(`UPDATE public.delivery_settings SET courier_offered = false WHERE id = 1`);
    const s = await shopper({ Milk: 1 }, "7000");
    await expect(svc.createIntent(s.customerId, courierInput(s.addressId), new Date())).rejects.toBeInstanceOf(NotServiceableError);
    await pool.query(`UPDATE public.delivery_settings SET courier_offered = true WHERE id = 1`);
    await pool.query(`UPDATE public.delivery_fee_plan SET is_active = false WHERE id = $1`, [COURIER_PLAN]);
    try {
      await expect(svc.createIntent(s.customerId, courierInput(s.addressId), new Date())).rejects.toBeInstanceOf(NotServiceableError);
    } finally {
      await pool.query(`UPDATE public.delivery_fee_plan SET is_active = true WHERE id = $1`, [COURIER_PLAN]);
    }
  });

  it("133: settings that leave no open day refuse with no_delivery_day, nothing written", async () => {
    await pool.query(`UPDATE public.delivery_settings SET closed_weekdays = '{1,2,3,4,5,6}' WHERE id = 1`);
    await pool.query(`UPDATE public.shop SET paused_at = now() + interval '1 minute', paused_until = NULL WHERE id = $1`, [shopId]);
    try {
      const s = await shopper({ Milk: 1 });
      // A pause starting later than now leaves the product on sale today, and closes every later day.
      const q = await quoteForCheckout({ store, quoter: defaultQuoter(pool), promos: async () => NO_PROMOTIONS }, s.customerId, s.addressId, new Date());
      if (q.serviced) return; // Sunday before the cut-off: today is still open - nothing to prove on this run.
      expect(q.refusal).toBe("no_delivery_day");
      expect(await refusal(svc.createIntent(s.customerId, input(s.addressId, { deliveryDate: melbourneDate(new Date()) }), new Date()))).toBe("no_delivery_day");
      expect(await count(`SELECT 1 FROM public."order" WHERE customer_id = $1`, [s.customerId])).toBe(0);
    } finally {
      await pool.query(`UPDATE public.shop SET paused_at = NULL WHERE id = $1`, [shopId]);
    }
  });

  // Confirmation

  it("confirm settles a succeeded payment, is safe to repeat, and records how it was paid", async () => {
    const s = await shopper({ Milk: 1 });
    const { orderId } = await svc.createIntent(s.customerId, input(s.addressId), new Date());
    const intentId = (await one<{ i: string }>(`SELECT stripe_payment_intent_id AS i FROM public.payment WHERE order_id = $1`, [orderId])).i;

    expect(await svc.confirm(scope, s.customerId, orderId)).toEqual({ orderId, paid: false });
    expect((await orderRow(orderId)).status).toBe("pending_payment");

    gateway.settle(intentId, "succeeded");
    expect(await svc.confirm(scope, s.customerId, orderId)).toEqual({ orderId, paid: true });
    expect(await svc.confirm(scope, s.customerId, orderId)).toEqual({ orderId, paid: true });
    expect(await count(`SELECT 1 FROM public.receipt_dispatch WHERE order_id = $1`, [orderId])).toBe(1);
    expect(await one(`SELECT method_type, method_brand, method_last4 FROM public.payment WHERE order_id = $1`, [orderId]))
      .toEqual({ method_type: "card", method_brand: "visa", method_last4: "4242" });
  });

  it("confirm answers not-found for another shopper's order and for a malformed id", async () => {
    const s = await shopper({ Milk: 1 });
    const other = await shopper({});
    const { orderId } = await svc.createIntent(s.customerId, input(s.addressId), new Date());
    await expect(svc.confirm(scope, other.customerId, orderId)).rejects.toBeInstanceOf(OrderNotFoundError);
    await expect(svc.confirm(scope, s.customerId, "not-a-uuid")).rejects.toBeInstanceOf(OrderNotFoundError);
  });

  // The shopper's history and receipt

  it("the receipt reads back what was sold: every statement runs, nothing names a shop, and it is the owner's only", async () => {
    const orders = createOrdersService({ repo: createOrdersRepository(pool), imageAddress: async (k) => (k ? `https://img/${k}` : null) });
    const s = await shopper({ Milk: 2 });
    const stranger = await shopper({});
    await pool.query(`INSERT INTO public.product_media (product_id, storage_key, is_primary) VALUES ($1, 'milk.jpg', true) ON CONFLICT DO NOTHING`, [product.Milk]);
    const r = await svc.createIntent(s.customerId, input(s.addressId, { deliveryInstructions: { handover: null, note: "Gate 4" } }), new Date());
    gateway.settle((await one<{ i: string }>(`SELECT stripe_payment_intent_id AS i FROM public.payment WHERE order_id = $1`, [r.orderId])).i, "succeeded");
    await svc.confirm(scope, s.customerId, r.orderId);

    const o = await orders.get(scope, s.customerId, r.orderId);
    expect(o).toMatchObject({
      id: r.orderId, orderNumber: r.orderNumber, status: "paid", itemSubtotalAmount: "9.00", discountAmount: "0.00", promoCode: null,
      grandTotalAmount: r.grandTotalAmount, currency: "AUD", paymentStatus: "succeeded", stage: "confirmed", cancellable: true,
      deliveryInstructions: { handover: null, note: "Gate 4" }, paymentMethod: { type: "card", brand: "visa", last4: "4242" },
      fulfillments: [{ status: "pending", itemCount: 2, subtotalAmount: "9.00" }],
    });
    expect(o.items).toHaveLength(1);
    expect(o.items[0]).toMatchObject({ productName: "Milk", unitPriceAmount: "4.50", quantity: 2, lineSubtotalAmount: "9.00", imageUrl: "https://img/milk.jpg" });
    expect(o.items[0]!.orderItemId).toMatch(/^[0-9a-f-]{36}$/);
    expect((o.deliveryAddress as { postalCode: string }).postalCode).toBe("3121");
    expect(o.delivery).toEqual({ type: "effy", date: await nextDay(), courierEstimate: null });
    expect(o).not.toHaveProperty("refunds");
    expect(o).not.toHaveProperty("billingAddress");
    expect(JSON.stringify(o)).not.toContain(shopId);

    expect((await orders.list(s.customerId)).map((x) => [x.id, x.itemCount, x.grandTotalAmount])).toEqual([[r.orderId, 2, r.grandTotalAmount]]);
    expect(await orders.list(stranger.customerId)).toEqual([]);
    await expect(orders.get(scope, stranger.customerId, r.orderId)).rejects.toBeInstanceOf(ReceiptNotFoundError);
  });

  // The provider's notifications

  async function pendingWithIntent() {
    const s = await shopper({ Scarce: 1 });
    const { orderId } = await svc.createIntent(s.customerId, input(s.addressId), new Date());
    const intentId = (await one<{ i: string }>(`SELECT stripe_payment_intent_id AS i FROM public.payment WHERE order_id = $1`, [orderId])).i;
    return { ...s, orderId, intentId };
  }
  const recorded = (eventId: string) => count(`SELECT 1 FROM public.stripe_event WHERE event_id = $1`, [eventId]);
  const handlerWith = (t: Transactor, refunds = async () => undefined) =>
    createWebhookHandler({ gateway: gateway.gw, refunds, afterPaid: (sc, o, i) => svc.capturePaymentMethod(sc, o, i), transact: t });

  it("a succeeded notification pays the order, and its redelivery is a duplicate that changes nothing", async () => {
    const p = await pendingWithIntent();
    const sig = gateway.sign({ id: "evt_ok", type: "payment_intent.succeeded", paymentIntentId: p.intentId, intentStatus: "succeeded" });
    const handle = handlerWith(transact);

    expect(await handle(scope, "{}", sig)).toBe("handled");
    expect(await handle(scope, "{}", sig)).toBe("duplicate");
    expect((await orderRow(p.orderId)).status).toBe("paid");
    expect(await stockOf("Scarce")).toBe(1);
    expect(await recorded("evt_ok")).toBe(1);
  });

  it("⚠ a notification whose handling fails records NOTHING, so the provider's retry is processed", async () => {
    const p = await pendingWithIntent();
    const sig = gateway.sign({ id: "evt_flaky", type: "payment_intent.succeeded", paymentIntentId: p.intentId, intentStatus: "succeeded" });

    // The first delivery fails after the work is done and before it commits - a dropped connection.
    let fail = true;
    const flaky: Transactor = (fn) =>
      transact(async (tx) => {
        const out = await fn(tx);
        if (fail) { fail = false; throw new Error("connection lost"); }
        return out;
      });
    const handle = handlerWith(flaky);

    await expect(handle(scope, "{}", sig)).rejects.toThrow("connection lost");
    expect(await recorded("evt_flaky")).toBe(0); // the defect this replaces left a row here
    expect((await orderRow(p.orderId)).status).toBe("pending_payment");
    expect(await stockOf("Scarce")).toBe(2);

    expect(await handle(scope, "{}", sig)).toBe("handled"); // the retry is not discarded
    expect((await orderRow(p.orderId)).status).toBe("paid");
    expect(await stockOf("Scarce")).toBe(1);
    expect(await recorded("evt_flaky")).toBe(1);
  });

  it("the same notification delivered concurrently is applied once", async () => {
    const p = await pendingWithIntent();
    const sig = gateway.sign({ id: "evt_race", type: "payment_intent.succeeded", paymentIntentId: p.intentId, intentStatus: "succeeded" });
    const handle = handlerWith(transact);
    const outs = await Promise.all(Array.from({ length: 6 }, () => handle(scope, "{}", sig)));
    expect(outs.filter((o) => o === "handled")).toHaveLength(1);
    expect(outs.filter((o) => o === "duplicate")).toHaveLength(5);
    expect(await stockOf("Scarce")).toBe(1);
  });

  it("113 FR-006a: a declined card leaves the order awaiting payment, its holds and its cart", async () => {
    const p = await pendingWithIntent();
    const sig = gateway.sign({ id: "evt_fail", type: "payment_intent.payment_failed", paymentIntentId: p.intentId, intentStatus: "failed" });
    expect(await handlerWith(transact)(scope, "{}", sig)).toBe("handled");
    expect((await orderRow(p.orderId)).status).toBe("pending_payment");
    expect(await one(`SELECT status FROM public.payment WHERE order_id = $1`, [p.orderId])).toEqual({ status: "failed" });
    expect(await count(`SELECT 1 FROM public.cart_item WHERE cart_id = $1`, [p.cartId])).toBe(1);
    expect(await stockOf("Scarce")).toBe(2);
  });

  it("113 FR-006a: a retry that succeeds after a decline places the order (the defect: charged, no order)", async () => {
    const p = await pendingWithIntent();
    const handle = handlerWith(transact);
    await handle(scope, "{}", gateway.sign({ id: "evt_decl", type: "payment_intent.payment_failed", paymentIntentId: p.intentId, intentStatus: "failed" }));
    // The next checkout attempt reuses the same order and intent (the payment is still live at the provider).
    const again = await svc.createIntent(p.customerId, input(p.addressId), new Date());
    expect(again.orderId).toBe(p.orderId);
    await handle(scope, "{}", gateway.sign({ id: "evt_retry", type: "payment_intent.succeeded", paymentIntentId: p.intentId, intentStatus: "succeeded" }));
    expect((await orderRow(p.orderId)).status).toBe("paid");
    expect(await count(`SELECT 1 FROM public.refund WHERE order_id = $1`, [p.orderId])).toBe(0);
  });

  it("113 FR-005: a payment that arrives for an abandoned order is refunded in full, once", async () => {
    const p = await pendingWithIntent();
    await pool.query(`UPDATE public."order" SET status = 'abandoned' WHERE id = $1`, [p.orderId]);
    const submitted: string[] = [];
    const handle = createWebhookHandler({
      gateway: gateway.gw, refunds: async () => undefined, afterPaid: async () => undefined, transact,
      submitRefund: async (id) => void submitted.push(id),
    });
    const sig = gateway.sign({ id: "evt_late", type: "payment_intent.succeeded", paymentIntentId: p.intentId, intentStatus: "succeeded" });
    expect(await handle(scope, "{}", sig)).toBe("handled");
    expect((await orderRow(p.orderId)).status).toBe("abandoned");
    const refunds = await pool.query<{ kind: string; reason: string; actor_kind: string; amount: string; status: string }>(
      `SELECT kind, reason, actor_kind, amount::text, status FROM public.refund WHERE order_id = $1`, [p.orderId]);
    expect(refunds.rows).toEqual([{ kind: "unplaced", reason: "order_abandoned", actor_kind: "system", amount: expect.any(String), status: "submitting" }]);
    const paidAmount = (await one<{ a: string }>(`SELECT amount::text AS a FROM public.payment WHERE order_id = $1`, [p.orderId])).a;
    expect(Number(refunds.rows[0]!.amount)).toBe(Number(paidAmount));
    expect(submitted).toHaveLength(1);
    // A second notification for the same payment records nothing more.
    await handle(scope, "{}", gateway.sign({ id: "evt_late_2", type: "payment_intent.succeeded", paymentIntentId: p.intentId, intentStatus: "succeeded" }));
    expect(await count(`SELECT 1 FROM public.refund WHERE order_id = $1`, [p.orderId])).toBe(1);
  });

  // 113 US2: the unpaid-orders clean-up.

  const quietRun = (over: Partial<Parameters<typeof runUnpaidOrders>[0]> = {}) =>
    runUnpaidOrders({ gateway: gateway.gw, transact, q: pool, settlePaid: (id) => svc.settlePaid(id), announceClosed: async () => undefined, ...over });
  const age = (orderId: string, minutes: number) =>
    pool.query(`UPDATE public."order" SET updated_at = now() - ($2 || ' minutes')::interval WHERE id = $1`, [orderId, String(minutes)]);

  it("113: closes an unpaid order past the abandon time - payment cancelled, points back, cart kept", async () => {
    const s = await shopper({ Milk: 2 });
    await givePoints(s.customerId, 1000);
    const r = await svc.createIntent(s.customerId, input(s.addressId, { pointsToUse: 500 }), new Date());
    expect(await pointsNow(s.customerId)).toBe(500);
    await age(r.orderId, 25 * 60);

    const out = await quietRun();
    expect(out.counts.closed).toBeGreaterThanOrEqual(1);
    expect((await orderRow(r.orderId)).status).toBe("abandoned");
    expect(await one(`SELECT status FROM public.payment WHERE order_id = $1`, [r.orderId])).toEqual({ status: "canceled" });
    expect(await pointsNow(s.customerId)).toBe(1000);
    expect(await count(`SELECT 1 FROM public.cart_item WHERE cart_id = $1`, [s.cartId])).toBe(1);
  });

  it("113: leaves an order inside the abandon time, and returning to checkout restarts it (FR-006)", async () => {
    const s = await shopper({ Milk: 1 });
    const r = await svc.createIntent(s.customerId, input(s.addressId), new Date());
    await age(r.orderId, 23 * 60);
    await quietRun();
    expect((await orderRow(r.orderId)).status).toBe("pending_payment");

    await age(r.orderId, 25 * 60);
    await svc.createIntent(s.customerId, input(s.addressId), new Date()); // back at checkout
    await quietRun();
    expect((await orderRow(r.orderId)).status).toBe("pending_payment");
  });

  it("113: reads the abandon time from settings", async () => {
    const s = await shopper({ Milk: 1 });
    const r = await svc.createIntent(s.customerId, input(s.addressId), new Date());
    await age(r.orderId, 90);
    await pool.query(`UPDATE public.housekeeping_settings SET abandon_after_min = 60`);
    try {
      await quietRun();
      expect((await orderRow(r.orderId)).status).toBe("abandoned");
    } finally {
      await pool.query(`UPDATE public.housekeeping_settings SET abandon_after_min = 1440`);
    }
  });

  it("113: a payment being made is left alone, and one that went through is placed", async () => {
    const paying = await pendingWithIntent();
    gateway.settle(paying.intentId, "requires_action");
    const paid = await pendingWithIntent();
    gateway.settle(paid.intentId, "succeeded");
    await age(paying.orderId, 25 * 60);
    await age(paid.orderId, 25 * 60);

    const out = await quietRun();
    expect(out.counts.stillPaying).toBeGreaterThanOrEqual(1);
    expect(out.counts.paidLate).toBeGreaterThanOrEqual(1);
    expect((await orderRow(paying.orderId)).status).toBe("pending_payment");
    expect((await orderRow(paid.orderId)).status).toBe("paid");
  });

  it("113: works through a backlog in batches, never more than one batch a run", async () => {
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      const s = await shopper({ Milk: 1 });
      const r = await svc.createIntent(s.customerId, input(s.addressId), new Date());
      await age(r.orderId, 30 * 60 + i);
      ids.push(r.orderId);
    }
    let stopAfter = 1;
    // Time runs out after the first order: the rest wait for the next run.
    const out = await quietRun({ timeLeft: () => (stopAfter-- > 0 ? 60_000 : 1_000) });
    expect(out.counts.closed).toBe(1);
    const after = await quietRun();
    expect(after.counts.closed).toBeGreaterThanOrEqual(2);
  });

  it("an invalid signature is refused, and an event type the platform does not act on is acknowledged unrecorded", async () => {
    const handle = handlerWith(transact);
    await expect(handle(scope, "{}", "forged")).rejects.toBeInstanceOf(WebhookSignatureError);

    const sig = gateway.sign({ id: "evt_other", type: "charge.updated", paymentIntentId: "" });
    expect(await handle(scope, "{}", sig)).toBe("ignored");
    expect(await recorded("evt_other")).toBe(0);
  });

  it("a refund notification reaches the refund handler inside the transaction, and its failure is retried too", async () => {
    const seen: string[] = [];
    let fail = true;
    const refunds = async (_tx: unknown, evt: WebhookEvent) => {
      if (fail) { fail = false; throw new Error("refund store down"); }
      seen.push(evt.refundId!);
    };
    const handle = createWebhookHandler({ gateway: gateway.gw, refunds, afterPaid: async () => undefined, transact });
    const sig = gateway.sign({ id: "evt_refund", type: "refund.failed", paymentIntentId: "", refundId: "re_1", refundStatus: "failed" });

    await expect(handle(scope, "{}", sig)).rejects.toThrow("refund store down");
    expect(await recorded("evt_refund")).toBe(0);
    expect(await handle(scope, "{}", sig)).toBe("handled");
    expect(await handle(scope, "{}", sig)).toBe("duplicate");
    expect(seen).toEqual(["re_1"]);
  });

  // Points

  it("074 - part-paid with points: the total is unchanged, the card intent is total − points, and paying spends them once (P6)", async () => {
    const s = await shopper({ Milk: 2 }); // 9.00 + 6.00 delivery = 15.00
    await givePoints(s.customerId, 1000);
    const r = await svc.createIntent(s.customerId, input(s.addressId, { pointsToUse: 1000 }), new Date());
    expect(r).toMatchObject({ grandTotalAmount: "15.00", pointsUsed: 1000, pointsAmount: "10.00", cardAmount: "5.00", paidWithPoints: false });
    const intent = (await one<{ i: string }>(`SELECT stripe_payment_intent_id AS i FROM public.payment WHERE order_id = $1`, [r.orderId])).i;
    expect(gateway.amountOf(intent)).toBe(500);
    expect(await pointsNow(s.customerId)).toBe(0); // held

    gateway.settle(intent, "succeeded");
    await svc.confirm({ log: console as never }, s.customerId, r.orderId);
    await svc.confirm({ log: console as never }, s.customerId, r.orderId); // a second settlement changes nothing
    expect(await count(`SELECT 1 FROM public.points_entry WHERE order_id = $1 AND kind = 'spent'`, [r.orderId])).toBe(1);
    expect(await pointsNow(s.customerId)).toBe(0);
    expect((await one<{ a: string }>(`SELECT amount::text AS a FROM public.payment WHERE order_id = $1`, [r.orderId])).a).toBe("5.00");
  });

  it("074 - points-only: no provider call, a `points` payment, a paid order, an empty cart and a queued receipt (P8)", async () => {
    const s = await shopper({ Milk: 2 });
    await givePoints(s.customerId, 2000);
    const r = await svc.createIntent(s.customerId, input(s.addressId, { pointsToUse: 1500 }), new Date());
    expect(r).toMatchObject({ paidWithPoints: true, clientSecret: "", cardAmount: "0.00", pointsAmount: "15.00" });
    expect(gateway.created()).toBe(0);
    expect((await orderRow(r.orderId)).status).toBe("paid");
    expect(await one(`SELECT provider, amount::text AS amount, status FROM public.payment WHERE order_id = $1`, [r.orderId])).toEqual({
      provider: "points", amount: "0.00", status: "succeeded",
    });
    expect(await count(`SELECT 1 FROM public.cart_item WHERE cart_id = $1`, [s.cartId])).toBe(0);
    expect(await count(`SELECT 1 FROM public.receipt_dispatch WHERE order_id = $1`, [r.orderId])).toBe(1);
    expect(await pointsNow(s.customerId)).toBe(500);
  });

  it("074 - switching an attempt to points-only cancels the card intent it had made", async () => {
    const s = await shopper({ Milk: 2 });
    await givePoints(s.customerId, 2000);
    const first = await svc.createIntent(s.customerId, input(s.addressId), new Date());
    const intent = (await one<{ i: string }>(`SELECT stripe_payment_intent_id AS i FROM public.payment WHERE order_id = $1`, [first.orderId])).i;
    const r = await svc.createIntent(s.customerId, input(s.addressId, { pointsToUse: 1500 }), new Date());
    expect(r.orderId).toBe(first.orderId);
    expect(r.paidWithPoints).toBe(true);
    expect((await gateway.gw.retrievePaymentIntent(intent)).status).toBe("canceled");
  });

  it("074 - refuses rather than clamps: too many points, more than the total, a card remainder under 50¢ (P9)", async () => {
    const s = await shopper({ Milk: 2 }); // 15.00
    await givePoints(s.customerId, 1400);
    await expect(svc.createIntent(s.customerId, input(s.addressId, { pointsToUse: 1500 }), new Date())).rejects.toMatchObject({ usable: 1400 });
    await givePoints(s.customerId, 1000);
    await expect(svc.createIntent(s.customerId, input(s.addressId, { pointsToUse: 1600 }), new Date())).rejects.toBeInstanceOf(PointsExceedTotalError);
    await expect(svc.createIntent(s.customerId, input(s.addressId, { pointsToUse: 1470 }), new Date())).rejects.toMatchObject({ maxPoints: 1450 });
    expect(await count(`SELECT 1 FROM public.points_hold WHERE customer_id = $1 AND state = 'held'`, [s.customerId])).toBe(0);
  });

  it("074 - refreshing the same checkout is not refused by its own hold; a second checkout cannot take the same points (P4)", async () => {
    const s = await shopper({ Milk: 2 });
    await givePoints(s.customerId, 1000);
    const a = await svc.createIntent(s.customerId, input(s.addressId, { pointsToUse: 1000 }), new Date());
    const again = await svc.createIntent(s.customerId, input(s.addressId, { pointsToUse: 1000 }), new Date());
    expect(again.orderId).toBe(a.orderId);
    // Another order for the same customer (as a second device would hold).
    const other = (
      await one<{ id: string }>(
        `INSERT INTO public."order" (customer_id, order_number, status, currency, item_subtotal_amount, grand_total_amount, delivery_fee_amount, delivery_address, delivery_type, delivery_date, delivery_choice)
         VALUES ($1, 'EFY-OTHER1', 'pending_payment', 'AUD', 10, 10, 0, '{}'::jsonb, 'effy', current_date + 1, 'next') RETURNING id::text AS id`,
        [s.customerId],
      )
    ).id;
    await expect(store.holdPoints(other, s.customerId, 1, new Date())).rejects.toMatchObject({ usable: 0 });
  });

  it("074 - the late payer: the hold lapsed and the points went elsewhere; the order is paid, the gap recorded, the balance never negative (P7)", async () => {
    const s = await shopper({ Milk: 2 });
    await givePoints(s.customerId, 1000);
    const r = await svc.createIntent(s.customerId, input(s.addressId, { pointsToUse: 1000 }), new Date());
    // The hold lapses, and meanwhile 600 points are debited.
    await pool.query(`UPDATE public.points_hold SET held_until = now() - interval '1 minute' WHERE order_id = $1`, [r.orderId]);
    await transact((tx) => debit(tx, { customerId: s.customerId, points: 600, reason: "correction", author: { kind: "staff", sub: "s" }, now: new Date() }));
    const out = await pay(r.orderId);
    expect(out).toMatchObject({ applied: true, pointsSpent: 400, pointsShortfall: 600 });
    expect((await orderRow(r.orderId)).status).toBe("paid");
    expect((await one<{ a: string }>(`SELECT points_shortfall_amount::text AS a FROM public."order" WHERE id = $1`, [r.orderId])).a).toBe("6.00");
    expect(await pointsNow(s.customerId)).toBe(0);
  });

  it("074 - a failed payment gives the held points back at once", async () => {
    const s = await shopper({ Milk: 2 });
    await givePoints(s.customerId, 1000);
    const r = await svc.createIntent(s.customerId, input(s.addressId, { pointsToUse: 500 }), new Date());
    expect(await pointsNow(s.customerId)).toBe(500);
    await transact((tx) => finalizeFailed(tx, r.orderId));
    expect(await pointsNow(s.customerId)).toBe(1000);
  });
  // One delivery fee per order

  /** A product at any price, in any shop - the basket rules are tested to the cent. */
  async function priced(name: string, price: string, inShop = shopId): Promise<string> {
    product[name] = (await insertTestProduct(pool, { ...(await catalogIds()), shopId: inShop, name, price })).productId;
    return product[name]!;
  }
  const otherShop = async (code: string) =>
    (await one<{ id: string }>(`INSERT INTO public.shop (code, name, latitude, longitude) VALUES ($1, $1, -37.8136, 144.9631) RETURNING id::text AS id`, [code])).id;

  const feeOf = (orderId: string) =>
    one<{ fee: string; lines: { kind: string; amount: string }[]; breakdown: Record<string, unknown> }>(
      `SELECT delivery_fee_amount::text AS fee, delivery_fee_breakdown -> 'lines' AS lines, delivery_fee_breakdown AS breakdown
         FROM public."order" WHERE id = $1`,
      [orderId],
    );
  const noPromo: PromoSource = async () => NO_PROMOTIONS;
  const quoteFor = (s: { customerId: string; addressId: string }, promos: PromoSource = noPromo) =>
    quoteForCheckout({ store, quoter: defaultQuoter(pool), promos }, s.customerId, s.addressId, new Date());

  /** Change the plan's prices for one test. The seeded plan was never activated, so it can be edited. */
  async function withPlan<T>(set: string, run: () => Promise<T>): Promise<T> {
    await pool.query(`UPDATE public.delivery_fee_plan SET ${set} WHERE id = '${PLAN}'`);
    try {
      return await run();
    } finally {
      await pool.query(
        `UPDATE public.delivery_fee_plan SET free_over_amount = NULL, small_order_under_amount = NULL, small_order_fee_amount = NULL,
                base_amount = 0 WHERE id = '${PLAN}'`,
      );
    }
  }

  it("077 - the order keeps how its fee was built, and the intent hands back the lines", async () => {
    const s = await shopper({ Milk: 2 });
    const r = await svc.createIntent(s.customerId, input(s.addressId), new Date());
    expect(r.deliveryFee).toEqual({ lines: [{ kind: "delivery", amount: "6.00" }], totalAmount: "6.00" });
    expect(r.grandTotalAmount).toBe("15.00");

    const o = await feeOf(r.orderId);
    expect(o.fee).toBe("6.00");
    expect(o.lines).toEqual(r.deliveryFee!.lines);
    expect(o.breakdown).toMatchObject({
      v: 2, kind: "effy", plan: { id: PLAN, name: "Checkout plan" },
      inputs: { km: 3.4, grams: 1000, basketCents: 900 },
      parts: { baseCents: 0, distanceCents: 600, distanceBandUpperKm: null, rawCents: 600, deliveryCents: 600, totalCents: 600, freeApplied: false },
    });
    // A warehouse's portion never carries a fee: it has no fee column at all.
    expect(await count(`SELECT 1 FROM information_schema.columns WHERE table_name = 'shop_fulfillment' AND column_name = 'delivery_fee_amount'`)).toBe(0);
  });

  it("077 - a basket from three shops pays ONE fee, the same as from one (P3)", async () => {
    const [b, c] = [await otherShop("CHK-B"), await otherShop("CHK-C")];
    await priced("FromA", "5.00");
    await priced("FromB", "5.00", b);
    await priced("FromC", "5.00", c);
    const three = await shopper({ FromA: 1, FromB: 1, FromC: 1 });
    const one_ = await shopper({ FromA: 3 });
    const r3 = await svc.createIntent(three.customerId, input(three.addressId), new Date());
    const r1 = await svc.createIntent(one_.customerId, input(one_.addressId), new Date());
    expect((await feeOf(r3.orderId)).fee).toBe("6.00");
    expect((await feeOf(r1.orderId)).fee).toBe("6.00");
    expect(r3.grandTotalAmount).toBe(r1.grandTotalAmount);
  });

  it("077 - basket value: free delivery at the amount, a small-order fee under the other, to the cent", async () => {
    await priced("P1999", "19.99");
    await priced("P2000", "20.00");
    await priced("P7999", "79.99");
    await priced("P8000", "80.00");
    await priced("P8500", "85.00");

    await withPlan(`free_over_amount = 80.00, small_order_under_amount = 20.00, small_order_fee_amount = 3.00`, async () => {
      const place = async (name: string, over: Partial<IntentInput> = {}, service: CheckoutService = svc) => {
        const s = await shopper({ [name]: 1 });
        const r = await service.createIntent(s.customerId, input(s.addressId, over), new Date());
        return { s, r, o: await feeOf(r.orderId) };
      };

      // One cent under the small-order amount: delivery plus the fee, each its own line.
      const small = await place("P1999");
      expect(small.o.fee).toBe("9.00");
      expect(small.o.lines).toEqual([{ kind: "delivery", amount: "6.00" }, { kind: "small_order", amount: "3.00" }]);
      expect(small.r.grandTotalAmount).toBe("28.99");
      // Exactly at it: no small-order fee.
      expect((await place("P2000")).o.lines).toEqual([{ kind: "delivery", amount: "6.00" }]);

      // One cent under the free amount: charged, and the quote says how little is missing.
      const near = await place("P7999");
      expect(near.o.fee).toBe("6.00");
      expect((await quoteFor(await shopper({ P7999: 1 }))).freeDeliveryRemainingAmount).toBe("0.01");
      // Exactly at it: free, and the customer is told what was waived.
      const free = await place("P8000");
      expect(free.o.fee).toBe("0.00");
      expect(free.o.lines).toEqual([{ kind: "delivery", amount: "6.00" }, { kind: "free_delivery", amount: "-6.00" }]);
      expect(free.r.grandTotalAmount).toBe("80.00");
      expect((await quoteFor(await shopper({ P8000: 1 }))).freeDeliveryRemainingAmount).toBeNull();

      // A promotion counts: $85 less $10 is a $75 basket, which is not free - in the quote and the charge alike.
      const tenOff: PromoSource = async () => flatPricing(1000);
      const discounted = await shopper({ P8500: 1 });
      const q = await quoteFor(discounted, tenOff);
      expect(q.effy!.fee).toEqual({ lines: [{ kind: "delivery", amount: "6.00" }], totalAmount: "6.00" });
      expect(q.freeDeliveryRemainingAmount).toBe("5.00");

      // Points do not count: an $80 basket half-paid with points is still an $80 basket.
      const withPoints = await shopper({ P8000: 1 });
      await givePoints(withPoints.customerId, 4000);
      const paid = await svc.createIntent(withPoints.customerId, input(withPoints.addressId, { pointsToUse: 4000 }), new Date());
      expect((await feeOf(paid.orderId)).fee).toBe("0.00");
      expect(paid).toMatchObject({ grandTotalAmount: "80.00", pointsAmount: "40.00", cardAmount: "40.00" });
    });
  });

  it("077 - a delivery total the client is not showing is refused, and nothing at all is written (P13)", async () => {
    // A shopper with nothing yet: a stale amount creates no order.
    const fresh = await shopper({ Milk: 2 });
    await expect(svc.createIntent(fresh.customerId, input(fresh.addressId, { shownDeliveryAmount: "7.00" }), new Date()))
      .rejects.toBeInstanceOf(DeliveryFeeChangedError);
    expect(await count(`SELECT 1 FROM public."order" WHERE customer_id = $1`, [fresh.customerId])).toBe(0);
    expect(gateway.created()).toBe(0);

    // A shopper mid-checkout, with points held at the price they were shown.
    const s = await shopper({ Milk: 2 });
    await givePoints(s.customerId, 300);
    const shown = input(s.addressId, { pointsToUse: 300, shownDeliveryAmount: "6.00" });
    const r = await svc.createIntent(s.customerId, shown, new Date());
    expect(r.deliveryFee!.totalAmount).toBe("6.00");

    const snapshot = async () => ({
      order: await one(`SELECT row_to_json(o)::text AS j FROM public."order" o WHERE id = $1`, [r.orderId]),
      hold: await one(`SELECT row_to_json(h)::text AS j FROM public.points_hold h WHERE order_id = $1`, [r.orderId]),
      payment: await one(`SELECT row_to_json(p)::text AS j FROM public.payment p WHERE order_id = $1`, [r.orderId]),
    });
    const was = await snapshot();
    const intents = gateway.created();

    // The business raises the base while the pay button is on screen.
    await withPlan(`base_amount = 2.00`, async () => {
      const err = await svc.createIntent(s.customerId, shown, new Date()).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(DeliveryFeeChangedError);
      expect(err).toMatchObject({ shownCents: 600, nowCents: 800 });
      expect(await snapshot()).toEqual(was);
      expect(gateway.created()).toBe(intents);

      // Shown the new total, the shopper pays it.
      const again = await svc.createIntent(s.customerId, { ...shown, shownDeliveryAmount: "8.00" }, new Date());
      expect(again.orderId).toBe(r.orderId);
      expect(again.deliveryFee!.totalAmount).toBe("8.00");
    });

    // A client built before 077 says nothing about what it shows, and is priced without the check.
    const old = await shopper({ Milk: 1 });
    await expect(svc.createIntent(old.customerId, input(old.addressId), new Date())).resolves.toMatchObject({ grandTotalAmount: "10.50" });
  });

  it("077 - a placed order's fee never moves: a new plan, a corrected distance, a postcode removed (P14)", async () => {
    const orders = createOrdersService({ repo: createOrdersRepository(pool), imageAddress: async () => null });
    const s = await shopper({ Milk: 2 });
    const r = await svc.createIntent(s.customerId, input(s.addressId), new Date());
    await pay(r.orderId);

    const view = async () => {
      const o = await orders.get(scope, s.customerId, r.orderId);
      return {
        row: await one(`SELECT delivery_fee_amount::text AS fee, grand_total_amount::text AS grand, delivery_fee_breakdown::text AS b FROM public."order" WHERE id = $1`, [r.orderId]),
        customer: { deliveryFeeAmount: o.deliveryFeeAmount, deliveryFee: o.deliveryFee, grandTotalAmount: o.grandTotalAmount },
      };
    };
    const was = await view();
    expect(was.customer).toEqual({
      deliveryFeeAmount: "6.00", grandTotalAmount: "15.00",
      deliveryFee: { lines: [{ kind: "delivery", amount: "6.00" }], totalAmount: "6.00" },
    });
    // What the customer is sent is the lines and nothing else of how the fee was built.
    expect(JSON.stringify(await orders.get(scope, s.customerId, r.orderId))).not.toMatch(/"km"|"plan"|"grams"|"basketCents"|"parts"|"inputs"/);

    const DEAR = "00000000-0000-0000-0000-0000000000d7";
    try {
      // A dearer plan goes live, through the one function that makes a plan live.
      await pool.query(`
        INSERT INTO public.delivery_fee_plan (id, name, kind, base_amount, rounding_step, floor_amount, cap_amount, created_by)
          VALUES ('${DEAR}', 'Dearer plan', 'effy', 20.00, 0.50, 4.00, 90.00, 'test');
        INSERT INTO public.delivery_distance_band (plan_id, upper_km, add_amount) VALUES ('${DEAR}', NULL, 10.00);
        INSERT INTO public.delivery_weight_band (plan_id, upper_grams, add_amount) VALUES ('${DEAR}', 100000, 0.00);
        SELECT public.delivery_plan_activate('${DEAR}', 'test', false);`);
      expect(await view()).toEqual(was);
      // The next shopper pays the new price - the plan really did change.
      const next = await shopper({ Milk: 2 });
      expect((await svc.createIntent(next.customerId, input(next.addressId), new Date())).deliveryFee!.totalAmount).toBe("30.00");

      await pool.query(`UPDATE public.delivery_zone_postcode SET distance_km = 77 WHERE postcode = '3121'`);
      expect(await view()).toEqual(was);

      await pool.query(`DELETE FROM public.delivery_zone_postcode WHERE postcode = '3121'`);
      expect(await view()).toEqual(was);
    } finally {
      await pool.query(`
        INSERT INTO public.delivery_zone_postcode (postcode, distance_km, distance_source, added_by)
          VALUES ('3121', 3.40, 'manual', 'test')
          ON CONFLICT (postcode) DO UPDATE SET distance_km = 3.40;
        UPDATE public.delivery_fee_plan SET is_active = false WHERE id = '${DEAR}';
        UPDATE public.delivery_fee_plan SET is_active = true WHERE id = '${PLAN}';`);
    }
  });
  it("094 - the cart's promotions are the charge's: lines, records, a held use confirmed by payment, a paid-share refund, and a changed promotion refused", async () => {
    const cartSvc = createCartService({ repo: createCartRepository(pool, transact), policy: () => loadCartPolicy(pool), imageAddress: async () => null, promotions: promotionPort(pool) });
    const promos: PromoSource = async (i) =>
      pricePromotionsFor(pool, {
        customerId: i.customerId, enteredCodeId: await cartSvc.enteredCodeFor(i.customerId),
        lines: i.lines.map((l) => ({ variantId: l.variantId, productId: l.productId, unitCents: l.unitCents, quantity: l.quantity })),
        deliveryType: i.deliveryType, deliveryFeeCents: i.deliveryFeeCents, now: i.now, excludeOrderId: i.excludeOrderId ?? null,
      });
    const real = withShown(createCheckoutService({ store, gateway: gateway.gw, policy: () => loadCartPolicy(pool), promos, quoter: defaultQuoter(pool), publishableKey: "pk_test_x", transact }));
    const code = `TENPC${++seq}`;
    const promo = await one<{ id: string }>(
      `INSERT INTO public.promotion (name, kind, trigger, value_type, percent_off, applies_to, published_at, headline, created_by)
       VALUES ('Ten', 'cart', 'code', 'percent', 10, 'cart', now() - interval '1 minute', '10% off', 'seed') RETURNING id::text AS id`,
    );
    await pool.query(`INSERT INTO public.promotion_code (promotion_id, code) VALUES ($1, $2)`, [promo.id, code]);

    const s = await shopper({ Milk: 3 });
    const cart = await cartSvc.applyPromo(s.customerId, code.toLowerCase());
    expect(Number(cart.discountAmount)).toBeGreaterThan(0);
    const r = await real.createIntent(s.customerId, input(s.addressId, { expectedDiscount: cart.discountAmount }), new Date());

    // The cart's discount is exactly the order's, on its lines and in its record.
    const o = await one<{ discount: string; lines: string; recorded: string; use: string }>(
      `SELECT o.discount_amount::text AS discount,
              (SELECT sum(discount_amount)::text FROM public.order_item WHERE order_id = o.id) AS lines,
              (SELECT goods_amount::text FROM public.order_promotion WHERE order_id = o.id) AS recorded,
              (SELECT status FROM public.promotion_use WHERE order_id = o.id) AS use
         FROM public."order" o WHERE o.id = $1`,
      [r.orderId],
    );
    expect(o).toEqual({ discount: cart.discountAmount, lines: cart.discountAmount, recorded: cart.discountAmount, use: "held" });

    // A client built before 094 sends no total and is priced without the check - same order, re-held.
    await expect(real.createIntent(s.customerId, input(s.addressId), new Date())).resolves.toMatchObject({ orderId: r.orderId });

    // Payment confirms the use; a refund of one unit returns what was paid for it, not its shelf price.
    await pay(r.orderId);
    expect((await one<{ status: string }>(`SELECT status FROM public.promotion_use WHERE order_id = $1`, [r.orderId])).status).toBe("confirmed");
    const item = await one<{ id: string; unit: string; disc: string }>(
      `SELECT id::text, unit_price_amount::text AS unit, discount_amount::text AS disc FROM public.order_item WHERE order_id = $1`, [r.orderId],
    );
    const priced = await createRefundRepository(pool, transact).priceLines(r.orderId, [{ orderItemId: item.id, quantity: 3 }]);
    expect(priced.totalCents).toBe(Math.round(Number(item.unit) * 300 - Number(item.disc) * 100));

    // A promotion that ends between the cart and the pay button is refused, nothing charged.
    const t = await shopper({ Milk: 3 });
    const tCart = await cartSvc.applyPromo(t.customerId, code);
    await pool.query(`UPDATE public.promotion SET ended_at = now() - interval '1 second' WHERE id = $1`, [promo.id]);
    await expect(real.createIntent(t.customerId, input(t.addressId, { expectedDiscount: tCart.discountAmount }), new Date())).rejects.toBeInstanceOf(PromotionsChangedRefusal);
  });
});

