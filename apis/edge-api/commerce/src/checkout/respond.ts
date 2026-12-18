import {
  ConnectionLimitError, formatCents, internal, notFound, ProblemType, refused, validationFailed, type RequestScope,
} from "@effy/edge-shared";
import { CourierNotPurchasableError } from "@effy/edge-shared/delivery";
import { InsufficientPointsError } from "@effy/edge-shared/points";
import { COVERAGE_REFUSAL_CODE, COVERAGE_REFUSAL_SENTENCE, REVIEW_POINTS_ONLY_SENTENCE, DELIVERY_FEE_CHANGED_CODE, PROMOTIONS_CHANGED_CODE, DELIVERY_FEE_WORDS, DELIVERY_DAY_WORDS, ADDRESS_PHONE_WORDS, PHONE_REQUIRED_CODE, ITEM_UNAVAILABLE_CODE, ITEM_UNAVAILABLE_MESSAGE } from "@effy/shared-types";
import type { DeliveryChoiceRefusalCode } from "@effy/shared-types";
import type { APIGatewayProxyStructuredResultV2 } from "aws-lambda";

import { DeliveryChoiceError } from "./delivery-choice";
import {
  AddressNotFoundError, BelowMinimumError, EmptyCartError, NotServiceableError, OrderNotFoundError, PaymentInProgressError,
  PaymentMethodNotFoundError, PhoneRequiredError, PointsCardRemainderTooSmallError, PointsExceedTotalError, ReviewPointsOnlyError,
} from "./service";

/** The customer's sentence for each refusal; the fresh quote in the body says what is offered now. */
const CHOICE_DETAIL: Record<DeliveryChoiceRefusalCode, string> = {
  delivery_day_changed: DELIVERY_DAY_WORDS.dayChanged,
  day_full: DELIVERY_DAY_WORDS.dayFull,
  no_delivery_day: DELIVERY_DAY_WORDS.noDeliveryDay,
  courier_not_accepted: "accept courier delivery to continue",
  // The address's delivery type is not what the screen showed; the fresh quote says which it is.
  delivery_type_changed: "how this order is delivered has changed - check the delivery option and try again",
};

/** For a day or delivery type no longer offered, with a fresh quote when one could be computed. */
export function deliveryChoiceRefused(scope: RequestScope, err: DeliveryChoiceError, quote: unknown | null): APIGatewayProxyStructuredResultV2 {
  return {
    statusCode: 409,
    headers: { "content-type": "application/problem+json", "x-request-id": scope.requestId },
    body: JSON.stringify({
      type: ProblemType.Conflict, title: "Conflict", status: 409, detail: CHOICE_DETAIL[err.code],
      instance: scope.instance, request_id: scope.requestId, code: err.code,
      ...(quote ? { quote } : {}),
    }),
  };
}

/** The delivery total is not the one shown. Nothing was written; carries the current options. */
export function deliveryFeeChanged(scope: RequestScope, quote: unknown | null): APIGatewayProxyStructuredResultV2 {
  return {
    statusCode: 409,
    headers: { "content-type": "application/problem+json", "x-request-id": scope.requestId },
    body: JSON.stringify({
      type: ProblemType.Conflict, title: "Conflict", status: 409, detail: DELIVERY_FEE_WORDS.feeChanged,
      instance: scope.instance, request_id: scope.requestId, code: DELIVERY_FEE_CHANGED_CODE,
      ...(quote ? { quote } : {}),
    }),
  };
}

export function promotionsChanged(scope: RequestScope, cart: unknown | null): APIGatewayProxyStructuredResultV2 {
  return {
    statusCode: 409,
    headers: { "content-type": "application/problem+json", "x-request-id": scope.requestId },
    body: JSON.stringify({
      type: ProblemType.Conflict, title: "Conflict", status: 409,
      detail: "Your offers changed. Check your new total before you pay.",
      instance: scope.instance, request_id: scope.requestId, code: PROMOTIONS_CHANGED_CODE,
      ...(cart ? { cart } : {}),
    }),
  };
}

/** The lines shown are not what can be sold now. Nothing was charged; the current cart says what changed. */
export function itemUnavailable(scope: RequestScope, cart: unknown | null): APIGatewayProxyStructuredResultV2 {
  return {
    statusCode: 409,
    headers: { "content-type": "application/problem+json", "x-request-id": scope.requestId },
    body: JSON.stringify({
      type: ProblemType.Conflict, title: "Your cart changed", status: 409,
      detail: ITEM_UNAVAILABLE_MESSAGE,
      instance: scope.instance, request_id: scope.requestId, code: ITEM_UNAVAILABLE_CODE,
      ...(cart ? { cart } : {}),
    }),
  };
}

export function checkoutError(scope: RequestScope, err: unknown, what: string): APIGatewayProxyStructuredResultV2 {
  if (err instanceof ConnectionLimitError) throw err;

  if (err instanceof EmptyCartError) return validationFailed(scope, "your cart has no items available to purchase");
  if (err instanceof AddressNotFoundError) return validationFailed(scope, "choose a valid delivery address");
  // Well formed, but the address lacks what delivery needs: the client offers "Add phone number".
  if (err instanceof PhoneRequiredError) return refused(scope, 422, PHONE_REQUIRED_CODE, ADDRESS_PHONE_WORDS.needed, { code: PHONE_REQUIRED_CODE });
  // The request is well formed, nobody delivers to the address.
  if (err instanceof NotServiceableError || err instanceof CourierNotPurchasableError) {
    // Coverage said courier but no courier plan prices it (a race with staff); the log says so.
    if (err instanceof CourierNotPurchasableError) scope.log.error({ err: err.message }, "checkout: courier coverage with no courier plan in force");
    return refused(scope, 422, COVERAGE_REFUSAL_CODE, COVERAGE_REFUSAL_SENTENCE, { code: COVERAGE_REFUSAL_CODE });
  }
  if (err instanceof BelowMinimumError) {
    return validationFailed(scope, `add ${formatCents(err.remainingCents)} more to reach the ${formatCents(err.minimumCents)} minimum order`);
  }
  if (err instanceof OrderNotFoundError || err instanceof PaymentMethodNotFoundError) return notFound(scope);

  // Each points refusal says what is possible, so the client can offer it.
  if (err instanceof InsufficientPointsError) {
    return refused(scope, 409, "points_balance_changed", "your points balance has changed", { code: "points_balance_changed", usable: err.usable });
  }
  if (err instanceof PointsExceedTotalError) {
    return refused(scope, 422, "points_exceed_total", "that's more points than the order total", { code: "points_exceed_total", maxPoints: err.maxPoints });
  }
  // 129: the one review-only sentence a customer can read.
  if (err instanceof ReviewPointsOnlyError) {
    return refused(scope, 409, "review_points_only", REVIEW_POINTS_ONLY_SENTENCE, { code: "review_points_only" });
  }
  if (err instanceof PointsCardRemainderTooSmallError) {
    return refused(scope, 422, "points_card_remainder_too_small", "use fewer points so the card amount can be charged", {
      code: "points_card_remainder_too_small", maxPoints: err.maxPoints,
    });
  }
  if (err instanceof PaymentInProgressError) {
    return refused(scope, 409, "payment_in_progress", "a payment for this order is already in progress", { code: "payment_in_progress" });
  }

  scope.log.error({ err }, `checkout: ${what} failed`);
  return internal(scope);
}
