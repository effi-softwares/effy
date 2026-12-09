import { describe, expect, it } from "vitest";

import { grantItemOf } from "./grants";

describe("the review grant (129)", () => {
  const ends = new Date("2026-12-20T12:59:59.999Z");

  it("opens only while marked, on, and with a code", () => {
    expect(grantItemOf({ sub: "s", marked: true, digest: "d".repeat(64), endsAt: ends })).toEqual({
      digest: "d".repeat(64), expiresAt: Math.floor(ends.getTime() / 1000),
    });
  });

  it("is closed while off or without a code, and absent when unmarked", () => {
    expect(grantItemOf({ sub: "s", marked: true, digest: "d".repeat(64), endsAt: null })).toEqual({ digest: "", expiresAt: 0 });
    expect(grantItemOf({ sub: "s", marked: true, digest: null, endsAt: ends })).toEqual({ digest: "", expiresAt: 0 });
    expect(grantItemOf({ sub: "s", marked: false, digest: "d".repeat(64), endsAt: ends })).toBeNull();
  });
});
