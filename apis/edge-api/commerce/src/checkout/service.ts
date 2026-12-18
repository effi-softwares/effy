// The amount is decided here and nowhere else: catalogue prices, promotions re-evaluated now, the
// delivery engine's fee. No figure a client sends is used.
import { PromotionsChangedError } from "@effy/edge-shared/promotions";
import {
  CURRENCY, emitMetric, formatCents, metricNamespace, parseCents, withTransaction, type RequestScope, type Transactor,
} from "@effy/edge-shared";
import { meetsMinimum, remainingToMinimum, type CartPolicy } from "@effy/edge-shared/cart-policy";
import {
  basketValueCents, CourierNotPurchasableError, feeDTO, ListedPostcodeUnpricedError, NoActivePlanError,
  storedBreakdown, type QuoteResult,
} from "@effy/edge-shared/delivery";
import {
  announcePaid, finalizeFailed, finalizeSucceeded, meterFinalize,
  type FinalizeOutcome, type IntentStatus, type PaymentGateway,
} from "@effy/edge-shared/payments";
import { hasDeliveryPhone, type DeliveryChoice, type DeliveryInstructionsDTO, type OrderDeliveryDTO } from "@effy/shared-types";
import { createHash } from "node:crypto";

import { isUuid } from "../lib/ids";
import { DeliveryChoiceError, resolveDeliveryDay } from "./delivery-choice";
import {
  AddressNotFoundError, CARD_MINIMUM_CENTS, destinationPostcode, packagesFromLines, type DeliveryQuoter,
  type PromoSource,
} from "./quote";
import { DayFullError, type CheckoutStore, type SoldDelivery } from "./store";

export { AddressNotFoundError };

export class EmptyCartError extends Error {}
/** While tax invoices are on, a product with no GST class is not sold; the customer sees only "unavailable". */
export class NotServiceableError extends Error {}
/** The delivery address has no phone a driver can call. Refused before anything is written or charged. */
export class PhoneRequiredError extends Error {}
export class OrderNotFoundError extends Error {}
/** "No such card" and "not yours" alike, so the route reveals nothing about card ids. */
export class PaymentMethodNotFoundError extends Error {}

/** Carries the most points that can be used, so the client can offer it. */
export class PointsExceedTotalError extends Error {
  constructor(readonly maxPoints: number) {
    super("checkout: more points than the order total");
  }
}
/** 129: a store review customer's basket costs more than its points; it never pays by card. Nothing was written. */
export class ReviewPointsOnlyError extends Error {
  constructor() {
    super("checkout: a review account pays with points only");
  }
}
export class PointsCardRemainderTooSmallError extends Error {
  constructor(readonly maxPoints: number) {
    super("checkout: the card would be left less than the provider can charge");
  }
}
/** A provider payment is already in flight, so the order cannot switch to points only. */
export class PaymentInProgressError extends Error {}

export { CARD_MINIMUM_CENTS };

export class BelowMinimumError extends Error {
  constructor(readonly minimumCents: number, readonly remainingCents: number) {
    super("checkout: order below the minimum");
  }
}

export interface IntentInput {
  addressId: string;
  /** Empty, or equal to `addressId`, means billing same as shipping. */
  billingAddressId: string;
  /** The type the client is showing; a mismatch is refused before anything is written. */
  deliveryType: "effy" | "courier";
  /** Effy: the day shown, and whether the customer kept the next day or chose one. */
  deliveryDate?: string | null;
  deliveryChoice?: DeliveryChoice | null;
  /** Courier: the customer accepted courier delivery. */
  courierAccepted?: boolean;
  /** Already validated and normalised. */
  deliveryInstructions: DeliveryInstructionsDTO;
  /** Set only by a client that renders a provider-owned payment-method list (mobile). */
  wantsProviderMethodList: boolean;
  pointsToUse: number;
  /** The delivery total the client shows, as a 2-dp amount; "" when none was sent. */
  shownDeliveryAmount: string;
  /** The promotions total (goods + delivery) the client shows; "" when none was sent. */
  expectedDiscount?: string;
  /** 114: the payable lines the client showed, already validated (UUIDs, whole quantities ≥ 1, no repeats). */
  shownLines: readonly { variantId: string; quantity: number }[];
}

/**
 * 133: the lines the client showed are not what can be sold now (a size or product made unavailable, its warehouse
 * paused or closed today, a price change). Nothing was written or charged; the shopper re-reads the cart. Never the
 * shelf count: stock does not decide a sale.
 */
export class ItemUnavailableError extends Error {
  constructor() {
    super("checkout: the cart changed while paying");
  }
}

/** Same sizes and quantities, order ignored. */
export function sameLines(
  shown: readonly { variantId: string; quantity: number }[],
  payable: readonly { variantId: string; quantity: number }[],
): boolean {
  const a = new Map<string, number>();
  for (const l of payable) a.set(l.variantId, (a.get(l.variantId) ?? 0) + l.quantity);
  if (a.size !== shown.length) return false;
  return shown.every((l) => a.get(l.variantId) === l.quantity);
}

export type { PromoSource };

/** The promotions total differs from what the client showed; nothing was taken. */
export class PromotionsChangedRefusal extends Error {
  constructor(readonly shownCents: number | null, readonly nowCents: number | null) {
    super(`checkout: promotions changed (shown ${shownCents}, now ${nowCents})`);
  }
}

/** The delivery total differs from what the client showed; nothing was written. */
export class DeliveryFeeChangedError extends Error {
  constructor(readonly shownCents: number, readonly nowCents: number) {
    super(`checkout: delivery fee changed (shown ${shownCents}, now ${nowCents})`);
  }
}

const PAY_OVER_TIME = new Set(["klarna", "zip", "afterpay_clearpay"]);

/**
 * Deterministic over the order, the amount and the provider customer, so a retry returns the same
 * intent and a changed basket gets a new one.
 */
export function idempotencyKey(orderId: string, amountCents: number, providerCustomerId: string): string {
  return createHash("sha256").update(`pi:${orderId}:${amountCents}:${providerCustomerId}`).digest("hex");
}

export function paymentStatusFor(s: IntentStatus): string {
  return s === "succeeded" || s === "requires_action" || s === "canceled" || s === "failed" ? s : "requires_payment";
}

function deliveryOutcome(q: QuoteResult): string {
  if (!q.serviced) return q.refusal === "no_delivery_day" ? "no_delivery_day" : "unserviced";
  return q.coverage;
}

/** What was sold, as the customer contracts carry it. */
function deliveryDTO(sold: SoldDelivery): OrderDeliveryDTO {
  return { type: sold.type, date: sold.date, courierEstimate: sold.courierEstimate };
}

/** Billing details for confirmation, derived from the order's address snapshot. */
export function billingDetailsFrom(snapshot: Record<string, unknown> | null, name: string, email: string) {
  const text = (v: unknown) => (typeof v === "string" ? v : "");
  const out = { name, email, address: { line1: "", line2: "", city: "", state: "", postalCode: "", country: "AU" } };
  if (!snapshot) return out;
  out.address = {
    line1: text(snapshot.line1), line2: text(snapshot.line2), city: text(snapshot.city),
    state: text(snapshot.region), postalCode: text(snapshot.postalCode),
    country: text(snapshot.country) || "AU",
  };
  // The order's recipient: a profile name may be empty after code or federated sign-in.
  if (text(snapshot.recipientName) !== "") out.name = text(snapshot.recipientName);
  return out;
}

/** A card is good through its expiry month. */
export function cardExpired(expMonth: number, expYear: number, now: Date): boolean {
  const y = now.getUTCFullYear();
  if (expYear !== y) return expYear < y;
  return expMonth < now.getUTCMonth() + 1;
}

export function createCheckoutService(deps: {
  store: CheckoutStore;
  gateway: PaymentGateway;
  policy: () => Promise<CartPolicy>;
  promos: PromoSource;
  quoter: DeliveryQuoter;
  publishableKey: string;
  transact?: Transactor;
}) {
  const { store, gateway } = deps;
  const transact = deps.transact ?? withTransaction;
  const ns = () => metricNamespace();

  /** The order can never be paid: fail it (its points and promotion uses are usable again at once). */
  async function failOrder(orderId: string): Promise<void> {
    await transact((tx) => finalizeFailed(tx, orderId));
  }

  async function settlePaid(orderId: string): Promise<FinalizeOutcome> {
    const out = await transact((tx) => finalizeSucceeded(tx, orderId));
    meterFinalize(ns(), out);
    await announcePaid(out);
    return out;
  }

  /**
   * Records how the order was paid, after the commit and best-effort: a provider read inside the
   * payment transaction would hold its locks across a network call.
   */
  async function capturePaymentMethod(scope: Pick<RequestScope, "log">, orderId: string, intentId: string): Promise<void> {
    if (intentId === "") return;
    try {
      const m = await gateway.describePaymentMethod(intentId);
      if (m.type !== "") await store.savePaymentMethod(orderId, m);
    } catch (err) {
      scope.log.warn({ err, orderId }, "checkout: payment method not captured");
    }
  }

  /**
   * Recycles the open order only while its payment attempt is live: reusing one whose intent settled
   * would tie a second basket to the first payment. Only the provider knows, so it is asked.
   */
  async function mayReusePendingOrder(customerId: string): Promise<boolean> {
    const pending = await store.pendingOrderIntent(customerId);
    if (!pending) return true;

    let status: IntentStatus;
    try {
      status = (await gateway.retrievePaymentIntent(pending.intentId)).status;
    } catch {
      // Could not ask: a fresh order cannot inherit a payment.
      return false;
    }
    if (status === "succeeded") {
      // Paid but unrecorded: settle it now. Idempotent.
      await settlePaid(pending.orderId);
      return false;
    }
    if (status === "failed" || status === "canceled") {
      // A cancelled intent can never be paid: release the order.
      await failOrder(pending.orderId);
      return false;
    }
    // Live: same order, key and intent, which the double-charge guard depends on.
    return true;
  }

  function meterDayRefusal(code: string): void {
    if (code === "delivery_type_changed") return emitMetric(ns(), "DeliveryTypeChanged");
    if (code === "day_full") emitMetric(ns(), "DayFull");
    emitMetric(ns(), "DeliveryDayRefused", 1, { code });
  }

  return {
    mayReusePendingOrder,

    /** Safe to call again for the same basket: it resolves to the same order and intent. */
    async createIntent(customerId: string, input: IntentInput, now: Date) {
      if (!isUuid(input.addressId)) throw new AddressNotFoundError();

      const lines = await store.cartLines(customerId);

      // The basket the client showed must be the one that can be sold now, or nothing is charged. Checked before every
      // other refusal (the lines decide both totals) and before anything is written.
      if (!(input.shownLines.length === 0 && lines.length === 0) && !sameLines(input.shownLines, lines)) {
        emitMetric(ns(), "ItemUnavailable");
        throw new ItemUnavailableError();
      }

      const address = await store.addressSnapshot(customerId, input.addressId);
      if (!address) throw new AddressNotFoundError();
      // The driver calls this number when they can't find the door. A billing address needs none.
      if (!hasDeliveryPhone(typeof address.phone === "string" ? address.phone : null)) throw new PhoneRequiredError();
      // Refused here: the provider would fail a zero amount without explanation.
      if (lines.length === 0) throw new EmptyCartError();

      const itemSubtotalCents = lines.reduce((sum, l) => sum + l.unitCents * l.quantity, 0);

      // Re-decided here, so a client that ignores the cart's gate is still refused.
      const policy = await deps.policy();
      if (!meetsMinimum(policy, itemSubtotalCents)) {
        throw new BelowMinimumError(policy.minimumSubtotalCents, remainingToMinimum(policy, itemSubtotalCents));
      }

      // Recomputed here, never taken from the cart or the request: first on goods alone (the fee judges
      // goods after promotions), then again once the delivery type and fee are known.
      const pendingBefore = await store.pendingOrderIntent(customerId);
      const goodsPriced = await deps.promos({ customerId, lines, deliveryType: null, deliveryFeeCents: null, now, excludeOrderId: pendingBefore?.orderId ?? null });
      const discount = { cents: goodsPriced.outcome.goodsDiscountCents };

      const postcode = destinationPostcode(address);
      if (!postcode) throw new AddressNotFoundError();
      let quote: QuoteResult;
      try {
        // Goods after promotions, before delivery. Points are payment, not part of it.
        quote = await deps.quoter(customerId, postcode, packagesFromLines(lines), now, basketValueCents(itemSubtotalCents, discount.cents));
      } catch (err) {
        // A listed postcode that cannot be priced must never happen; it pages. Never free delivery.
        if (err instanceof ListedPostcodeUnpricedError || err instanceof NoActivePlanError || err instanceof CourierNotPurchasableError) emitMetric(ns(), "DeliveryQuoteFailures");
        throw err;
      }
      emitMetric(ns(), "DeliveryQuotes", 1, { outcome: deliveryOutcome(quote) });
      if (!quote.serviced && quote.refusal === "address_not_covered") throw new NotServiceableError();
      if (!quote.serviced) {
        emitMetric(ns(), "NoDeliveryDay");
        meterDayRefusal("no_delivery_day");
        throw new DeliveryChoiceError("no_delivery_day");
      }

      // Who delivers must be what the client showed; a courier order must have been accepted; an Effy day must still
      // be the next day (kept) or choosable (chosen). All before anything is written. The day's last place is taken
      // under its lock below.
      let resolved: ReturnType<typeof resolveDeliveryDay>;
      try {
        resolved = resolveDeliveryDay(quote, input);
      } catch (err) {
        if (err instanceof DeliveryChoiceError) meterDayRefusal(err.code);
        throw err;
      }
      const { fee } = resolved;
      const sold: SoldDelivery = { type: resolved.type, date: resolved.date, choice: resolved.choice, courierEstimate: resolved.courierEstimate };
      // One fee for the order, never a sum over warehouses.
      const deliveryFeeCents = fee.totalCents;

      // Refused before anything is written when the delivery total differs from the one shown.
      if (input.shownDeliveryAmount !== "" && parseCents(input.shownDeliveryAmount) !== deliveryFeeCents) {
        emitMetric(ns(), "DeliveryFeeChanged");
        throw new DeliveryFeeChangedError(parseCents(input.shownDeliveryAmount), deliveryFeeCents);
      }

      // The final price, with the delivery type and fee known.
      const priced = await deps.promos({
        customerId, lines, deliveryType: sold.type, deliveryFeeCents, now, excludeOrderId: pendingBefore?.orderId ?? null,
      });
      const goodsDiscountCents = priced.outcome.goodsDiscountCents;
      const deliveryDiscountCents = priced.outcome.deliveryDiscountCents;
      // Refused before anything is written when the promotions total differs from the one shown.
      const expected = input.expectedDiscount ?? "";
      if (expected !== "" && parseCents(expected) !== goodsDiscountCents + deliveryDiscountCents) {
        emitMetric(ns(), "PromotionsChanged");
        throw new PromotionsChangedRefusal(parseCents(expected), goodsDiscountCents + deliveryDiscountCents);
      }
      if (fee.breakdown.freeApplied) emitMetric(ns(), "FreeDeliveryOrders");
      const grandTotalCents = Math.max(0, itemSubtotalCents - goodsDiscountCents) + deliveryFeeCents - deliveryDiscountCents;

      // 129: a store review customer pays with points only, whatever was sent - never a card. Short of points is refused
      // before anything is written; the order has no packages, takes no place in its day and holds no promotion use.
      const review = await store.isReviewCustomer(customerId);

      // Points pay part of the final total; refused, never clamped, so the shopper sees real figures.
      let pointsUsed = input.pointsToUse;
      let centsPerPoint = 1;
      if (review) {
        const held = await store.pointsFor(customerId, now);
        centsPerPoint = held.centsPerPoint;
        pointsUsed = Math.ceil(grandTotalCents / centsPerPoint);
        if (grandTotalCents === 0 || pointsUsed > held.usable) throw new ReviewPointsOnlyError();
      } else if (pointsUsed > 0) {
        ({ centsPerPoint } = await store.pointsFor(customerId, now));
        const maxForTotal = Math.floor(grandTotalCents / centsPerPoint);
        if (pointsUsed > maxForTotal) throw new PointsExceedTotalError(maxForTotal);
        const remainder = grandTotalCents - pointsUsed * centsPerPoint;
        if (remainder > 0 && remainder < CARD_MINIMUM_CENTS) {
          throw new PointsCardRemainderTooSmallError(Math.max(0, Math.floor((grandTotalCents - CARD_MINIMUM_CENTS) / centsPerPoint)));
        }
      } else {
        pointsUsed = 0;
      }
      // A review order's points cover the whole total exactly (one point may be worth more than the last cents).
      const pointsValueCents = review ? grandTotalCents : pointsUsed * centsPerPoint;
      const cardCents = grandTotalCents - pointsValueCents;

      // A review order is always a new row: its review mark is written when the row is created.
      const reusePending = review ? false : await mayReusePendingOrder(customerId);
      const entered = priced.outcome.applied.find((a) => a.codeId !== null);
      const { orderId, orderNumber } = await store.upsertPendingOrder(
        customerId,
        {
          itemSubtotalCents, deliveryFeeCents, deliveryFeeBreakdown: storedBreakdown(fee), discountCents: goodsDiscountCents,
          // The code's text stays on the order; `order_promotion` has the rest.
          promoCode: entered?.codeText ?? null,
          grandTotalCents, currency: CURRENCY,
          pointsUsed, pointsCentsPerPoint: pointsUsed > 0 ? centsPerPoint : null, pointsValueCents,
          review,
        },
        address, lines, reusePending,
      );

      // What each promotion took is kept and its uses held under a lock per promotion, so the last use
      // goes to one shopper. A promotion that no longer fits refuses the intent.
      try {
        await store.recordPromotions(orderId, customerId, priced, now, { holdUses: !review });
      } catch (err) {
        if (err instanceof PromotionsChangedError) {
          emitMetric(ns(), "PromotionsChanged");
          throw new PromotionsChangedRefusal(null, null);
        }
        throw err;
      }

      // Points are set aside before the day's place and any charge; zero releases an earlier hold.
      await store.holdPoints(orderId, customerId, pointsUsed, now);

      // Written on every intent, so switching back to "same as shipping" clears it.
      let billingSnapshot = address;
      if (input.billingAddressId === "" || input.billingAddressId === input.addressId) {
        await store.setOrderBilling(orderId, null);
      } else {
        if (!isUuid(input.billingAddressId)) throw new AddressNotFoundError();
        const billing = await store.addressSnapshot(customerId, input.billingAddressId);
        if (!billing) throw new AddressNotFoundError();
        await store.setOrderBilling(orderId, billing);
        billingSnapshot = billing;
      }

      // Written on every intent, so a cleared note is not delivered from an earlier draft.
      await store.setOrderDeliveryInstructions(orderId, input.deliveryInstructions.handover, input.deliveryInstructions.note);

      // LAST before the provider: the day is counted under its lock and the order written into it, so losing the last
      // place costs nothing. 129: a review order is never counted (its day is still written).
      try {
        await store.sellDelivery(orderId, sold, { lockDay: !review });
      } catch (err) {
        if (err instanceof DayFullError) {
          meterDayRefusal("day_full");
          throw new DeliveryChoiceError("day_full");
        }
        throw err;
      }

      const pointsSplit = {
        pointsUsed, pointsAmount: formatCents(pointsValueCents), cardAmount: formatCents(cardCents),
      };

      // Points cover everything: no provider, no intent, no card.
      if (cardCents === 0 && pointsUsed > 0) {
        // An earlier attempt's intent must not stay payable. Cancel it; if it was already paid, settle that
        // and refuse this one.
        if (pendingBefore && pendingBefore.orderId === orderId) {
          const status = await gateway.cancelPaymentIntent(pendingBefore.intentId);
          if (status === "succeeded" || status === "requires_action") {
            await store.holdPoints(orderId, customerId, 0, now);
            if (status === "succeeded") await settlePaid(orderId);
            throw new PaymentInProgressError();
          }
        }
        await store.placePointsOnly(orderId);
        await settlePaid(orderId);
        emitMetric(ns(), "PointsOnlyOrders");
        return {
          orderId, orderNumber, clientSecret: "", publishableKey: deps.publishableKey,
          grandTotalAmount: formatCents(grandTotalCents), currency: CURRENCY,
          deliveryFee: feeDTO(fee),
          ...pointsSplit, paidWithPoints: true,
          billingDetails: null,
          delivery: deliveryDTO(sold),
        };
      }

      // Resolved before the intent so a kept card can attach to it.
      const profile = await store.paymentProfile(customerId);
      const providerCustomerId = await gateway.ensureCustomer({
        existing: profile.providerCustomerId, email: profile.email, name: profile.name, customerId,
      });
      if (providerCustomerId !== profile.providerCustomerId) await store.setProviderCustomerId(customerId, providerCustomerId);

      // The session is created alongside the intent, only for clients with a provider-owned method list.
      // `setup_future_usage` is not set: keeping the card is the shopper's choice at confirmation.
      const [intent, session] = await Promise.all([
        // The card amount (total less points). The key covers it, so changing points gets a new intent.
        gateway.createPaymentIntent({
          amountMinor: cardCents, currency: CURRENCY,
          idempotencyKey: idempotencyKey(orderId, cardCents, providerCustomerId),
          orderId, orderNumber, customerId: providerCustomerId,
        }),
        input.wantsProviderMethodList ? gateway.createCustomerSession(providerCustomerId) : Promise.resolve(null),
      ]);

      await store.upsertPayment(orderId, intent.id, cardCents, paymentStatusFor(intent.status));

      return {
        orderId,
        orderNumber,
        clientSecret: intent.clientSecret,
        publishableKey: deps.publishableKey,
        grandTotalAmount: formatCents(grandTotalCents),
        currency: CURRENCY,
        // Omitted when there is no session; the provider customer id goes only with it.
        ...(session ? { customerSessionSecret: session.clientSecret, customerId: providerCustomerId } : {}),
        // A boolean: the raw list would leak account configuration.
        payOverTimeAvailable: intent.availableMethods.some((m) => PAY_OVER_TIME.has(m)),
        billingDetails: billingDetailsFrom(billingSnapshot, profile.name, profile.email),
        deliveryFee: feeDTO(fee),
        ...pointsSplit,
        paidWithPoints: false,
        delivery: deliveryDTO(sold),
      };
    },

    /** Settles the order even if the provider's webhook never arrives. */
    async confirm(scope: Pick<RequestScope, "log">, customerId: string, orderId: string): Promise<{ orderId: string; paid: boolean }> {
      if (!isUuid(orderId)) throw new OrderNotFoundError();
      const intentId = await store.orderIntentForCustomer(customerId, orderId);
      if (!intentId) throw new OrderNotFoundError();

      const { status } = await gateway.retrievePaymentIntent(intentId);
      if (status === "succeeded") {
        await settlePaid(orderId);
        await capturePaymentMethod(scope, orderId, intentId);
        return { orderId, paid: true };
      }
      if (status === "failed") await failOrder(orderId);
      return { orderId, paid: false };
    },

    capturePaymentMethod,

    /** 113: places an order whose payment went through, with commerce's own post-payment steps (the unpaid-orders clean-up). */
    settlePaid,

    /** A provider failure propagates: "no cards" and "could not ask" are different facts. */
    async listKeptCards(customerId: string, now: Date) {
      const { providerCustomerId } = await store.paymentProfile(customerId);
      if (!providerCustomerId) return [];
      return (await gateway.listSavedCards(providerCustomerId)).map((c) => {
        const expired = cardExpired(c.expMonth, c.expYear, now);
        return {
          id: c.id, brand: c.brand, last4: c.last4, expMonth: c.expMonth, expYear: c.expYear, isDefault: c.isDefault,
          usable: !expired,
          ...(expired ? { unusableReason: "This card has expired." } : {}),
        };
      });
    },

    /** Ownership is proven by re-listing the shopper's own cards first. */
    async removeKeptCard(customerId: string, paymentMethodId: string): Promise<void> {
      const { providerCustomerId } = await store.paymentProfile(customerId);
      if (!providerCustomerId) throw new PaymentMethodNotFoundError();
      const cards = await gateway.listSavedCards(providerCustomerId);
      if (!cards.some((c) => c.id === paymentMethodId)) throw new PaymentMethodNotFoundError();
      await gateway.detachPaymentMethod(paymentMethodId);
    },
  };
}

export type CheckoutService = ReturnType<typeof createCheckoutService>;
