import { describe, expect, it, vi } from "vitest";

import { hasEmailTemplate, loadCancelled, loadDeliveryFailed, loadRefunded, loadRunningLate, loadSentByCourier } from "./email-sender";

/** Pilot fixes 19-22: what each email says comes from the order's own records, never a shop, a note or a parcel. */
const db = (...answers: Array<Record<string, unknown>[]>) => {
  const q = vi.fn();
  for (const rows of answers) q.mockResolvedValueOnce({ rows });
  return { query: q };
};

describe("pilot fixes 19-22 - the emails' words", () => {
  it("every new type has a template", () => {
    for (const t of ["order_refunded", "order_cancelled", "order_not_supplied", "order_sent_by_courier", "order_delivery_failed", "order_running_late"] as const) {
      expect(hasEmailTemplate(t), t).toBe(true);
    }
  });

  it("a refund says how much, what for, and when - card, points or both", async () => {
    const card = await loadRefunded("r1", db([{ order_id: "o1", order_number: "EFY-1", amount: "12.5", card_amount: "12.5", points_returned: 0, reason: "item_not_supplied" }]) as never);
    expect(card?.vars).toEqual({ orderNumber: "EFY-1", amount: "$12.50", forWhat: "items we couldn't supply", whenLine: "It usually reaches your card in 5 to 10 business days." });
    const points = await loadRefunded("r2", db([{ order_id: "o1", order_number: "EFY-1", amount: "5", card_amount: "0", points_returned: 500, reason: "goodwill" }]) as never);
    expect(points?.vars.whenLine).toBe("It's back in your account as Effy points now.");
    const both = await loadRefunded("r3", db([{ order_id: "o1", order_number: "EFY-1", amount: "10", card_amount: "6", points_returned: 400, reason: "item_unusable" }]) as never);
    expect(both?.vars.whenLine).toMatch(/card part .* points are back/);
  });

  it("a cancellation says the refund only when one was recorded", async () => {
    expect(await loadCancelled("o1", db([{ order_number: "EFY-1", amount: "42.1", card_amount: "42.1", points_returned: 0 }]) as never))
      .toMatchObject({ refund: { amount: "$42.10" } });
    expect(await loadCancelled("o1", db([{ order_number: "EFY-1", amount: null, card_amount: null, points_returned: null }]) as never))
      .toEqual({ orderNumber: "EFY-1" });
  });

  it("134: sent by courier says the estimate and each tracking link - never a warehouse", async () => {
    const out = await loadSentByCourier("o1", db([{ order_number: "EFY-1", courier_estimate: "usually 3-5 business days", links: ["https://auspost.com.au/t/1"] }]) as never);
    expect(out).toEqual({
      orderNumber: "EFY-1",
      estimate: "Courier delivery - usually 3-5 business days",
      tracking: [{ url: "https://auspost.com.au/t/1" }],
    });
    const none = await loadSentByCourier("o1", db([{ order_number: "EFY-1", courier_estimate: "usually 3-5 business days", links: null }]) as never);
    expect(none).toMatchObject({ tracking: [], trackingLater: true });
  });

  it("a failed delivery says why in plain words, never the driver's note", async () => {
    const out = await loadDeliveryFailed("f1", db([{ order_id: "o1", order_number: "EFY-1", reason: "access_blocked" }]) as never);
    expect(out?.vars.reasonLine).toMatch(/couldn't get in/);
    expect(Object.keys(out!.vars).sort()).toEqual(["orderNumber", "reasonLine"]);
  });

  it("a late delivery names only the order (133: no window to miss)", async () => {
    const out = await loadRunningLate("o1", db([{ order_number: "EFY-1" }]) as never);
    expect(out).toEqual({ orderNumber: "EFY-1" });
  });
});
