import { describe, expect, it } from "vitest";

import type { CourierQuote, DayInputs, EffyQuote, PricedFee } from "@effy/edge-shared/delivery";

import { DeliveryChoiceError, resolveDeliveryDay, type DeliveryChoiceInput } from "./delivery-choice";

/** Thu 17 Dec after the cut-off: the next day is Fri 18; Sat 19 is full; Sun 20 is closed; Mon 21 open; days ahead to Wed 23. */
const fee = (totalCents: number): PricedFee =>
  ({ planId: "plan", planName: "Plan", breakdown: { totalCents } as PricedFee["breakdown"], lines: [], totalCents });

const inputs: DayInputs = {
  settings: { cutoffHour: 11, cutoffMinute: 0, dailyOrderLimit: 80, daysAhead: 6, closedWeekdays: new Set([7]) },
  closedDates: new Set(),
  warehouses: [],
  load: new Map([["2026-12-19", 80]]),
};

const effy: EffyQuote = {
  serviced: true, coverage: "effy", shopIds: ["w1"], nextDay: "2026-12-18", cutoffAt: null,
  choosableDays: ["2026-12-18", "2026-12-21", "2026-12-22", "2026-12-23"],
  fee: fee(900), freeDeliveryRemainingCents: null, dayInputs: inputs,
};

const courier: CourierQuote = {
  serviced: true, coverage: "courier", fee: fee(1150), estimate: "usually 3-5 business days", freeDeliveryRemainingCents: null,
};

const refusal = (q: EffyQuote | CourierQuote, input: DeliveryChoiceInput): string => {
  try {
    resolveDeliveryDay(q, input);
  } catch (err) {
    if (err instanceof DeliveryChoiceError) return err.code;
    throw err;
  }
  return "accepted";
};

describe("resolveDeliveryDay - an Effy day", () => {
  it("kept: the next day is sold as `next`, with the one fee", () => {
    expect(resolveDeliveryDay(effy, { deliveryType: "effy", deliveryDate: "2026-12-18", deliveryChoice: "next" })).toEqual({
      type: "effy", date: "2026-12-18", choice: "next", fee: effy.fee, courierEstimate: null,
    });
  });

  it("chosen: a later choosable day is sold as `chosen`, at the same fee", () => {
    const r = resolveDeliveryDay(effy, { deliveryType: "effy", deliveryDate: "2026-12-22", deliveryChoice: "chosen" });
    expect(r).toMatchObject({ date: "2026-12-22", choice: "chosen" });
    expect(r.fee.totalCents).toBe(900);
  });

  it("the next day may also be chosen by picking it", () => {
    expect(refusal(effy, { deliveryType: "effy", deliveryDate: "2026-12-18", deliveryChoice: "chosen" })).toBe("accepted");
  });

  it("kept, but the next day moved (the cut-off passed, or the day filled): delivery_day_changed", () => {
    expect(refusal(effy, { deliveryType: "effy", deliveryDate: "2026-12-17", deliveryChoice: "next" })).toBe("delivery_day_changed");
    expect(refusal(effy, { deliveryType: "effy", deliveryDate: "2026-12-21", deliveryChoice: "next" })).toBe("delivery_day_changed");
  });

  it("chosen, but full: day_full", () => {
    expect(refusal(effy, { deliveryType: "effy", deliveryDate: "2026-12-19", deliveryChoice: "chosen" })).toBe("day_full");
  });

  it("chosen, but closed, before the next day or past days ahead: delivery_day_changed", () => {
    expect(refusal(effy, { deliveryType: "effy", deliveryDate: "2026-12-20", deliveryChoice: "chosen" })).toBe("delivery_day_changed");
    expect(refusal(effy, { deliveryType: "effy", deliveryDate: "2026-12-17", deliveryChoice: "chosen" })).toBe("delivery_day_changed");
    expect(refusal(effy, { deliveryType: "effy", deliveryDate: "2026-12-29", deliveryChoice: "chosen" })).toBe("delivery_day_changed");
  });

  it("no day or no choice sent is a stale screen, never a guess", () => {
    expect(refusal(effy, { deliveryType: "effy" })).toBe("delivery_day_changed");
    expect(refusal(effy, { deliveryType: "effy", deliveryDate: "2026-12-18" })).toBe("delivery_day_changed");
    expect(refusal(effy, { deliveryType: "effy", deliveryDate: "19/12/2026", deliveryChoice: "next" })).toBe("delivery_day_changed");
  });

  it("a client showing courier for an Effy address: delivery_type_changed", () => {
    expect(refusal(effy, { deliveryType: "courier", courierAccepted: true })).toBe("delivery_type_changed");
  });
});

describe("resolveDeliveryDay - courier", () => {
  it("accepted: no day, the estimate as sold, one fee", () => {
    expect(resolveDeliveryDay(courier, { deliveryType: "courier", courierAccepted: true })).toEqual({
      type: "courier", date: null, choice: null, fee: courier.fee, courierEstimate: "usually 3-5 business days",
    });
  });

  it("not accepted: courier_not_accepted", () => {
    expect(refusal(courier, { deliveryType: "courier" })).toBe("courier_not_accepted");
    expect(refusal(courier, { deliveryType: "courier", courierAccepted: false })).toBe("courier_not_accepted");
  });

  it("a client showing Effy days for a courier address: delivery_type_changed", () => {
    expect(refusal(courier, { deliveryType: "effy", deliveryDate: "2026-12-18", deliveryChoice: "next" })).toBe("delivery_type_changed");
  });
});
