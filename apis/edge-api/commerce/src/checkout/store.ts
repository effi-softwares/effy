// What the charge is computed from and the pending order it is recorded against. Payment
// finalisation lives in `@effy/edge-shared/payments`.
import {
  formatCents, parseCents, pooled, variantPurchasableSql, withTransaction, type Queryable, type Transactor,
} from "@effy/edge-shared";
import { variantLabelSql } from "@effy/edge-shared/catalog";
import { loadDaySettings, lockDeliveryDay } from "@effy/edge-shared/delivery";
import type { PaymentMethodSummary } from "@effy/edge-shared/payments";
import { holdUses, PROMOTION_HOLD_MIN } from "@effy/edge-shared/promotions";
import { isReviewCustomer } from "@effy/edge-shared/review";
import { hold as holdLedgerPoints, loadSettings as loadPointsSettings, usable as usablePoints } from "@effy/edge-shared/points";
import { randomBytes } from "node:crypto";

import type { Pricing } from "../promotions/pricing";

export interface CheckoutLine {
  productId: string;
  variantId: string;
  /** Its current label, snapshotted onto the order line; null with no options. */
  variantLabel: string | null;
  /** Snapshotted for the picker. */
  sku: string | null;
  gtin: string | null;
  shopId: string;
  name: string;
  unitCents: number;
  /** What will be charged: the cart's quantity. Never capped at the shelf (133: the warehouse buys what it lacks). */
  quantity: number;
  /** The variant's per-unit weight. */
  weightGrams: number;
  /** frozen | chilled | ambient, snapshotted so a driver is told what was sold. */
  storageClass: string;
  /** What the shop is owed per unit. */
  shopUnitCents: number;
}

/** What the order is sold, written on the pending order at every payment attempt. */
export interface SoldDelivery {
  type: "effy" | "courier";
  /** Effy: the delivery day (yyyy-mm-dd, Effy's clock); null for courier. */
  date: string | null;
  /** Effy: kept the next day, or chose one; null for courier. */
  choice: "next" | "chosen" | null;
  /** Courier: the estimate as shown; null for Effy. */
  courierEstimate: string | null;
}

/** The day reached its order limit under its lock. Nothing was written. */
export class DayFullError extends Error {
  constructor(readonly date: string) {
    super(`checkout: delivery day ${date} is full`);
  }
}

export interface OrderAmounts {
  itemSubtotalCents: number;
  /** One fee for the order, small-order fee included. */
  deliveryFeeCents: number;
  /** Stored with the amount and never recomputed, so the receipt explains itself after plan changes. */
  deliveryFeeBreakdown: unknown;
  discountCents: number;
  /** Denormalised so the receipt can still name it. */
  promoCode: string | null;
  grandTotalCents: number;
  currency: string;
  /** Points do not reduce grandTotalCents; 0 when none. */
  pointsUsed: number;
  /** Snapshotted; null when no points are used. */
  pointsCentsPerPoint: number | null;
  pointsValueCents: number;
  /** 129: placed by a store review customer - written once, on the order's first row. */
  review?: boolean;
}

export interface PaymentProfile {
  providerCustomerId: string | null;
  email: string;
  name: string;
}

interface LineRow {
  product_id: string;
  variant_id: string;
  variant_label: string | null;
  sku: string | null;
  gtin: string | null;
  shop_id: string;
  name: string;
  unit_price_amount: string;
  shop_unit_price_amount: string;
  quantity: number;
  weight_grams: number;
  storage_class: string;
}

/** `EFY-` + six characters with no look-alikes (no I, L, O, U). */
export function generateOrderNumber(): string {
  const alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
  return `EFY-${[...randomBytes(6)].map((b) => alphabet[b % alphabet.length]).join("")}`;
}

export interface CheckoutStore {
  cartLines(customerId: string): Promise<CheckoutLine[]>;
  addressSnapshot(customerId: string, addressId: string): Promise<Record<string, unknown> | null>;
  paymentProfile(customerId: string): Promise<PaymentProfile>;
  setProviderCustomerId(customerId: string, providerCustomerId: string): Promise<void>;
  upsertPendingOrder(
    customerId: string, amounts: OrderAmounts, address: Record<string, unknown>, lines: readonly CheckoutLine[], reusePending: boolean,
  ): Promise<{ orderId: string; orderNumber: string }>;
  setOrderBilling(orderId: string, billing: Record<string, unknown> | null): Promise<void>;
  setOrderDeliveryInstructions(orderId: string, handover: string | null, note: string | null): Promise<void>;
  /**
   * Writes what was sold on the pending order. An Effy day is counted under its lock first (`lockDay`): at the limit it
   * throws `DayFullError` and writes nothing. A review order (129) is not counted.
   */
  sellDelivery(orderId: string, sold: SoldDelivery, opts: { lockDay: boolean }): Promise<void>;
  upsertPayment(orderId: string, intentId: string, amountCents: number, status: string): Promise<void>;
  pointsFor(customerId: string, now: Date): Promise<{ usable: number; centsPerPoint: number }>;
  /** 0 releases any earlier hold. Throws InsufficientPointsError. */
  holdPoints(orderId: string, customerId: string, points: number, now: Date): Promise<void>;
  /** A points-only order's payment row: provider `points`, nothing charged. */
  placePointsOnly(orderId: string): Promise<void>;
  orderIntentForCustomer(customerId: string, orderId: string): Promise<string | null>;
  pendingOrderIntent(customerId: string): Promise<{ orderId: string; intentId: string } | null>;
  /**
   * Writes the promotion records and holds their uses in one transaction; throws `PromotionsChangedError`. 129: a review
   * order (`holdUses: false`) records them and holds no use - it never uses up a promotion's limited uses.
   */
  recordPromotions(orderId: string, customerId: string, priced: Pricing, now: Date, opts?: { holdUses?: boolean }): Promise<void>;
  /** 129: whether this customer is a marked store review account. */
  isReviewCustomer(customerId: string): Promise<boolean>;
  savePaymentMethod(orderId: string, m: PaymentMethodSummary): Promise<void>;
}

/** Takes the caller's connection: the webhook runs it in a transaction. */
export async function findOrderByIntent(q: Queryable, intentId: string): Promise<string | null> {
  return (
    (await q.query<{ order_id: string }>(`SELECT order_id::text AS order_id FROM public.payment WHERE stripe_payment_intent_id = $1`, [intentId]))
      .rows[0]?.order_id ?? null
  );
}

export function createCheckoutStore(db: Queryable = pooled, transact: Transactor = withTransaction): CheckoutStore {
  return {
    /** Payable lines: on sale now (the product, the size, its warehouse selling). The shelf count is never read (133). */
    async cartLines(customerId) {
      const rows = (
        await db.query<LineRow>(
          `
SELECT ci.product_id::text AS product_id,
       ci.variant_id::text AS variant_id,
       ${variantLabelSql("v")} AS variant_label,
       v.sku               AS sku,
       v.gtin              AS gtin,
       p.shop_id::text     AS shop_id,
       p.name              AS name,
       -- The VARIANT's prices. price_amount is what the CUSTOMER pays and is what is charged
       -- ; the shop's own price rides beside it.
       v.price_amount::text AS unit_price_amount,
       v.shop_price_amount::text AS shop_unit_price_amount,
       ci.quantity         AS quantity,
       v.weight_grams      AS weight_grams,
       p.storage           AS storage_class
FROM public.cart c
JOIN public.cart_item ci ON ci.cart_id = c.id
JOIN public.product p ON p.id = ci.product_id
JOIN public.product_variant v ON v.id = ci.variant_id
WHERE c.customer_id = $1 AND ${variantPurchasableSql("p", "v")}
ORDER BY ci.added_at ASC`,
          [customerId],
        )
      ).rows;
      return rows.map((r) => ({
        productId: r.product_id, variantId: r.variant_id, variantLabel: r.variant_label, sku: r.sku, gtin: r.gtin,
        shopId: r.shop_id, name: r.name,
        unitCents: parseCents(r.unit_price_amount), shopUnitCents: parseCents(r.shop_unit_price_amount),
        quantity: r.quantity,
        weightGrams: r.weight_grams, storageClass: r.storage_class,
      }));
    },

    /** Scoped to its owner; null if absent. */
    async addressSnapshot(customerId, addressId) {
      return (
        (
          await db.query<{ snap: Record<string, unknown> }>(
            `
SELECT jsonb_build_object(
    'recipientName', recipient_name, 'phone', phone, 'line1', line1, 'line2', line2,
    'city', city, 'region', region, 'postalCode', postal_code, 'country', country
) AS snap
FROM public.customer_address WHERE id = $1 AND customer_id = $2`,
            [addressId, customerId],
          )
        ).rows[0]?.snap ?? null
      );
    },

    /** Email and name come from the platform record, never a token or request: the provider prints them. */
    async paymentProfile(customerId) {
      const row = (
        await db.query<{ provider: string; email: string; name: string }>(
          `
SELECT COALESCE(stripe_customer_id, '') AS provider,
       COALESCE(email::text, '') AS email,
       COALESCE(NULLIF(TRIM(CONCAT_WS(' ', given_name, family_name)), ''), '') AS name
FROM public.customer WHERE id = $1`,
          [customerId],
        )
      ).rows[0];
      return { providerCustomerId: row?.provider ? row.provider : null, email: row?.email ?? "", name: row?.name ?? "" };
    },

    /** First-wins: a retried intent cannot overwrite the reference. */
    async setProviderCustomerId(customerId, providerCustomerId) {
      await db.query(
        `UPDATE public.customer SET stripe_customer_id = $2, updated_at = now()
		 WHERE id = $1 AND stripe_customer_id IS NULL`,
        [customerId, providerCustomerId],
      );
    },

    /**
     * Locates or creates the pending order and replaces its lines: the snapshot that fixes the charge.
     * Whether to reuse an existing pending order is the service's call (only the provider knows).
     */
    upsertPendingOrder: (customerId, a, address, lines, reusePending) =>
      transact(async (tx) => {
        let existing: { id: string; order_number: string } | undefined;
        if (reusePending) {
          // A customer can hold several pending orders, hence the order by; for UPDATE serialises two
          // concurrent checkouts so one basket does not overwrite another.
          existing = (
            await tx.query<{ id: string; order_number: string }>(
              `
SELECT id::text AS id, order_number FROM public."order"
WHERE customer_id = $1 AND status = 'pending_payment'
ORDER BY created_at DESC
LIMIT 1
FOR UPDATE`,
              [customerId],
            )
          ).rows[0];
        }

        let orderId: string;
        let orderNumber: string;
        if (!existing) {
          orderNumber = generateOrderNumber();
          orderId = (
            await tx.query<{ id: string }>(
              `
INSERT INTO public."order"
    (customer_id, order_number, status, currency, item_subtotal_amount,
     discount_amount, promo_code, grand_total_amount, delivery_address, delivery_fee_amount,
     points_used, points_cents_per_point, points_value_amount, delivery_fee_breakdown, review)
VALUES ($1, $2, 'pending_payment', $3, $4::numeric,
        $7::numeric, $8, $5::numeric, $6::jsonb, $9::numeric,
        $10, $11, $12::numeric, $13::jsonb, CASE WHEN $14 THEN 'order' END)
RETURNING id::text AS id`,
              [
                customerId, orderNumber, a.currency, formatCents(a.itemSubtotalCents), formatCents(a.grandTotalCents),
                JSON.stringify(address), formatCents(a.discountCents), a.promoCode, formatCents(a.deliveryFeeCents),
                a.pointsUsed, a.pointsCentsPerPoint, formatCents(a.pointsValueCents), JSON.stringify(a.deliveryFeeBreakdown),
                a.review === true,
              ],
            )
          ).rows[0]!.id;
        } else {
          orderId = existing.id;
          orderNumber = existing.order_number;
          await tx.query(
            `
UPDATE public."order" SET item_subtotal_amount=$2::numeric,
    grand_total_amount=$3::numeric, delivery_address=$4::jsonb,
    discount_amount=$5::numeric, promo_code=$6,
    delivery_fee_amount=$7::numeric,
    points_used=$8, points_cents_per_point=$9, points_value_amount=$10::numeric,
    delivery_fee_breakdown=$11::jsonb,
    updated_at=now() WHERE id=$1`,
            [
              orderId, formatCents(a.itemSubtotalCents), formatCents(a.grandTotalCents), JSON.stringify(address),
              formatCents(a.discountCents), a.promoCode, formatCents(a.deliveryFeeCents),
              a.pointsUsed, a.pointsCentsPerPoint, formatCents(a.pointsValueCents), JSON.stringify(a.deliveryFeeBreakdown),
            ],
          );
          await tx.query(`DELETE FROM public.order_item WHERE order_id = $1`, [orderId]);
        }

        for (const l of lines) {
          // Both prices are fixed at placement: what the customer is charged and what the shop is owed.
          await tx.query(
            `
INSERT INTO public.order_item
    (order_id, product_id, shop_id, product_name, unit_price_amount, quantity, line_subtotal_amount,
     storage_class, shop_unit_price_amount, shop_line_subtotal_amount, gst_status,
     variant_id, variant_label, sku, gtin, variant_code)
VALUES ($1, $2, $3, $4, $5::numeric, $6, $7::numeric, $8, $9::numeric, $10::numeric,
        -- The product's GST status as it is NOW, frozen on the line: a later change to the
        -- product never alters what this order's tax invoice says.
        (SELECT p.gst_status FROM public.product p WHERE p.id = $2),
        -- The variant, and its label and codes AS SOLD (snapshots, like the name and price).
        $11, $12, $13, $14,
        -- Effy's code for the variant (never changes, but kept beside its siblings).
        (SELECT v.code FROM public.product_variant v WHERE v.id = $11))`,
            [
              orderId, l.productId, l.shopId, l.name, formatCents(l.unitCents), l.quantity, formatCents(l.unitCents * l.quantity),
              l.storageClass, formatCents(l.shopUnitCents), formatCents(l.shopUnitCents * l.quantity),
              l.variantId, l.variantLabel, l.sku, l.gtin,
            ],
          );
        }
        return { orderId, orderNumber };
      }),

    /** null means billing is the same as shipping. */
    async setOrderBilling(orderId, billing) {
      await db.query(`UPDATE public."order" SET billing_address = $2::jsonb, updated_at = now() WHERE id = $1`, [
        orderId,
        billing === null ? null : JSON.stringify(billing),
      ]);
    },

    /** Only a pending order is written: once paid, the instructions cannot change. */
    async setOrderDeliveryInstructions(orderId, handover, note) {
      await db.query(
        `UPDATE public."order" SET delivery_handover = $2, delivery_note = $3, updated_at = now()
		  WHERE id = $1 AND status = 'pending_payment'`,
        [orderId, handover, note],
      );
    },

    /**
     * The last moment the server can refuse before money moves (the client confirms payment directly). The day's lock
     * serialises every checkout for that day, so the last place goes to one customer; the count excludes this order.
     */
    sellDelivery: (orderId, sold, opts) =>
      transact(async (tx) => {
        if (sold.type === "effy" && sold.date !== null && opts.lockDay) {
          const limit = (await loadDaySettings(tx)).dailyOrderLimit;
          const load = await lockDeliveryDay(tx, sold.date, orderId);
          if (load >= limit) throw new DayFullError(sold.date);
        }
        await tx.query(
          `
UPDATE public."order"
   -- Rewritten on every payment attempt (the address, and with it the answer, may have changed). Once paid, only
   -- changeDeliveryDay (staff, or a late payment) moves the day.
   SET delivery_type = $2, delivery_date = $3::date, delivery_choice = $4, courier_estimate = $5, updated_at = now()
WHERE id = $1`,
          [orderId, sold.type, sold.date, sold.choice, sold.courierEstimate],
        );
      }),

    async upsertPayment(orderId, intentId, amountCents, status) {
      await db.query(
        `
INSERT INTO public.payment (order_id, provider, stripe_payment_intent_id, amount, currency, status)
VALUES ($1, 'stripe', $2, $3::numeric, 'AUD', $4)
ON CONFLICT (order_id) DO UPDATE SET stripe_payment_intent_id = EXCLUDED.stripe_payment_intent_id,
    amount = EXCLUDED.amount, status = EXCLUDED.status, updated_at = now()`,
        [orderId, intentId, formatCents(amountCents), status],
      );
    },

    async pointsFor(customerId, now) {
      const [u, settings] = await Promise.all([usablePoints(db, customerId, now), loadPointsSettings(db)]);
      return { usable: Math.max(0, u), centsPerPoint: settings.centsPerPoint };
    },

    holdPoints: (orderId, customerId, points, now) =>
      transact(async (tx) => {
        await holdLedgerPoints(tx, { customerId, orderId, points, now });
      }),

    /** No intent and nothing charged; the row gives refunds a payment record to find. */
    async placePointsOnly(orderId) {
      await db.query(
        `
INSERT INTO public.payment (order_id, provider, stripe_payment_intent_id, amount, currency, status)
VALUES ($1, 'points', NULL, 0, 'AUD', 'requires_payment')
ON CONFLICT (order_id) DO UPDATE SET provider = 'points', stripe_payment_intent_id = NULL, amount = 0,
    status = 'requires_payment', updated_at = now()`,
        [orderId],
      );
    },

    /** Scoped to the owner; null for another shopper's order. */
    async orderIntentForCustomer(customerId, orderId) {
      return (
        (
          await db.query<{ intent: string }>(
            `
SELECT pay.stripe_payment_intent_id AS intent
FROM public."order" o JOIN public.payment pay ON pay.order_id = o.id
WHERE o.id = $1 AND o.customer_id = $2 AND pay.stripe_payment_intent_id IS NOT NULL`,
            [orderId, customerId],
          )
        ).rows[0]?.intent ?? null
      );
    },

    /** null when there is none, or it never reached an intent. */
    isReviewCustomer: (customerId) => isReviewCustomer(db, customerId),

    recordPromotions: (orderId, customerId, priced, now, opts) =>
      transact(async (tx) => {
        const o = priced.outcome;
        await tx.query(`UPDATE public."order" SET delivery_discount_amount = $2::numeric, updated_at = now() WHERE id = $1`, [
          orderId,
          formatCents(o.deliveryDiscountCents),
        ]);
        await tx.query(`UPDATE public.order_item SET discount_amount = 0 WHERE order_id = $1`, [orderId]);
        for (const [variantId, cents] of Object.entries(o.lineDiscounts)) {
          await tx.query(`UPDATE public.order_item SET discount_amount = $3::numeric WHERE order_id = $1 AND variant_id = $2`, [
            orderId,
            variantId,
            formatCents(cents),
          ]);
        }
        await tx.query(`DELETE FROM public.order_promotion WHERE order_id = $1`, [orderId]);
        for (const a of o.applied) {
          const rec = priced.records.get(a.promotionId);
          await tx.query(
            `INSERT INTO public.order_promotion (order_id, promotion_id, code_id, code_text, name, headline, kind, goods_amount, delivery_amount)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8::numeric, $9::numeric)`,
            [orderId, a.promotionId, a.codeId, a.codeText, rec?.name ?? "Promotion", rec?.headline ?? null, a.kind, formatCents(a.goodsCents), formatCents(a.deliveryCents)],
          );
        }
        if (opts?.holdUses === false) return;
        await holdUses(tx, {
          orderId,
          customerId,
          applied: o.applied.filter((a) => !a.awaitingDeliveryFee),
          singleUseCodeIds: priced.singleUseCodeIds,
          expiresAt: new Date(now.getTime() + PROMOTION_HOLD_MIN * 60_000),
          now,
        });
      }),

    async pendingOrderIntent(customerId) {
      const row = (
        await db.query<{ order_id: string; intent: string }>(
          `
SELECT o.id::text AS order_id, COALESCE(pay.stripe_payment_intent_id, '') AS intent
FROM public."order" o
LEFT JOIN public.payment pay ON pay.order_id = o.id
WHERE o.customer_id = $1 AND o.status = 'pending_payment'
ORDER BY o.created_at DESC
LIMIT 1`,
          [customerId],
        )
      ).rows[0];
      return row && row.intent !== "" ? { orderId: row.order_id, intentId: row.intent } : null;
    },

    /** Called after the payment has committed. */
    async savePaymentMethod(orderId, m) {
      await db.query(
        `
UPDATE public.payment
   SET method_type  = NULLIF($2, ''),
       method_brand = NULLIF($3, ''),
       method_last4 = NULLIF($4, ''),
       updated_at   = now()
 WHERE order_id = $1`,
        [orderId, m.type, m.brand, m.last4],
      );
    },
  };
}
