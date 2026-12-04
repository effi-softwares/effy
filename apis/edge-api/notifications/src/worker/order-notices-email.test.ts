import { describe, expect, it, vi } from "vitest";

import { hasEmailTemplate, loadCancelled, loadDeliveryFailed, loadRefunded, loadRunningLate, loadUnavailable, withCourierData } from "./email-sender";

/** Pilot fixes 19-22: what each email says comes from the order's own records, never a shop, a note or a parcel. */
const db = (...answers: Array<Record<string, unknown>[]>) => {
  const q = vi.fn();
  for (const rows of answers) q.mockResolvedValueOnce({ rows });
  return { query: q };
};

describe("pilot fixes 19-22 - the emails' words", () => {
  it("every new type has a template", () => {
    for (const t of ["order_refunded", "order_cancelled", "order_items_unavailable", "order_delivery_failed", "order_running_late"] as const) {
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

  it("unavailable items list what was sold, with quantities; nothing unavailable sends nothing", async () => {
    const out = await loadUnavailable("o1", db([{ order_number: "EFY-1" }], [{ name: "Eggs - 12 pack", quantity: 1, image_key: null, email_copy: null }]) as never);
    expect(out).toEqual({ orderNumber: "EFY-1", count: 1, items: [{ name: "Eggs - 12 pack", quantity: "1", imageUrl: undefined }] });
    expect(await loadUnavailable("o1", db([{ order_number: "EFY-1" }], []) as never)).toBeNull();
  });

  it("names a product's email picture only when its JPEG exists", async () => {
    process.env.MEDIA_PUBLIC_BASE_URL = "https://media.dev.effyshopping.com";
    const rows = [
      { name: "Eggs", quantity: 1, image_key: "products/o/eggs.webp", email_copy: true },
      { name: "Milk", quantity: 2, image_key: "products/o/milk.webp", email_copy: false },
    ];
    const out = await loadUnavailable("o1", db([{ order_number: "EFY-1" }], rows) as never);
    expect(out!.items.map((i) => i.imageUrl)).toEqual(["https://media.dev.effyshopping.com/renditions/products/o/eggs/email-thumb.jpg", undefined]);
    delete process.env.MEDIA_PUBLIC_BASE_URL;
  });

  it("a courier's tracking link is shown only when it is https; an empty reference is left out", () => {
    const c = { order_id: "o1", order_number: "EFY-1", courier_name: "Australia Post", reference: " ", tracking_url: "http://track.example/1" };
    expect(withCourierData(c, "https://dev.effyshopping.com")).toEqual({ orderNumber: "EFY-1", courierName: "Australia Post", orderUrl: expect.stringContaining("https://dev.effyshopping.com/") });
    expect(withCourierData({ ...c, reference: "AP1", tracking_url: "https://track.example/1" }, "https://dev.effyshopping.com")).toMatchObject({ reference: "AP1", trackingUrl: "https://track.example/1" });
  });

  it("a failed delivery says why in plain words, never the driver's note", async () => {
    const out = await loadDeliveryFailed("f1", db([{ order_id: "o1", order_number: "EFY-1", reason: "access_blocked" }]) as never);
    expect(out?.vars.reasonLine).toMatch(/couldn't get in/);
    expect(Object.keys(out!.vars).sort()).toEqual(["orderNumber", "reasonLine"]);
  });

  it("a late delivery names the window it misses", async () => {
    const out = await loadRunningLate(
      "o1",
      db([{ order_number: "EFY-1", window_start: new Date("2026-11-30T05:00:00Z"), window_end: new Date("2026-11-30T07:00:00Z") }]) as never,
      new Date("2026-11-30T03:00:00Z"),
    );
    expect(out?.windowLine).toMatch(/^Today, 4/);
  });
});
