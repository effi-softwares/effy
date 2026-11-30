import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { ADDRESS_PHONE_WORDS, hasDeliveryPhone, PHONE_REQUIRED_CODE, phoneProblem, phoneProblemWords } from "./address-phone";

interface Fixture {
  code: string;
  words: Record<string, string>;
  cases: { input: string | null; problem: "missing" | "invalid" | null }[];
}

const here = dirname(fileURLToPath(import.meta.url));
const fixture = JSON.parse(readFileSync(resolve(here, "address-phone.fixtures.json"), "utf8")) as Fixture;

describe("a delivery address's phone - the shared fixture", () => {
  it("is not empty (this suite would otherwise pass vacuously)", () => {
    expect(fixture.cases.length).toBeGreaterThan(20);
  });

  for (const c of fixture.cases) {
    it(`${JSON.stringify(c.input)} → ${c.problem ?? "callable"}`, () => {
      expect(phoneProblem(c.input)).toBe(c.problem);
      expect(hasDeliveryPhone(c.input)).toBe(c.problem === null);
    });
  }

  it("the words and the code are the fixture's", () => {
    expect(PHONE_REQUIRED_CODE).toBe(fixture.code);
    expect(ADDRESS_PHONE_WORDS).toEqual(fixture.words);
    expect(phoneProblemWords("missing")).toBe(fixture.words.missing);
    expect(phoneProblemWords("invalid")).toBe(fixture.words.invalid);
  });

  it("undefined is missing, like null", () => {
    expect(phoneProblem(undefined)).toBe("missing");
  });
});

describe("the customer app's twin", () => {
  const app = resolve(here, "../../../apps/customer-mobile/shared/src");

  it("embeds the same fixture", () => {
    const kt = readFileSync(resolve(app, "commonTest/kotlin/com/effyshopping/customer/mobile/features/addresses/AddressPhoneFixture.kt"), "utf8");
    expect(JSON.parse(kt.slice(kt.indexOf('"""') + 3, kt.lastIndexOf('"""')))).toEqual(fixture);
  });

  it("says the same words", () => {
    const kt = readFileSync(resolve(app, "commonMain/kotlin/com/effyshopping/customer/mobile/features/addresses/domain/AddressPhone.kt"), "utf8");
    const value = (name: string) => new RegExp(`const val ${name}\\s*=\\s*"((?:[^"\\\\]|\\\\.)*)"`).exec(kt)?.[1]?.replace(/\\'/g, "'");
    expect({
      label: value("LABEL"),
      hint: value("HINT"),
      missing: value("MISSING"),
      invalid: value("INVALID"),
      needed: value("NEEDED"),
      add: value("ADD"),
      short: value("SHORT"),
    }).toEqual(fixture.words);
    expect(value("CODE")).toBe(fixture.code);
  });
});
