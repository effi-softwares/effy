import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { CourierNotPurchasableError, type QuoteResult } from "@effy/edge-shared/delivery";
import { ADDRESS_PHONE_WORDS, COVERAGE_REFUSAL_CODE, COVERAGE_REFUSAL_SENTENCE, PHONE_REQUIRED_CODE } from "@effy/shared-types";
import { describe, expect, it } from "vitest";

import { DeliveryChoiceError } from "./delivery-choice";
import { toQuoteDTO } from "./quote";
import { checkoutError, deliveryChoiceRefused } from "./respond";
import { NotServiceableError, PhoneRequiredError } from "./service";

const here = dirname(fileURLToPath(import.meta.url));
const src = resolve(here, "..");

function sources(dir: string): { file: string; body: string }[] {
  return readdirSync(resolve(src, dir))
    .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
    .map((f) => ({ file: `${dir}/${f}`, body: readFileSync(resolve(src, dir, f), "utf8") }));
}

/** A customer is never told how full a day is, nor anything that identifies a warehouse. */
const FORBIDDEN = [
  "capacity", "booked", "remaining", "overcapacity", "over_capacity", "load", "shopid", "shop_id", "shopname",
  // How the fee was built (distance, band, plan, weight) is the business's.
  "km", "distance", "band", "grams", "plan", "breakdown", "basketcents", "premium",
];

/** A priced fee as the quote carries it, with a breakdown that does know the distance and the plan. */
function pricedFee(totalCents: number) {
  return {
    planId: "plan-secret", planName: "Secret plan",
    breakdown: { kind: "effy", km: 12.34, grams: 6200, basketCents: 5400, baseCents: 300, distanceCents: 300, distanceBandUpperKm: 20 },
    lines: [{ kind: "delivery", cents: totalCents }], totalCents,
  };
}

describe("the customer's delivery wire carries no day load, no warehouse and no fee inputs", () => {
  const SHOP = "99999999-9999-4999-8999-999999999999";
  // Thu 17 Dec 2026, 9:00 on Effy's clock: before the cut-off, so today is the next day and the cut-off is sent.
  const now = new Date("2026-12-16T22:00:00Z");
  const quote = {
    serviced: true,
    coverage: "effy",
    shopIds: [SHOP],
    nextDay: "2026-12-17",
    cutoffAt: new Date("2026-12-17T00:00:00Z"),
    choosableDays: ["2026-12-17", "2026-12-18", "2026-12-21"],
    fee: pricedFee(900),
    freeDeliveryRemainingCents: 2600,
    dayInputs: { settings: { dailyOrderLimit: 80 }, load: new Map([["2026-12-19", 80]]), closedDates: new Set(), warehouses: [] },
  } as unknown as QuoteResult;

  const wire = JSON.stringify(toQuoteDTO("3121", quote, now));
  const refusal = String(deliveryChoiceRefused(
    { requestId: "r", instance: "/commerce/v1/checkout/intent" } as never, new DeliveryChoiceError("day_full"), JSON.parse(wire),
  ).body);

  it.each([["the quote", wire], ["a delivery-choice refusal", refusal]])("%s", (_what, body) => {
    expect(body.length).toBeGreaterThan(150);
    for (const bad of FORBIDDEN) expect(body.toLowerCase(), `must not disclose "${bad}"`).not.toContain(`"${bad}`);
    expect(body).not.toContain(SHOP);
    expect(body).not.toMatch(/limit|dailyOrder|shopIds|dayInputs/);
  });

  it("the next day, the choosable days, the cut-off while today, and one fee as strings", () => {
    const dto = JSON.parse(wire);
    expect(Object.keys(dto).sort()).toEqual(["coverage", "effy", "expiresAt", "freeDeliveryRemainingAmount", "postcode", "serviced"]);
    expect(dto.effy).toEqual({
      nextDay: "2026-12-17",
      cutoffAt: "2026-12-17T11:00:00+11:00", // Effy's offset, not Z
      choosableDays: ["2026-12-17", "2026-12-18", "2026-12-21"],
      fee: { lines: [{ kind: "delivery", amount: "9.00" }], totalAmount: "9.00" },
    });
    expect(dto.freeDeliveryRemainingAmount).toBe("26.00");
  });

  it("an unserviced quote says why in one word and nothing else", () => {
    expect(toQuoteDTO("9999", { serviced: false, coverage: "none", refusal: "address_not_covered" }, now))
      .toEqual({ postcode: "9999", serviced: false, coverage: "none", expiresAt: "", refusal: "address_not_covered" });
    expect(toQuoteDTO("3121", { serviced: false, coverage: "none", refusal: "no_delivery_day" }, now).refusal).toBe("no_delivery_day");
  });

  it("a courier quote is the estimate and one courier line", () => {
    const c = toQuoteDTO("7000", {
      serviced: true, coverage: "courier", estimate: "usually 3-5 business days", freeDeliveryRemainingCents: null,
      fee: { planId: "p", planName: "P", breakdown: {} as never, lines: [{ kind: "courier", cents: 1150 }], totalCents: 1150 },
    } as QuoteResult, now);
    expect(c.courier).toEqual({ estimate: "usually 3-5 business days", fee: { lines: [{ kind: "courier", amount: "11.50" }], totalAmount: "11.50" } });
    expect(c).not.toHaveProperty("effy");
  });

  it("the refusal is a 409 conflict carrying the code, the sentence and the fresh quote", () => {
    const body = JSON.parse(refusal);
    expect(body).toMatchObject({ status: 409, code: "day_full", title: "Conflict", detail: "That day is now full. Please choose another day." });
    expect(body.type).toMatch(/conflict$/);
    expect(body.quote.effy.choosableDays).toHaveLength(3);
  });
});

/** The order stores exactly what the request carried; no fallback to the address's saved note. */
describe("checkout never reads an address's saved default", () => {
  const files = [...sources("checkout"), ...sources("orders"), ...sources("webhook")];

  it("scanned real source", () => {
    expect(files.length).toBeGreaterThanOrEqual(8);
  });

  it.each(files)("$file", ({ body }) => {
    expect(body).not.toContain("default_delivery_note");
    expect(body).not.toContain("default_delivery_handover");
  });
});

describe("the amount is the platform's, and a card is kept only by the shopper's choice", () => {
  const intent = readFileSync(resolve(src, "functions/checkout-intent-v1-post.ts"), "utf8");
  const code = intent.split("\n").filter((l) => !l.trimStart().startsWith("//")).join("\n");

  it("the intent route reads no amount, total, price or discount from the request - except the one it only COMPARES", () => {
    expect(code).toMatch(/body\?\.addressId/);
    // `shownDeliveryAmount` and `expectedDiscount` are read only to compare, never to set a charge.
    expect(code).toMatch(/body\.shownDeliveryAmount/);
    expect(code).toMatch(/body\.expectedDiscount/);
    expect(code.replaceAll("body.shownDeliveryAmount", "").replaceAll("body.expectedDiscount", "")).not.toMatch(/body\??\.\w*(amount|total|price|discount|fee)\w*/i);
  });

  it("094 - the shown promotions total is compared with the platform's and used for nothing else", () => {
    const service = readFileSync(resolve(src, "checkout/service.ts"), "utf8")
      .split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n");
    const uses = service.split("\n").filter((l) => /\bexpected(Discount)?\b/.test(l));
    expect(uses.map((l) => l.trim())).toEqual([
      "expectedDiscount?: string;",
      'const expected = input.expectedDiscount ?? "";',
      'if (expected !== "" && parseCents(expected) !== goodsDiscountCents + deliveryDiscountCents) {',
      "throw new PromotionsChangedRefusal(parseCents(expected), goodsDiscountCents + deliveryDiscountCents);",
    ]);
  });

  it("the shown delivery amount is compared with the platform's and used for nothing else", () => {
    const service = readFileSync(resolve(src, "checkout/service.ts"), "utf8")
      .split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n");
    const uses = service.split("\n").filter((l) => l.includes("shownDeliveryAmount"));
    expect(uses.map((l) => l.trim())).toEqual([
      "shownDeliveryAmount: string;",
      'if (input.shownDeliveryAmount !== "" && parseCents(input.shownDeliveryAmount) !== deliveryFeeCents) {',
      "throw new DeliveryFeeChangedError(parseCents(input.shownDeliveryAmount), deliveryFeeCents);",
    ]);
  });

  it("nothing in checkout sets setup_future_usage", () => {
    for (const { file, body } of [...sources("checkout"), ...sources("functions")]) {
      const withoutComments = body.split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n");
      expect(withoutComments, file).not.toMatch(/setup_future_usage|setupFutureUsage/);
    }
  });
});

/** No second writer of `stripe_event` outside the handling transaction. */
describe("stripe_event has one writer, and it is inside the transaction", () => {
  it("only the webhook handler touches the table", () => {
    const writers = ["cart", "checkout", "functions", "lib", "orders", "promotions", "saved", "webhook"]
      .flatMap(sources)
      .filter(({ body }) => /INSERT INTO public\.stripe_event/.test(body))
      .map(({ file }) => file);
    expect(writers).toEqual(["webhook/handler.ts"]);
  });

  it("the insert is the first statement of the transaction and runs on its connection", () => {
    const body = readFileSync(resolve(src, "webhook/handler.ts"), "utf8");
    const opened = body.indexOf("await transact(async (tx) => {");
    const insert = body.indexOf("INSERT INTO public.stripe_event");
    expect(opened).toBeGreaterThan(-1);
    expect(insert).toBeGreaterThan(opened);
    const between = body.slice(opened, insert);
    expect(between.match(/\.query\(/g)).toHaveLength(1);
    expect(between).toContain("tx.query(");
  });
});

/** The refusal's code and sentence are imported, never written here. */
describe("076 - an address nobody delivers to", () => {
  const scope = { instance: "/commerce/v1/checkout/intent", requestId: "req-1", log: { error: () => undefined } } as never;

  it.each([
    ["not on any list", new NotServiceableError()],
    ["courier-only, and a courier order cannot be priced or described", new CourierNotPurchasableError("7000", "no active courier fee table")],
  ])("%s → 422 with the shared code and sentence, and nothing about why", (_what, err) => {
    const res = checkoutError(scope, err, "intent");
    expect(res.statusCode).toBe(422);
    const body = JSON.parse(res.body ?? "{}");
    expect(body.code).toBe(COVERAGE_REFUSAL_CODE);
    expect(body.detail).toBe(COVERAGE_REFUSAL_SENTENCE);
    expect(body.type).toBe("https://effyshopping.com/problems/address-not-covered");
    expect(JSON.stringify(body)).not.toMatch(/group|distance|hub|courier|reason|zone/i);
  });
});

/** The driver calls the address's phone: checkout says the one sentence and names the code the clients act on. */
describe("a delivery address with no phone", () => {
  const scope = { instance: "/commerce/v1/checkout/intent", requestId: "req-1", log: { error: () => undefined } } as never;

  it("→ 422 phone_required with the shared sentence", () => {
    const res = checkoutError(scope, new PhoneRequiredError(), "intent");
    expect(res.statusCode).toBe(422);
    const body = JSON.parse(res.body ?? "{}");
    expect(body.code).toBe(PHONE_REQUIRED_CODE);
    expect(body.detail).toBe(ADDRESS_PHONE_WORDS.needed);
  });
});
