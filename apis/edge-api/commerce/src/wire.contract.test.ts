import { kotlinFixture, kotlinFixtureJson, wire } from "@effy/edge-shared/testing";
import type { QuoteResult } from "@effy/edge-shared/delivery";
import type { PaymentGateway } from "@effy/edge-shared/payments";
import { describe, expect, it } from "vitest";
import { NO_PROMOTIONS } from "./promotions/testing";

import { toQuoteDTO } from "./checkout/quote";
import { billingDetailsFrom, createCheckoutService } from "./checkout/service";
import { createOrdersService } from "./orders/service";
import type { ListRow, ListSummaryRow, SavedRepository } from "./saved/repository";
import { createSavedService } from "./saved/service";

/**
 * Each fixture is read from the mobile app's own contract test and compared with what the real mapper
 * produces, so a renamed field fails here instead of in the app.
 */
const SAVED = "features/saved/SavedWireContractTest.kt";
const PAYMENT = "features/payment/PaymentWireContractTest.kt";
const DELIVERY = "features/checkout/DeliveryWireContractTest.kt";

const EGGS = "9f2c1d4e-0000-0000-0000-000000000001";
const MILK = "1a7b0000-0000-0000-0000-000000000002";

function savedWith(over: Partial<SavedRepository>) {
  const repo = { membershipIds: async () => [], namedProductIds: async () => [], list: async () => [], lists: async () => [], ...over } as SavedRepository;
  return createSavedService({ repo, addToCart: async () => undefined, imageAddress: async (k) => (k ? `https://media.example/${k}` : null) });
}

describe("saved items and lists", () => {
  it("a saved item", async () => {
    const row: ListRow = {
      product_id: EGGS, name: "Free Range Eggs 12pk", brand: "Effy", price_amount: "6.50", currency: "AUD", compare_at_amount: "8.00",
      storage_key: "eggs.jpg", image_widths: null, saved_at: new Date("2026-07-20T04:11:00.000Z"), saved_price_amount: "8.00", category_key: "dairy-eggs",
      is_new: false, price_dropped: true, verdict: "purchasable",
      // The remembered variant and its pack size (12 each → $0.54 each).
      variant_id: "9f2c1d4e-0000-0000-0000-0000000000a1", shown_variant_id: null, variant_label: "12 pack", variant_count: 2,
      pack_quantity: "12", pack_unit: "each", unit_basis: "each",
    };
    const [item] = await savedWith({ list: async () => [row] }).list("c", "default");
    expect(wire(item)).toEqual(kotlinFixtureJson(SAVED, "SAVED_ITEM_WIRE_JSON"));
  });

  it("a saved item with nothing to say omits the optional keys rather than sending null", async () => {
    const row: ListRow = {
      product_id: "p1", name: "Milk", brand: null, price_amount: "3.10", currency: "AUD", compare_at_amount: null, storage_key: null, image_widths: null,
      saved_at: new Date("2026-07-20T04:11:00Z"), saved_price_amount: "3.10", category_key: null, is_new: false, price_dropped: false, verdict: "purchasable",
      variant_id: null, shown_variant_id: "v1", variant_label: null, variant_count: 1, pack_quantity: null, pack_unit: null, unit_basis: null,
    };
    const [item] = await savedWith({ list: async () => [row] }).list("c", "default");
    expect(JSON.stringify(item)).toBe(
      `{"id":"p1","name":"Milk","brand":null,"imageUrl":null,"priceAmount":"3.10","currency":"AUD","compareAtAmount":null,"badges":[],"savedAt":"2026-07-20T04:11:00Z","savedPriceAmount":"3.10","verdict":"purchasable","variantId":"v1","variantLabel":null,"variantCount":1,"unitPrice":null}`,
    );
  });

  it("membership - and its count is a whole number on the wire", async () => {
    const m = await savedWith({ membershipIds: async () => [EGGS, MILK], namedProductIds: async () => [EGGS] }).membership("c");
    expect(wire(m)).toEqual(kotlinFixtureJson(SAVED, "SAVED_MEMBERSHIP_WIRE_JSON"));
    expect(JSON.stringify(m)).toContain(`"count":2`);
    // Nothing saved is [], never null.
    expect(JSON.stringify(await savedWith({}).membership("c"))).toBe(`{"productIds":[],"count":0,"namedProductIds":[]}`);
  });

  it("lists - the default list is addressed as \"default\", and `containsProduct` is absent unless a product was named", async () => {
    const [wantDefault, wantNamed] = kotlinFixtureJson(SAVED, "SAVED_LISTS_WIRE_JSON") as [unknown, unknown];
    const rows: ListSummaryRow[] = [
      { id: "0d000000-0000-0000-0000-00000000000d", is_default: true, name: null, count: 12, only_here: 9, contains: false },
      { id: "5d1e0000-0000-0000-0000-000000000005", is_default: false, name: "Weekly Items", count: 5, only_here: 2, contains: true },
    ];
    const svc = savedWith({ lists: async () => rows });

    const plain = await svc.lists("c", null);
    expect(wire(plain[0])).toEqual(wantDefault);
    expect(JSON.stringify(plain)).not.toContain("0d000000"); // the default list's real id never reaches the wire
    expect(JSON.stringify(plain)).not.toContain("containsProduct");

    const forProduct = await svc.lists("c", EGGS);
    expect(wire(forProduct[1])).toEqual(wantNamed);
  });
});

describe("payment methods and billing details", () => {
  const cards = [
    { id: "pm_123", brand: "visa", last4: "4242", expMonth: 4, expYear: 2028, isDefault: true },
    { id: "pm_456", brand: "mastercard", last4: "8210", expMonth: 7, expYear: 2026, isDefault: false },
  ];
  const svc = createCheckoutService({
    store: { paymentProfile: async () => ({ providerCustomerId: "cus_1", email: "", name: "" }) } as never,
    gateway: { listSavedCards: async () => cards } as unknown as PaymentGateway,
    policy: async () => ({}) as never, promos: async () => NO_PROMOTIONS, quoter: async () => ({ serviced: false }) as never, publishableKey: "",
  });

  it("a usable card and an expired one", async () => {
    const [usable, expired] = await svc.listKeptCards("c", new Date("2026-10-05T00:00:00Z"));
    // Byte-for-byte: expiry fields are integers, and `unusableReason` is absent when usable.
    expect(JSON.stringify(usable)).toBe(kotlinFixture(PAYMENT, "PAYMENT_METHOD"));
    expect(JSON.stringify(expired)).toBe(kotlinFixture(PAYMENT, "PAYMENT_METHOD_UNUSABLE"));
  });

  it("billing details, derived from the order's own address snapshot", () => {
    const snapshot = { recipientName: "Jane Smith", phone: null, line1: "1 Test St", line2: null, city: "Richmond", region: "VIC", postalCode: "3121", country: "AU" };
    expect(JSON.stringify(billingDetailsFrom(snapshot, "", "jane@example.com"))).toBe(kotlinFixture(PAYMENT, "BILLING_DETAILS"));
  });
});

describe("the delivery quote", () => {
  // 10:20 on Effy's clock (AEST, +10:00), before the 11:00 cut-off; the quote is good for 30 minutes.
  const now = new Date("2026-08-24T00:20:00Z");

  /** Only the lines and the total reach the wire. */
  const priced = (kind: string, totalCents: number) => ({ planId: "p", planName: "P", breakdown: {}, totalCents, lines: [{ kind, cents: totalCents }] });

  it("Effy days - byte for byte: the next day, the cut-off while it is today, the choosable days, one fee; nothing about warehouses", () => {
    const q = {
      serviced: true, coverage: "effy", shopIds: ["a-shop", "b-shop"], nextDay: "2026-08-24", cutoffAt: new Date("2026-08-24T01:00:00Z"),
      choosableDays: ["2026-08-24", "2026-08-25", "2026-08-27"], fee: priced("delivery", 600), freeDeliveryRemainingCents: 2600,
      dayInputs: { load: new Map([["2026-08-26", 80]]) },
    } as unknown as QuoteResult;
    const got = JSON.stringify(toQuoteDTO("3121", q, now));
    expect(got).toBe(kotlinFixture(DELIVERY, "DELIVERY_QUOTE_WIRE"));
    expect(got).not.toMatch(/shop|package|load|limit/);
  });

  it("courier - byte for byte: the estimate and one courier line", () => {
    const q = {
      serviced: true, coverage: "courier", estimate: "usually 3-5 business days", fee: priced("courier", 2300), freeDeliveryRemainingCents: null,
    } as unknown as QuoteResult;
    expect(JSON.stringify(toQuoteDTO("7000", q, now))).toBe(kotlinFixture(DELIVERY, "DELIVERY_QUOTE_COURIER_WIRE"));
  });

  it("no delivery day - byte for byte", () => {
    expect(JSON.stringify(toQuoteDTO("3121", { serviced: false, coverage: "none", refusal: "no_delivery_day" }, now)))
      .toBe(kotlinFixture(DELIVERY, "DELIVERY_QUOTE_NO_DAY_WIRE"));
  });
});

describe("an order line", () => {
  it("is what the reorder and refund-request screens decode", async () => {
    const orders = createOrdersService({
      repo: {
        stages: async (ids) => new Map(ids.map((id) => [id, "packing" as const])),
        deliveryPhotos: async () => [],
        get: async () => ({
          id: "11111111-1111-4111-8111-111111111111", order_number: "EFY-1", status: "paid", placed_at: null, delivery_address: {}, billing_address: null,
          delivery_handover: null, delivery_note: null, item_subtotal_amount: "13.00", discount_amount: "0.00", promo_code: null, delivery_discount_amount: "0.00", promotions: null,
          delivery_fee_amount: "0.00", delivery_fee_lines: [], delivery_type: "effy", delivery_date: "2026-10-06", grand_total_amount: "13.00", currency: "AUD", payment_status: "succeeded",
        }),
        items: async () => [{ order_item_id: "1a2b3c4d-0000-0000-0000-000000000009", product_id: EGGS, variant_id: "v1", variant_label: null, age_restricted: false, product_name: "Free Range Eggs 12pk", unit_price_amount: "6.50", quantity: 2, line_subtotal_amount: "13.00", discount_amount: "0.00", image_key: null, image_widths: null }],
        fulfillments: async () => [], courierTracking: async () => [], paymentMethod: async () => null, refunds: async () => [], list: async () => [],
      },
      imageAddress: async () => null,
    });
    const order = await orders.get({ log: { warn: () => undefined } } as never, "c", "11111111-1111-4111-8111-111111111111");
    expect(JSON.stringify(order.items[0])).toBe(
      `{"orderItemId":"1a2b3c4d-0000-0000-0000-000000000009","productId":"${EGGS}","productName":"Free Range Eggs 12pk","variantId":"v1","variantLabel":null,"ageRestricted":false,"unitPriceAmount":"6.50","quantity":2,"lineSubtotalAmount":"13.00","discountAmount":"0.00"}`,
    );
  });
});

describe("a sent courier order (134)", () => {
  it("carries the tracking links and nothing that names a warehouse, counts the parts or says where each is", async () => {
    const orders = createOrdersService({
      repo: {
        stages: async (ids) => new Map(ids.map((id) => [id, "sent_by_courier" as const])),
        deliveryPhotos: async () => [],
        get: async () => ({
          id: "11111111-1111-4111-8111-111111111111", order_number: "EFY-2", status: "paid", placed_at: null, delivery_address: {}, billing_address: null,
          delivery_handover: null, delivery_note: null, item_subtotal_amount: "13.00", discount_amount: "0.00", promo_code: null, delivery_discount_amount: "0.00", promotions: null,
          delivery_fee_amount: "9.00", delivery_fee_lines: [], delivery_type: "courier", delivery_date: null, courier_estimate: "usually 3-5 business days",
          grand_total_amount: "22.00", currency: "AUD", payment_status: "succeeded",
        }),
        items: async () => [],
        fulfillments: async () => [],
        courierTracking: async () => ["https://track.example.com/1", "https://track.example.com/2"],
        paymentMethod: async () => null, refunds: async () => [], list: async () => [],
      },
      imageAddress: async () => null,
    });
    const order = await orders.get({ log: { warn: () => undefined } } as never, "c", "11111111-1111-4111-8111-111111111111");
    expect(order.stage).toBe("sent_by_courier");
    expect(order.courierTracking).toEqual(["https://track.example.com/1", "https://track.example.com/2"]);
    const wire = JSON.stringify(order).toLowerCase();
    for (const banned of ["warehouse", "shop", "shopname", "shopid", "parts", "packagecount"]) expect(wire).not.toContain(`"${banned}`);
  });
});
