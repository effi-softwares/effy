/**
 * 133: turns what the client showed into what the order is sold - who delivers, and for an Effy order the day. Pure;
 * the clock and the quote are inputs. Nothing is substituted: a day that moved is a refusal with a fresh quote, and the
 * customer confirms again. The day's last place is taken later, under its lock (`lockDeliveryDay`).
 */
import { judgeDay, type CourierQuote, type EffyQuote, type PricedFee } from "@effy/edge-shared/delivery";
import type { DeliveryChoice, DeliveryChoiceRefusalCode } from "@effy/shared-types";

export class DeliveryChoiceError extends Error {
  constructor(readonly code: DeliveryChoiceRefusalCode) {
    super(`checkout: delivery choice refused: ${code}`);
  }
}

/** What the client sent about delivery, as the intent carries it. */
export interface DeliveryChoiceInput {
  deliveryType: "effy" | "courier";
  deliveryDate?: string | null;
  deliveryChoice?: DeliveryChoice | null;
  courierAccepted?: boolean;
}

/** What the order is written with. */
export type SoldDelivery =
  | { type: "effy"; date: string; choice: DeliveryChoice; fee: PricedFee; courierEstimate: null }
  | { type: "courier"; date: null; choice: null; fee: PricedFee; courierEstimate: string };

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * `next`: the day must still be F1's next day. `chosen`: it must still be choosable - open, not full, from the next day
 * to today + days ahead. A courier order must have been accepted.
 */
export function resolveDeliveryDay(q: EffyQuote | CourierQuote, input: DeliveryChoiceInput): SoldDelivery {
  if (input.deliveryType !== q.coverage) throw new DeliveryChoiceError("delivery_type_changed");
  if (q.coverage === "courier") {
    if (input.courierAccepted !== true) throw new DeliveryChoiceError("courier_not_accepted");
    return { type: "courier", date: null, choice: null, fee: q.fee, courierEstimate: q.estimate };
  }

  const date = typeof input.deliveryDate === "string" && DAY.test(input.deliveryDate) ? input.deliveryDate : null;
  const choice = input.deliveryChoice === "next" || input.deliveryChoice === "chosen" ? input.deliveryChoice : null;
  if (date === null || choice === null) throw new DeliveryChoiceError("delivery_day_changed");

  if (choice === "next") {
    if (date !== q.nextDay) throw new DeliveryChoiceError("delivery_day_changed");
  } else if (!q.choosableDays.includes(date)) {
    // Inside the range but at its limit is "full"; anything else (closed, before the next day, too far) moved.
    const inRange = date >= q.nextDay && date <= (q.choosableDays.at(-1) ?? q.nextDay);
    throw new DeliveryChoiceError(inRange && judgeDay(date, q.dayInputs) === "full" ? "day_full" : "delivery_day_changed");
  }
  return { type: "effy", date, choice, fee: q.fee, courierEstimate: null };
}
