// Computes the charge, writes the pending order into its delivery day (under the day's lock) and creates the payment
// intent. Safe to repeat. The request carries no amount or billing details: both come from the order. It carries the
// lines and the delivery the client showed: a basket that changed is refused (409 item_unavailable), a day that moved
// 409 delivery_day_changed / day_full - never charged unseen.
import { json, validationFailed } from "@effy/edge-shared";
import { normaliseDeliveryInstructions } from "@effy/shared-types";

import { DeliveryChoiceError } from "../checkout/delivery-choice";
import { quoteForCheckout } from "../checkout/quote";
import { checkoutError, deliveryChoiceRefused, deliveryFeeChanged, itemUnavailable, promotionsChanged } from "../checkout/respond";
import { DeliveryFeeChangedError, ItemUnavailableError, PromotionsChangedRefusal } from "../checkout/service";
import { isUuid } from "../lib/ids";
import { customerRoute, jsonBody, stringField } from "../lib/route";
import { cartService, checkoutService, quoteDeps } from "../lib/wiring";

/** A non-negative amount with exactly two decimal places - how every amount crosses the wire. */
const AMOUNT = /^\d{1,7}\.\d{2}$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
/** More than any cart can hold; a longer list is junk. */
const MAX_SHOWN_LINES = 500;

/** 114: the payable lines the client showed - required; UUIDs, whole quantities ≥ 1, no size twice. */
export function parseShownLines(raw: unknown): { variantId: string; quantity: number }[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_SHOWN_LINES) return null;
  const seen = new Set<string>();
  const out: { variantId: string; quantity: number }[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null) return null;
    const { variantId, quantity } = item as { variantId?: unknown; quantity?: unknown };
    if (typeof variantId !== "string" || !isUuid(variantId) || seen.has(variantId)) return null;
    if (typeof quantity !== "number" || !Number.isSafeInteger(quantity) || quantity < 1) return null;
    seen.add(variantId);
    out.push({ variantId, quantity });
  }
  return out;
}

export const handler = customerRoute(async ({ event, scope, customer }) => {
  const body = jsonBody(event);
  const addressId = stringField(body?.addressId);
  const billingAddressId = stringField(body?.billingAddressId);
  const wantsList = body?.wantsProviderMethodList;
  const rawPoints = body?.pointsToUse;
  const pointsToUse = rawPoints === undefined || rawPoints === null ? 0 : rawPoints;
  if (
    !body || addressId === null || billingAddressId === null ||
    (wantsList !== undefined && wantsList !== null && typeof wantsList !== "boolean")
  ) {
    return validationFailed(scope, "addressId is required");
  }
  if (typeof pointsToUse !== "number" || !Number.isSafeInteger(pointsToUse) || pointsToUse < 0) {
    return validationFailed(scope, "pointsToUse must be a whole number of points");
  }
  const rawShown: unknown = body.shownDeliveryAmount;
  if (rawShown !== undefined && rawShown !== null && (typeof rawShown !== "string" || !AMOUNT.test(rawShown))) {
    return validationFailed(scope, "shownDeliveryAmount must be an amount like 6.00");
  }
  const shownDeliveryAmount = typeof rawShown === "string" ? rawShown : "";

  const rawExpected: unknown = body.expectedDiscount;
  if (rawExpected !== undefined && rawExpected !== null && (typeof rawExpected !== "string" || !/^\d{1,7}\.\d{2}$/.test(rawExpected))) {
    return validationFailed(scope, "expectedDiscount must be an amount like 5.00");
  }
  const expectedDiscount = typeof rawExpected === "string" ? rawExpected : "";

  const shownLines = parseShownLines(body.shownLines);
  if (shownLines === null) {
    return validationFailed(scope, "shownLines must list each line shown once, as a size id and a whole quantity of at least 1");
  }

  const rawType: unknown = body.deliveryType;
  if (rawType !== "effy" && rawType !== "courier") return validationFailed(scope, "deliveryType must be effy or courier");
  const deliveryType = rawType;

  // Effy: the day shown and how it was chosen. Courier: the acceptance. A missing or stale value is a 409 with a fresh
  // quote (the service decides), never a 400: the customer is shown the current answer.
  const rawDate: unknown = body.deliveryDate;
  if (rawDate !== undefined && rawDate !== null && (typeof rawDate !== "string" || !ISO_DATE.test(rawDate))) {
    return validationFailed(scope, "deliveryDate must be a date like 2026-12-19");
  }
  const rawChoice: unknown = body.deliveryChoice;
  if (rawChoice !== undefined && rawChoice !== null && rawChoice !== "next" && rawChoice !== "chosen") {
    return validationFailed(scope, "deliveryChoice must be next or chosen");
  }
  const rawAccepted: unknown = body.courierAccepted;
  if (rawAccepted !== undefined && rawAccepted !== null && typeof rawAccepted !== "boolean") {
    return validationFailed(scope, "courierAccepted must be true or false");
  }

  // The refusal never echoes the value: a note can hold a gate code, and validation errors are logged.
  const instructions = normaliseDeliveryInstructions(body.deliveryInstructions);
  if (!instructions.ok) {
    return validationFailed(scope, "check your delivery instructions", [
      { field: `deliveryInstructions.${instructions.field}`, message: instructions.reason },
    ]);
  }

  try {
    const result = await checkoutService.createIntent(
      customer.id,
      {
        addressId, billingAddressId, deliveryType,
        deliveryDate: typeof rawDate === "string" ? rawDate : null,
        deliveryChoice: rawChoice === "next" || rawChoice === "chosen" ? rawChoice : null,
        courierAccepted: rawAccepted === true,
        deliveryInstructions: instructions.value, wantsProviderMethodList: wantsList === true, pointsToUse,
        shownDeliveryAmount, expectedDiscount, shownLines,
      },
      new Date(),
    );
    return json(200, result, scope);
  } catch (err) {
    if (err instanceof ItemUnavailableError) {
      // The current cart, re-read: it flags each changed line in its existing words.
      const cart = await cartService.get(customer.id).catch(() => null);
      return itemUnavailable(scope, cart);
    }
    if (err instanceof PromotionsChangedRefusal) {
      // The current cart, so the shopper sees the new total before paying.
      const cart = await cartService.get(customer.id).catch(() => null);
      return promotionsChanged(scope, cart);
    }
    if (err instanceof DeliveryChoiceError || err instanceof DeliveryFeeChangedError) {
      // Best-effort: the refusal is still correct without the quote.
      const fresh = await quoteForCheckout(quoteDeps, customer.id, addressId, new Date()).catch((qerr: unknown) => {
        scope.log.warn({ err: qerr }, "checkout: fresh quote for refusal failed");
        return null;
      });
      return err instanceof DeliveryChoiceError ? deliveryChoiceRefused(scope, err, fresh) : deliveryFeeChanged(scope, fresh);
    }
    return checkoutError(scope, err, "intent");
  }
});
