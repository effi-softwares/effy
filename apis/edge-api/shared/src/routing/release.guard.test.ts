import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/**
 * 135 R7: every writer that changes an order so it can't go on its route takes it off first - the warehouse's reopen,
 * the one cancellation, the one day writer, and back-office's move to waiting.
 */
const here = dirname(fileURLToPath(import.meta.url));
const services = resolve(here, "../../..");
const CALLERS = [
  "shop/src/fulfillments/repository.ts",
  "shared/src/payments/refunds/repository.ts",
  "shared/src/delivery/day-change.ts",
];

describe("135 — leaving a route has one way in", () => {
  it.each(CALLERS)("%s calls releaseOrder", (file) => {
    const src = readFileSync(resolve(services, file), "utf8");
    expect(src).toMatch(/\breleaseOrder\(/);
  });

  /** Back-office's move to waiting (R8) takes the drop off through the store and drops the pickups it no longer needs. */
  it("the fleet move takes a drop off through the store", () => {
    const src = readFileSync(resolve(services, "shared/src/routing/dispatch.ts"), "utf8");
    expect(src).toMatch(/removeStop\(tx, stopId, "moved"\)/);
    expect(src).toMatch(/removeUnneededPickups\(tx, from\.id, "moved"\)/);
  });
});
