import { describe, expect, it } from "vitest";

import { deliveryLinesVars, deliveryVars } from "./sender";

describe("077 - deliveryLinesVars", () => {
  it("labels each line in the checkout's words and formats the amount, the saving negative", () => {
    expect(
      deliveryLinesVars([{ kind: "delivery", amount: "8.00" }, { kind: "small_order", amount: "5.00" }, { kind: "free_delivery", amount: "-8.00" }], "AUD"),
    ).toEqual([
      { label: "Delivery", amount: "$8.00" },
      { label: "Small-order fee", amount: "$5.00" },
      { label: "Free delivery", amount: "-$8.00" },
    ]);
  });

  it("no lines: the order's one fee, and nothing when it is zero", () => {
    expect(deliveryLinesVars([], "AUD")).toEqual([]);
    expect(deliveryLinesVars([], "AUD", "0.00")).toEqual([]);
    expect(deliveryLinesVars([], "AUD", "8.00")).toEqual([{ label: "Delivery", amount: "$8.00" }]);
  });

  it("a kind this build does not know is dropped, never printed as a code", () => {
    expect(deliveryLinesVars([{ kind: "surge", amount: "9.00" }], "AUD")).toEqual([]);
  });
});


describe("deliveryVars - 133: an Effy order by its day, a courier order by its estimate", () => {
  const now = new Date("2026-12-17T09:00:00+11:00");

  it("an Effy order: the day in the one list's words", () => {
    expect(deliveryVars({ delivery_type: "effy", delivery_date: "2026-12-17" }, now)).toEqual({ arrival: "Arrives today", preheader: "Arrives today." });
    expect(deliveryVars({ delivery_type: "effy", delivery_date: "2026-12-22" }, now).arrival).toBe("Arrives Tue 22 Dec");
  });

  it("a courier order: the estimate it was SOLD, said as an estimate - never a day", () => {
    const v = deliveryVars({ delivery_type: "courier", courier_estimate: "usually 3-5 business days" }, now);
    expect(v).toEqual({ arrival: "Courier delivery - usually 3-5 business days", preheader: "Courier delivery - usually 3-5 business days." });
    expect(v.arrival).not.toMatch(/today|tomorrow|Mon|Tue|Wed|Thu|Fri|Sat|Sun/);
  });
});
