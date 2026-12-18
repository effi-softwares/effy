import { emitMetric, formatCents, metricNamespace, operatingStamp, parseCents, pooled, type Queryable } from "@effy/edge-shared";
import {
  basketValueCents, feeDTO, normalizePostcode, quote as deliveryQuote, type PackageInput, type QuoteResult,
} from "@effy/edge-shared/delivery";
import type { DeliveryQuoteDTO } from "@effy/shared-types";

import { isUuid } from "../lib/ids";
import type { Pricing } from "../promotions/pricing";
import type { CheckoutLine, CheckoutStore } from "./store";

/** The provider's minimum card charge (AUD), so a points total cannot leave less on the card. */
export const CARD_MINIMUM_CENTS = 50;

export const QUOTE_VALIDITY_MS = 30 * 60_000;

export class AddressNotFoundError extends Error {}

export type DeliveryQuoter = (
  customerId: string | null, postcode: string, pkgs: readonly PackageInput[], now: Date, basketCents: number,
) => Promise<QuoteResult>;

export const defaultQuoter = (db: Queryable = pooled): DeliveryQuoter => (customerId, postcode, pkgs, now, basketCents) =>
  deliveryQuote(db, customerId, postcode, pkgs, now, basketCents);

/** Free delivery and the small-order fee are judged after promotions, as the intent judges them. */
export type PromoSource = (input: {
  customerId: string;
  lines: readonly CheckoutLine[];
  deliveryType: "effy" | "courier" | null;
  deliveryFeeCents: number | null;
  now: Date;
  excludeOrderId?: string | null;
}) => Promise<Pricing>;

export function destinationPostcode(address: Record<string, unknown>): string | null {
  return typeof address.postalCode === "string" ? normalizePostcode(address.postalCode) : null;
}

/** Lines grouped into per-shop packages with total weight, in first-appearance order. */
export function packagesFromLines(lines: readonly CheckoutLine[]): PackageInput[] {
  const grams = new Map<string, number>();
  for (const l of lines) grams.set(l.shopId, (grams.get(l.shopId) ?? 0) + l.weightGrams * l.quantity);
  return [...grams].map(([shopId, g]) => ({ shopId, grams: g }));
}

/** No package, warehouse or parcel count, no day load and no fee inputs: the day(s), the estimate, one fee. */
export function toQuoteDTO(postcode: string, q: QuoteResult, now: Date): DeliveryQuoteDTO {
  if (!q.serviced) return { postcode, serviced: false, coverage: "none", expiresAt: "", refusal: q.refusal };
  const expiresAt = operatingStamp(new Date(now.getTime() + QUOTE_VALIDITY_MS));
  const freeDeliveryRemainingAmount = q.freeDeliveryRemainingCents === null ? null : formatCents(q.freeDeliveryRemainingCents);
  if (q.coverage === "courier") {
    return {
      postcode, serviced: true, coverage: "courier", expiresAt, freeDeliveryRemainingAmount,
      courier: { estimate: q.estimate, fee: feeDTO(q.fee) },
    };
  }
  return {
    postcode, serviced: true, coverage: "effy", expiresAt, freeDeliveryRemainingAmount,
    effy: {
      nextDay: q.nextDay,
      cutoffAt: q.cutoffAt ? operatingStamp(q.cutoffAt) : null,
      choosableDays: q.choosableDays,
      fee: feeDTO(q.fee),
    },
  };
}

export async function quoteForCheckout(
  deps: { store: CheckoutStore; quoter: DeliveryQuoter; promos: PromoSource },
  customerId: string,
  addressId: string,
  now: Date,
): Promise<DeliveryQuoteDTO> {
  if (!isUuid(addressId)) throw new AddressNotFoundError();
  const address = await deps.store.addressSnapshot(customerId, addressId);
  if (!address) throw new AddressNotFoundError();
  const postcode = destinationPostcode(address);
  if (!postcode) throw new AddressNotFoundError();

  const lines = await deps.store.cartLines(customerId);
  // Goods after promotions, as the intent judges them, so quote and charge agree on free delivery.
  const itemSubtotalCents = lines.reduce((sum, l) => sum + l.unitCents * l.quantity, 0);
  const priced = await deps.promos({ customerId, lines, deliveryType: null, deliveryFeeCents: null, now });
  const [delivery, points] = await Promise.all([
    deps.quoter(customerId, postcode, packagesFromLines(lines), now, basketValueCents(itemSubtotalCents, priced.outcome.goodsDiscountCents)),
    deps.store.pointsFor(customerId, now),
  ]);
  // Emitted on the read: settings that leave no open day stop every Effy order (alarmed).
  if (!delivery.serviced && delivery.refusal === "no_delivery_day") emitMetric(metricNamespace(), "NoDeliveryDay");
  return {
    ...withDeliveryPromotions(toQuoteDTO(postcode, delivery, now), priced),
    // Absent when the shopper has none. The client works out the most usable; the intent re-decides.
    ...(points.usable > 0
      ? { points: { usable: points.usable, centsPerPoint: points.centsPerPoint, cardMinimumAmount: formatCents(CARD_MINIMUM_CENTS) } }
      : {}),
  };
}

/** Each fee says what this shopper's delivery promotions take off it. */
export function withDeliveryPromotions<T>(dto: T, priced: Pricing): T {
  const reprice = priced.reprice;
  if (!reprice) return dto;
  const walk = (node: unknown, courier: boolean): unknown => {
    if (Array.isArray(node)) return node.map((n) => walk(n, courier));
    if (!node || typeof node !== "object") return node;
    const o = node as Record<string, unknown>;
    if (Array.isArray(o.lines) && typeof o.totalAmount === "string") {
      const off = reprice(courier ? "courier" : "effy", parseCents(o.totalAmount)).deliveryDiscountCents;
      return off > 0 ? { ...o, promotionAmount: formatCents(off) } : o;
    }
    return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, walk(v, courier || k === "courier")]));
  };
  return walk(dto, false) as T;
}