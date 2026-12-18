// The receipt itemises by product with an anonymous per-package summary: no warehouse ever appears.
import {
  countsAsRefundedToCustomer, customerCancellable, customerRefundState, formatCents, imageWidthsField,
  imageUrlOrNull, parseCents, publicImageAddress, widthsOf, type RequestScope,
} from "@effy/edge-shared";
import type { CustomerRefundDTO, OrderDeliveryDTO, OrderDTO, OrderSummaryDTO } from "@effy/shared-types";

import { isUuid } from "../lib/ids";
import type { OrderRow, OrdersRepository, RefundRow } from "./repository";

/** Missing and someone else's are deliberately indistinguishable. */
export class OrderNotFoundError extends Error { }

type ImageAddress = (key: string | null) => Promise<string | null>;

/**
 * What has happened to the shopper's money. An order with no refunds gets no keys at all. The
 * charged totals are never rewritten: refunds are shown beside them, so the order still reconciles.
 */
export interface RefundBlock {
  refunds?: CustomerRefundDTO[];
  refundedTotal?: string;
  amountPaidAfterRefunds?: string;
  fullyRefunded?: true;
}

export function refundBlock(grandTotal: string, rows: readonly RefundRow[]): RefundBlock {
  if (rows.length === 0) return {};
  let refundedCents = 0;
  const refunds = rows.map((r) => {
    if (countsAsRefundedToCustomer(r.status)) refundedCents += parseCents(r.amount);
    return { amount: r.amount, state: customerRefundState(r.status), refundedAt: r.settled_at };
  });
  const paidCents = parseCents(grandTotal);
  const fullyRefunded = paidCents > 0 && refundedCents >= paidCents;
  return {
    refunds,
    refundedTotal: formatCents(refundedCents),
    amountPaidAfterRefunds: formatCents(Math.max(0, paidCents - refundedCents)),
    // Absent, not false, when it is not so.
    ...(fullyRefunded ? { fullyRefunded: true } : {}),
  };
}

/** Absent when no points were used. Points are a way of paying, never a discount line. */
export function paymentSplit(row: Pick<OrderRow, "points_used" | "points_value_amount" | "card_paid_amount">, refunds: readonly RefundRow[]) {
  if (!row.points_used) return {};
  let cardReturned = 0;
  let pointsReturned = 0;
  for (const r of refunds) {
    if (!countsAsRefundedToCustomer(r.status)) continue;
    cardReturned += parseCents(r.card_amount ?? r.amount);
    pointsReturned += r.points_returned ?? 0;
  }
  return {
    paymentSplit: {
      pointsUsed: row.points_used,
      pointsAmount: row.points_value_amount ?? "0.00",
      cardAmount: row.card_paid_amount ?? "0.00",
      pointsReturned,
      cardReturned: formatCents(cardReturned),
    },
  };
}

/** What was sold: the day (Effy) or the courier's estimate as sold - the order's own copies, never today's setting. */
export function deliveryOf(row: {
  delivery_type: "effy" | "courier";
  delivery_date?: string | null;
  courier_estimate?: string | null;
}): { delivery: OrderDeliveryDTO } {
  const courier = row.delivery_type === "courier";
  return {
    delivery: {
      type: row.delivery_type,
      date: courier ? null : row.delivery_date ?? null,
      courierEstimate: courier ? row.courier_estimate ?? null : null,
    },
  };
}

export function createOrdersService(deps: { repo: OrdersRepository; imageAddress?: ImageAddress }) {
  const { repo } = deps;
  const imageAddress = deps.imageAddress ?? publicImageAddress;

  /** Its failure must never cost the shopper their receipt. */
  async function optional<T>(scope: Pick<RequestScope, "log">, what: string, read: () => Promise<T>, fallback: T): Promise<T> {
    try {
      return await read();
    } catch (err) {
      scope.log.warn({ err }, `orders: ${what} unavailable - receipt served without it`);
      return fallback;
    }
  }

  return {
    /**
     * Each row's stage, delivery, refund and pictures come from the same functions the receipt
     * uses, so the list and the order page agree. Each is absent when it does not apply.
     */
    async list(customerId: string): Promise<OrderSummaryDTO[]> {
      const listed = await repo.list(customerId);
      // One read for every paid order's word (pilot fix 16).
      const stages = await repo.stages(listed.filter((r) => r.status === "paid").map((r) => r.id));
      return Promise.all(listed.map(async (r) => {
        const paid = r.status === "paid";
        const stage = paid ? stages.get(r.id) : undefined;
        const refunded = refundBlock(r.grand_total_amount, (r.refunds ?? []) as RefundRow[]);
        // A failed picture address is a missing picture, never a failed list.
        const refs = r.image_refs ?? undefined;
        const thumbnails = refs ? await Promise.all(refs.map((ref) => imageAddress(ref.key).catch(() => null))) : undefined;
        // Sent only when at least one thumbnail has copies.
        const thumbnailWidths = refs?.map((ref) => widthsOf(ref.widths));
        return {
          id: r.id, orderNumber: r.order_number, status: r.status as OrderSummaryDTO["status"], placedAt: r.placed_at,
          itemCount: r.item_count, grandTotalAmount: r.grand_total_amount, currency: r.currency,
          ...deliveryOf(r),
          ...(stage ? { stage } : {}),
          ...(stage === "delivered" && r.delivered_at ? { deliveredAt: new Date(r.delivered_at).toISOString() } : {}),
          ...(refunded.refundedTotal && refunded.refundedTotal !== "0.00" ? { refundedTotal: refunded.refundedTotal } : {}),
          ...(refunded.fullyRefunded ? { fullyRefunded: true as const } : {}),
          ...(thumbnails ? { thumbnails } : {}),
          ...(thumbnailWidths?.some((w) => w.length > 0) ? { thumbnailWidths } : {}),
        };
      }));
    },

    async get(scope: Pick<RequestScope, "log">, customerId: string, orderId: string): Promise<OrderDTO> {
      if (!isUuid(orderId)) throw new OrderNotFoundError();
      const row = await repo.get(customerId, orderId);
      if (!row) throw new OrderNotFoundError();

      const [items, portions, short] = await Promise.all([repo.items(orderId), repo.fulfillments(orderId), repo.shortfalls(orderId)]);
      const [method, refunds] = await Promise.all([
        optional(scope, "payment method", () => repo.paymentMethod(orderId), null),
        optional(scope, "refunds", () => repo.refunds(orderId), []),
      ]);
      // Pilot fix 24: a failed signing is a missing photo, never a failed order page.
      const photos = (await optional(scope, "delivery photos", () => repo.deliveryPhotos(orderId), []))
        .sort((a, b) => a.captured_at.getTime() - b.captured_at.getTime());
      const deliveryPhotos = (
        await Promise.all(photos.map(async (p) => ({ imageUrl: await imageUrlOrNull(p.media_key).catch(() => null), takenAt: p.captured_at.toISOString() })))
      ).filter((p): p is { imageUrl: string; takenAt: string } => p.imageUrl !== null);

      const shortByPortion = new Map<string, { productName: string; quantity: number }[]>();
      for (const s of short) {
        const list = shortByPortion.get(s.shop_fulfillment_id) ?? [];
        list.push({ productName: s.product_name, quantity: s.quantity });
        shortByPortion.set(s.shop_fulfillment_id, list);
      }
      const statuses = portions.map((p) => p.status);

      const order = {
        id: row.id,
        orderNumber: row.order_number,
        status: row.status,
        placedAt: row.placed_at,
        items: await Promise.all(
          items.map(async (it) => {
            // A failed picture address must not fail the receipt.
            const imageUrl = await imageAddress(it.image_key).catch(() => null);
            return {
              orderItemId: it.order_item_id, productId: it.product_id, productName: it.product_name,
              variantId: it.variant_id, variantLabel: it.variant_label, ageRestricted: it.age_restricted,
              unitPriceAmount: it.unit_price_amount, quantity: it.quantity, lineSubtotalAmount: it.line_subtotal_amount,
              discountAmount: it.discount_amount,
              ...(imageUrl ? { imageUrl, ...imageWidthsField(it.image_widths) } : {}),
            };
          }),
        ),
        deliveryAddress: row.delivery_address ?? {},
        // Absent means billing is the same as shipping.
        ...(row.billing_address ? { billingAddress: row.billing_address } : {}),
        deliveryInstructions:
          row.delivery_handover === null && row.delivery_note === null ? null : { handover: row.delivery_handover, note: row.delivery_note },
        itemSubtotalAmount: row.item_subtotal_amount,
        discountAmount: row.discount_amount,
        deliveryFeeAmount: row.delivery_fee_amount,
        deliveryFee: { lines: row.delivery_fee_lines, totalAmount: row.delivery_fee_amount },
        promoCode: row.promo_code,
        promotions: (row.promotions ?? []).map((p) => ({ headline: p.headline ?? p.name, code: p.code, goodsAmount: p.goods, deliveryAmount: p.delivery })),
        deliveryDiscountAmount: row.delivery_discount_amount,
        grandTotalAmount: row.grand_total_amount,
        currency: row.currency,
        paymentStatus: row.payment_status ?? "requires_payment",
        fulfillments: portions.map((p) => {
          const unavailableItems = shortByPortion.get(p.id);
          return {
            status: p.status, itemCount: p.item_count, subtotalAmount: p.subtotal_amount,
            // Absent while the portion is being picked, so a flag later undone never shows.
            ...(unavailableItems ? { unavailableItems } : {}),
          };
        }),
        stage: (await repo.stages([orderId])).get(orderId) ?? "confirmed",
        cancellable: customerCancellable(row.status, statuses),
        ...refundBlock(row.grand_total_amount, refunds),
        ...paymentSplit(row, refunds),
        paymentMethod: method?.method_type ? { type: method.method_type, brand: method.method_brand, last4: method.method_last4 } : null,
        ...deliveryOf(row),
        ...(deliveryPhotos.length > 0 ? { deliveryPhotos } : {}),
      };
      return order as unknown as OrderDTO;
    },
  };
}

export type OrdersService = ReturnType<typeof createOrdersService>;
