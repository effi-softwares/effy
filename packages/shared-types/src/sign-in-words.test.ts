import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { offeredProviders, SIGN_IN_WORDS } from "./sign-in-words";

const fixtures = JSON.parse(readFileSync(resolve(__dirname, "sign-in-words.fixtures.json"), "utf8")) as {
  words: Record<string, string>;
  offered: { google: boolean; apple: boolean; platform: "web" | "android" | "ios"; providers: string[] }[];
};

describe("132 sign-in words (the Kotlin twin reads the same fixtures)", () => {
  it("are the fixtures' words", () => expect(SIGN_IN_WORDS).toEqual(fixtures.words));

  it.each(fixtures.offered)("google $google, apple $apple on $platform → $providers", (c) => {
    expect(offeredProviders({ google: c.google, apple: c.apple }, c.platform)).toEqual(c.providers);
  });

  it("the customer app embeds the same fixture, and says the same words", () => {
    const app = resolve(__dirname, "../../../apps/customer-mobile/shared/src");
    const kt = readFileSync(resolve(app, "commonTest/kotlin/com/effyshopping/customer/mobile/features/auth/SignInWordsFixture.kt"), "utf8");
    expect(JSON.parse(kt.slice(kt.indexOf('"""') + 3, kt.lastIndexOf('"""')))).toEqual(fixtures);
    const words = readFileSync(resolve(app, "commonMain/kotlin/com/effyshopping/customer/mobile/features/auth/domain/SignInWords.kt"), "utf8");
    const value = (name: string) => new RegExp(`const val ${name}\\s*=\\s*"((?:[^"\\\\]|\\\\.)*)"`).exec(words)?.[1];
    expect({
      continueWithGoogle: value("CONTINUE_WITH_GOOGLE"),
      continueWithApple: value("CONTINUE_WITH_APPLE"),
      googleUnverified: value("GOOGLE_UNVERIFIED"),
      appleUnverified: value("APPLE_UNVERIFIED"),
      googleUnavailable: value("GOOGLE_UNAVAILABLE"),
      appleUnavailable: value("APPLE_UNAVAILABLE"),
    }).toEqual(fixtures.words);
  });
});
