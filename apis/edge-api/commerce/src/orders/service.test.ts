import { stageFor } from "@effy/edge-shared";
import { describe, expect, it, vi } from "vitest";

// Pilot fix 24: a signed link, without signing (no bucket or credentials in a unit test).
vi.mock("@effy/edge-shared", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  imageUrlOrNull: async (key: string | null | undefined) => (key ? `https://signed.example/${key}` : null),
}));

import type { OrdersRepository } from "./repository";
import { createOrdersService, OrderNotFoundError, refundBlock } from "./service";

const ORDER = "11111111-1111-4111-8111-111111111111";
const scope = { log: { warn: () => undefined } } as never;

function repoWith(over: Partial<OrdersRepository> = {}): OrdersRepository {
  return {
    list: async () => [],
    get: async () => ({
      id: ORDER, order_number: "EFY-ABC123", status: "paid", placed_at: "2026-10-05T04:00:00.000000Z",
      delivery_address: { recipientName: "A Customer", line1: "1 Test St", postalCode: "3121" }, billing_address: null,
      delivery_handover: null, delivery_note: null,
      item_subtotal_amount: "20.00", discount_amount: "0.00", promo_code: null, delivery_discount_amount: "0.00", promotions: null, delivery_fee_amount: "6.00",
      delivery_fee_lines: [{ kind: "delivery", amount: "6.00" }], delivery_type: "effy", delivery_promise: "window",
      grand_total_amount: "26.00", currency: "AUD", payment_status: "succeeded",
    }),
    items: async () => [
      { order_item_id: "i1", product_id: "p1", variant_id: "v1", variant_label: null, age_restricted: false, product_name: "Milk", unit_price_amount: "10.00", quantity: 2, line_subtotal_amount: "20.00", discount_amount: "0.00", image_key: null, image_widths: null },
    ],
    fulfillments: async () => [{ id: "f1", status: "pending", item_count: 2, subtotal_amount: "20.00" }],
    shortfalls: async () => [],
    arrivals: async () => [],
    paymentMethod: async () => null,
    refunds: async () => [],
    deliveryPhotos: async () => [],
    // The words' rules are proven in shared (`customer-stage.test.ts`); here the coarse rule stands in, from the parts.
    stages: async (ids) => {
      const parts = await (over.fulfillments ?? (async () => [{ id: "f1", status: "pending", item_count: 2, subtotal_amount: "20.00" }]))(ORDER);
      return new Map(ids.map((id) => [id, stageFor(parts.map((p) => p.status))]));
    },
    ...over,
  };
}
const read = (over: Partial<OrdersRepository> = {}, imageAddress = async (k: string | null) => (k ? `https://img/${k}` : null)) =>
  createOrdersService({ repo: repoWith(over), imageAddress }).get(scope, "cust", ORDER);

describe("the receipt", () => {
  it("answers not-found for a malformed id and for an order that is not this shopper's", async () => {
    const svc = createOrdersService({ repo: repoWith({ get: async () => null }) });
    await expect(svc.get(scope, "cust", "not-a-uuid")).rejects.toBeInstanceOf(OrderNotFoundError);
    await expect(svc.get(scope, "cust", ORDER)).rejects.toBeInstanceOf(OrderNotFoundError);
  });

  it("carries exactly the contract's keys for an ordinary order - and none of the optional ones", async () => {
    const o = await read();
    expect(Object.keys(o).sort()).toEqual([
      "arrivalEstimates", "cancellable", "currency", "delivery", "deliveryAddress", "deliveryDiscountAmount", "deliveryFee", "deliveryFeeAmount", "deliveryInstructions", "discountAmount",
      "fulfillments", "grandTotalAmount", "id", "itemSubtotalAmount", "items", "orderNumber", "paymentMethod", "paymentStatus",
      "placedAt", "promoCode", "promotions", "stage", "status",
    ]);
    // Present and null / empty, so a client has no undefined branch.
    expect(o.deliveryInstructions).toBeNull();
    expect(o.paymentMethod).toBeNull();
    expect(o.arrivalEstimates).toEqual([]);
  });

  it("081 P11 - a moved order says where to, when and what the customer got; never why, the fee or the difference", async () => {
    const base = await repoWith().get("cust", ORDER);
    const moved = (over: Record<string, unknown>) => read({ get: async () => ({ ...base!, delivery_type: "courier", courier_estimate: "2–4 business days", ...over }) });

    const points = await moved({ moved_to: "courier", moved_at: "2026-10-09 03:00:00+00", moved_compensation: "points_difference", moved_amount_cents: 250, moved_points: 250 });
    expect(points.delivery?.moved).toEqual({ to: "courier", at: "2026-10-09T03:00:00.000Z", compensation: { kind: "points", amount: "2.50", points: 250 } });
    const said = JSON.stringify(points);
    expect(said).not.toMatch(/reason|courierFee|difference|paid_delivery|staff/i);

    const refund = await moved({ moved_to: "courier", moved_at: "2026-10-09 03:00:00+00", moved_compensation: "refund_difference", moved_amount_cents: 250, moved_points: null });
    expect(refund.delivery?.moved?.compensation).toEqual({ kind: "refund", amount: "2.50" });

    const nothing = await moved({ moved_to: "courier", moved_at: "2026-10-09 03:00:00+00", moved_compensation: "none", moved_amount_cents: 0, moved_points: null });
    expect(nothing.delivery?.moved?.compensation).toBeNull();

    // Never moved: no key at all.
    expect((await moved({})).delivery).not.toHaveProperty("moved");
  });

  it("billing is absent when it is the same as shipping, and returned when it diverges", async () => {
    expect(await read()).not.toHaveProperty("billingAddress");
    const o = await read({ get: async () => ({ ...(await repoWith().get("c", ORDER))!, billing_address: { line1: "9 Other Rd" } }) });
    expect(o.billingAddress).toEqual({ line1: "9 Other Rd" });
  });

  it("delivery instructions: either part alone is carried", async () => {
    const base = (await repoWith().get("c", ORDER))!;
    expect((await read({ get: async () => ({ ...base, delivery_note: "Gate 4" }) })).deliveryInstructions).toEqual({ handover: null, note: "Gate 4" });
    expect((await read({ get: async () => ({ ...base, delivery_handover: "leave_at_door" }) })).deliveryInstructions)
      .toEqual({ handover: "leave_at_door", note: null });
  });

  it("a line renders complete without an image, and a failing imageAddress cannot fail the receipt", async () => {
    expect((await read()).items[0]).not.toHaveProperty("imageUrl");
    const withKey = { items: async () => [{ ...(await repoWith().items(ORDER))[0]!, image_key: "k.jpg" }] };
    expect((await read(withKey)).items[0]!.imageUrl).toBe("https://img/k.jpg");
    const o = await read(withKey, async () => { throw new Error("signer down"); });
    expect(o.items[0]).not.toHaveProperty("imageUrl");
    expect(o.items[0]!.productName).toBe("Milk");
  });

  it("attaches a shortfall to its own package, and omits the key where there is none", async () => {
    const o = await read({
      fulfillments: async () => [
        { id: "f1", status: "collected", item_count: 2, subtotal_amount: "12.00" },
        { id: "f2", status: "picking", item_count: 1, subtotal_amount: "8.00" },
      ],
      shortfalls: async () => [{ shop_fulfillment_id: "f1", product_name: "Eggs", quantity: 1 }],
    });
    expect(o.fulfillments[0]!.unavailableItems).toEqual([{ productName: "Eggs", quantity: 1 }]);
    expect(o.fulfillments[1]).not.toHaveProperty("unavailableItems");
    expect(o.stage).toBe("packing"); // the least advanced package
    expect(o.cancellable).toBe(false);
  });

  it("discloses no shop and no internal id anywhere in the document", async () => {
    const o = await read({
      fulfillments: async () => [{ id: "FULFILMENT-INTERNAL-ID", status: "collected", item_count: 2, subtotal_amount: "20.00" }],
      shortfalls: async () => [{ shop_fulfillment_id: "FULFILMENT-INTERNAL-ID", product_name: "Eggs", quantity: 1 }],
      refunds: async () => [{ amount: "5.00", status: "failed", settled_at: null }],
    });
    const wire = JSON.stringify(o);
    expect(wire).not.toContain("FULFILMENT-INTERNAL-ID");
    expect(wire).not.toMatch(/shop/i);
    // A refund's failure reason is never shown; the fee lines' own `kind` is not a reason.
    expect(JSON.stringify({ ...o, deliveryFee: undefined })).not.toMatch(/failureReason|kind|reason/);
  });

  it("how it was paid is the family, the brand and the last four - nothing else", async () => {
    const o = await read({ paymentMethod: async () => ({ method_type: "card", method_brand: "visa", method_last4: "4242" }) });
    expect(o.paymentMethod).toEqual({ type: "card", brand: "visa", last4: "4242" });
  });

  it("a same-day window carries the Melbourne offset; a standard day stays a date", async () => {
    const o = await read({
      arrivals: async () => [
        { method: "same_day", promised_from: "2026-10-05", promised_to: "2026-10-05", window_start: new Date("2026-10-05T03:00:00Z"), window_end: new Date("2026-10-05T05:00:00Z") },
        { method: "standard", promised_from: "2026-10-08", promised_to: "2026-10-08", window_start: null, window_end: null },
      ],
    });
    expect(o.arrivalEstimates).toEqual([
      { method: "same_day", promisedFrom: "2026-10-05", promisedTo: "2026-10-05", windowStart: "2026-10-05T14:00:00+11:00", windowEnd: "2026-10-05T16:00:00+11:00" },
      { method: "standard", promisedFrom: "2026-10-08", promisedTo: "2026-10-08", windowStart: null, windowEnd: null },
    ]);
  });

  it("a supporting read that fails still returns the order", async () => {
    const down = async () => { throw new Error("read failed"); };
    const o = await read({ refunds: down, arrivals: down, paymentMethod: down });
    expect(o.orderNumber).toBe("EFY-ABC123");
    expect(o).not.toHaveProperty("refunds");
    expect(o.arrivalEstimates).toEqual([]);
    expect(o.paymentMethod).toBeNull();
  });

  it("the history is a plain list of summaries", async () => {
    const svc = createOrdersService({
      repo: repoWith({ list: async () => [{ id: ORDER, order_number: "EFY-ABC123", status: "paid", placed_at: null, item_count: 3, grand_total_amount: "26.00", currency: "AUD", delivery_type: "effy", delivery_promise: "window" }] }),
    });
    expect(await svc.list("cust")).toEqual([
      // A paid order always has its word (pilot fix 16: read for every paid order on the page at once).
      { id: ORDER, orderNumber: "EFY-ABC123", status: "paid", placedAt: null, itemCount: 3, grandTotalAmount: "26.00", currency: "AUD", delivery: { type: "effy", courierEstimate: null, promise: "window" }, stage: "confirmed" },
    ]);
  });
});

describe("pilot fix 24 - the delivery photo", () => {
  it("a photo at the door is a signed link with its time, oldest drop first; none is no key at all", async () => {
    const shot = (key: string, at: string) => ({ media_key: key, captured_at: new Date(at) });
    const o = await read({ deliveryPhotos: async () => [shot("proof/d2/b.jpg", "2026-11-30T06:00:00Z"), shot("proof/d1/a.jpg", "2026-11-30T05:00:00Z")] });
    expect(o.deliveryPhotos!.map((p) => p.takenAt)).toEqual(["2026-11-30T05:00:00.000Z", "2026-11-30T06:00:00.000Z"]);
    expect(o.deliveryPhotos![0]!.imageUrl).toContain("proof/d1/a.jpg");
    expect(JSON.stringify(o.deliveryPhotos)).not.toMatch(/driver|note/i);
    expect(await read()).not.toHaveProperty("deliveryPhotos");
  });

  it("a read that fails still returns the order, without photos", async () => {
    const o = await read({ deliveryPhotos: async () => { throw new Error("down"); } });
    expect(o).not.toHaveProperty("deliveryPhotos");
  });
});

describe("what the order list says beside the totals (084)", () => {
  const base = { id: ORDER, order_number: "EFY-ABC123", placed_at: null, item_count: 3, grand_total_amount: "26.00", currency: "AUD", delivery_type: "effy" as const, delivery_promise: "window" as const };
  const imageAddress = async (k: string | null) => (k ? `https://img/${k}` : null);
  const list = async (row: Record<string, unknown> & { portion_statuses?: string[] }) =>
    (await createOrdersService({
      repo: repoWith({
        list: async () => [{ ...base, ...row } as never],
        stages: async (ids) => new Map(ids.map((id) => [id, stageFor(row.portion_statuses ?? [])])),
      }),
      imageAddress,
    }).list("cust"))[0]!;

  it("⚠ the stage is the least advanced package's - one word, never the packages", async () => {
    const o = await list({ status: "paid", delivery_type: "effy", portion_statuses: ["collected", "received"] });
    expect(o.stage).toBe("packing");
    expect(JSON.stringify(o)).not.toContain("collected");
  });

  it("an unpaid or cancelled order has no stage at all", async () => {
    expect(await list({ status: "canceled", portion_statuses: [] })).not.toHaveProperty("stage");
    expect(await list({ status: "pending_payment", portion_statuses: [] })).not.toHaveProperty("stage");
  });

  it("carries the promise it was sold once, however many packages share it", async () => {
    const window = { method: "same_day", promised_from: null, promised_to: null, window_start: "2026-10-12T05:00:00Z", window_end: "2026-10-12T07:00:00Z" };
    const o = await list({ status: "paid", delivery_type: "effy", portion_statuses: ["received", "received"], arrivals: [window, window] });
    expect(o.arrivalEstimates).toHaveLength(1);
  });

  it("⚠ a courier order carries no arrival promise - its estimate is the delivery's own", async () => {
    const o = await list({
      status: "paid", delivery_type: "courier", courier_estimate: "2 to 4 business days", portion_statuses: ["received"],
      arrivals: [{ method: "standard", promised_from: null, promised_to: null, window_start: null, window_end: null }]
    });
    expect(o).not.toHaveProperty("arrivalEstimates");
    expect(o.delivery?.courierEstimate).toBe("2 to 4 business days");
  });

  it("says when it arrived only once all of it has", async () => {
    const at = "2026-10-05 06:12:00+00";
    expect(await list({ status: "paid", portion_statuses: ["delivered"], delivered_at: at })).toMatchObject({ stage: "delivered", deliveredAt: "2026-10-05T06:12:00.000Z" });
    expect(await list({ status: "paid", portion_statuses: ["delivered", "collected"], delivered_at: at })).not.toHaveProperty("deliveredAt");
  });

  it("marks a refund, and a full refund, and says nothing when there was none", async () => {
    const ok = (amount: string) => ({ amount, status: "succeeded", settled_at: null });
    expect(await list({ status: "paid", portion_statuses: [], refunds: [ok("26.00")] })).toMatchObject({ refundedTotal: "26.00", fullyRefunded: true });
    const part = await list({ status: "paid", portion_statuses: [], refunds: [ok("6.00")] });
    expect(part.refundedTotal).toBe("6.00");
    expect(part).not.toHaveProperty("fullyRefunded");
    expect(await list({ status: "paid", portion_statuses: [] })).not.toHaveProperty("refundedTotal");
  });

  it("pictures follow the lines, and a failed picture is a missing picture, not a failed list", async () => {
    const o = await list({ status: "paid", portion_statuses: [], image_refs: [{ key: "a.jpg", widths: [320, 160] }, { key: null, widths: null }] });
    expect(o.thumbnails).toEqual(["https://img/a.jpg", null]);
    // Index-aligned with the thumbnails, ascending, [] where a line has no copies.
    expect(o.thumbnailWidths).toEqual([[160, 320], []]);
    const failing = createOrdersService({
      repo: repoWith({ list: async () => [{ ...base, status: "paid", image_refs: [{ key: "a.jpg", widths: null }] } as never] }),
      imageAddress: async () => { throw new Error("s3"); },
    });
    expect((await failing.list("cust"))[0]!.thumbnails).toEqual([null]);
  });
});

describe("what happened to the shopper's money", () => {
  const r = (amount: string, status: string, settled_at: string | null = null) => ({ amount, status, settled_at });

  it("an unrefunded order carries no refund keys at all", () => {
    expect(refundBlock("26.00", [])).toEqual({});
  });

  it("the arithmetic adds up, and the receipt's own totals are not rewritten", () => {
    expect(refundBlock("26.00", [r("5.00", "succeeded", "2026-10-06 01:00:00+00"), r("3.50", "submitted")])).toEqual({
      refunds: [
        { amount: "5.00", state: "completed", refundedAt: "2026-10-06 01:00:00+00" },
        { amount: "3.50", state: "on_its_way", refundedAt: null },
      ],
      refundedTotal: "8.50",
      amountPaidAfterRefunds: "17.50",
    });
  });

  it("does not drift across many small amounts", () => {
    const b = refundBlock("3.00", Array.from({ length: 30 }, () => r("0.10", "succeeded")));
    expect(b.refundedTotal).toBe("3.00");
    expect(b.amountPaidAfterRefunds).toBe("0.00");
    expect(b.fullyRefunded).toBe(true);
  });

  it("unsettled and failed refunds are SHOWN but not subtracted", () => {
    const b = refundBlock("26.00", [r("5.00", "submitting"), r("4.00", "failed"), r("2.00", "refused"), r("1.00", "succeeded")]);
    expect(b.refunds!.map((x) => x.state)).toEqual(["on_its_way", "there_was_a_problem", "there_was_a_problem", "completed"]);
    expect(b.refundedTotal).toBe("1.00");
    expect(b.amountPaidAfterRefunds).toBe("25.00");
    expect(b).not.toHaveProperty("fullyRefunded");
  });

  it("fully refunded is derived from the totals - reached line by line or in one act - and never for a free order", () => {
    expect(refundBlock("10.00", [r("4.00", "succeeded"), r("6.00", "submitted")]).fullyRefunded).toBe(true);
    expect(refundBlock("10.00", [r("10.00", "succeeded")]).fullyRefunded).toBe(true);
    expect(refundBlock("10.00", [r("9.99", "succeeded")])).not.toHaveProperty("fullyRefunded");
    expect(refundBlock("0.00", [r("1.00", "succeeded")])).not.toHaveProperty("fullyRefunded");
  });
});

describe("085 - the customer is told what was SOLD, not what the packages carry", () => {
  // The Any-time window: an untimed order's packages carry its hours, 12 pm – 9 pm.
  const pkg = (date: string) => ({
    method: date === "2026-10-08" ? "same_day" : "standard", promised_from: date, promised_to: date,
    window_start: new Date(`${date}T12:00:00+11:00`), window_end: new Date(`${date}T21:00:00+11:00`),
  });
  const effy = (over: Record<string, unknown>, arrival = pkg("2026-10-10")) => read({
    get: async () => ({ ...(await repoWith().get("cust", ORDER))!, delivery_type: "effy", ...over }),
    arrivals: async () => [arrival, arrival] as never,
  });

  it("a day with no time: the day, and no hours", async () => {
    const o = await effy({ delivery_promise: "day" });
    expect(o.delivery).toEqual({ type: "effy", courierEstimate: null, promise: "day" });
    expect(o.arrivalEstimates).toEqual([{ method: "standard", promisedFrom: "2026-10-10", promisedTo: "2026-10-10", windowStart: null, windowEnd: null }]);
  });

  it("⚠ as soon as possible: the estimate, and no day at all - even when it was planned for today", async () => {
    const o = await effy({ delivery_promise: "asap", asap_estimate: "usually within 2–3 days" }, pkg("2026-10-08"));
    expect(o.delivery).toEqual({ type: "effy", courierEstimate: null, promise: "asap", asapEstimate: "usually within 2–3 days" });
    expect(o.arrivalEstimates).toEqual([]);
    expect(JSON.stringify(o)).not.toContain("2026-10-08T");
  });

  it("a courier order carries no promise", async () => {
    const o = await effy({ delivery_type: "courier", courier_estimate: "2–4 business days", delivery_promise: null });
    expect(o.delivery).not.toHaveProperty("promise");
    expect(o.arrivalEstimates).toEqual([]);
  });
});
