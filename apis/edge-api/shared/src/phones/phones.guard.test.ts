import { describe, expect, it } from "vitest";

import { edgeSources } from "../lib/edge-sources";

/**
 * 124: registered phones, their codes, drivers' PINs and phone sessions have ONE writer, `shared/src/phones/`. A second
 * one could accept a PIN without counting it, or end a session without ending the token. And nothing there may log a
 * PIN: the folder has no logger at all.
 */
const TABLES = "shared_phone|phone_registration_code|driver_pin|phone_session|phone_pin_attempt|phone_pin_grant|phone_request_nonce";
const WRITE = new RegExp(`\\b(INSERT\\s+INTO|UPDATE|DELETE\\s+FROM)\\s+(public\\.)?(${TABLES})\\b`, "i");
const SIGNED_OUT = /UPDATE\s+public\.driver\b[^`;]*\bsigned_out_before\s*=/i;
const HASH = /\b(pin_hash|pin_salt)\b/;
const LOGS = /\b(logger|log|console)\.(trace|debug|info|warn|error|log)\(/;

type File = { file: string; text: string };
const outside = (files: File[], re: RegExp) => files.filter((f) => re.test(f.text) && !f.file.startsWith("shared/src/phones/")).map((f) => f.file).sort();

describe("shared driver phones have one writer (124)", () => {
  const files = edgeSources();

  it("found the module (the guard must not pass vacuously)", () => {
    expect(files.filter((f) => f.file.startsWith("shared/src/phones/") && WRITE.test(f.text)).length).toBeGreaterThanOrEqual(4);
  });

  it("nothing else writes its tables, or ends a driver's tokens", () => {
    expect(outside(files, WRITE)).toEqual([]);
    expect(outside(files, SIGNED_OUT)).toEqual([]);
  });

  it("nothing else reads a PIN's hash or salt", () => {
    expect(outside(files, HASH)).toEqual([]);
  });

  it("the module never logs", () => {
    expect(files.filter((f) => f.file.startsWith("shared/src/phones/") && LOGS.test(f.text)).map((f) => f.file)).toEqual([]);
  });

  it("is proven by breaking it", () => {
    const broken = [
      { file: "driver/src/x.ts", text: "UPDATE public.driver_pin SET failed_count = 0" },
      { file: "fleet/src/y.ts", text: "UPDATE public.driver SET status = $2, signed_out_before = now()" },
      { file: "fleet/src/z.ts", text: "SELECT pin_hash FROM public.driver_pin" },
    ];
    expect(outside(broken, WRITE)).toEqual(["driver/src/x.ts"]);
    expect(outside(broken, SIGNED_OUT)).toEqual(["fleet/src/y.ts"]);
    expect(outside(broken, HASH)).toEqual(["fleet/src/z.ts"]);
  });
});
