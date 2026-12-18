import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  courierLines, DELIVERED_BY_WORDS, DELIVERY_TYPE_WORDS, deliverySummary, type DeliverySummary, type DeliverySummaryInput,
} from "./delivery-type";

const here = dirname(fileURLToPath(import.meta.url));
const apps = resolve(here, "../../../apps");
const CUSTOMER_FIXTURE = resolve(apps, "customer-mobile/shared/src/commonTest/kotlin/com/effyshopping/customer/mobile/features/checkout/DeliveryTypeFixture.kt");
const CUSTOMER_WORDS = resolve(apps, "customer-mobile/shared/src/commonMain/kotlin/com/effyshopping/customer/mobile/features/checkout/presentation/DeliveryTypeWords.kt");

interface Case { name: string; now: string; input: DeliverySummaryInput; expect: DeliverySummary }
const fixtures = JSON.parse(readFileSync(resolve(here, "delivery-type.fixtures.json"), "utf8")) as {
  words: Record<string, string>; shopWords: Record<string, string>; cases: Case[];
};

const kotlinConstant = (source: string, name: string) =>
  new RegExp(`const val ${name}\\s*=\\s*"((?:[^"\\\\]|\\\\.)*)"`).exec(source)?.[1];

describe("deliverySummary - how an order is delivered, as words (133)", () => {
  it.each(fixtures.cases)("$name", (c) => {
    expect(deliverySummary(c.input, new Date(c.now))).toEqual(c.expect);
  });

  it("the fixture's words are the constants", () => {
    expect(fixtures.words).toEqual(DELIVERY_TYPE_WORDS);
    expect(fixtures.shopWords).toEqual(DELIVERED_BY_WORDS);
  });

  it("a courier order never says a day or a time", () => {
    for (const c of fixtures.cases.filter((x) => x.input.delivery.type === "courier")) {
      const said = [c.expect.heading, ...c.expect.lines].join(" ");
      expect(said).not.toMatch(/same-day|standard|today|tomorrow|\b(am|pm)\b|Mon|Tue|Wed|Thu|Fri|Sat|Sun/i);
    }
  });

  it("no order is said by a window, a section or 'as soon as possible'", () => {
    for (const c of fixtures.cases) {
      expect([c.expect.heading, ...c.expect.lines].join(" ")).not.toMatch(/same-day|standard delivery|any time|as soon as possible|\b(am|pm)\b/i);
    }
  });

  it("the estimate is always said as an estimate", () => {
    expect(courierLines("usually 3-5 business days")).toEqual(["Courier delivery - usually 3-5 business days"]);
  });
});

describe("the customer app is held to the same fixture and the same words", () => {
  it("the customer app's embedded fixture is this JSON, to the character", () => {
    const kt = readFileSync(CUSTOMER_FIXTURE, "utf8");
    const embedded = kt.slice(kt.indexOf('"""') + 3, kt.lastIndexOf('"""')).trim();
    expect(JSON.parse(embedded)).toEqual(JSON.parse(JSON.stringify(fixtures)));
  });

  it("the customer app's words are these words", () => {
    const kt = readFileSync(CUSTOMER_WORDS, "utf8");
    expect({ effy: kotlinConstant(kt, "EFFY"), courier: kotlinConstant(kt, "COURIER") }).toEqual(DELIVERY_TYPE_WORDS);
  });
});
