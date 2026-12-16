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
});
