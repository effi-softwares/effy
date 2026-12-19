import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/**
 * 133 (R8): WHO DELIVERS AN ORDER IS `order.delivery_type`, read directly. It is written when the order is sold (the
 * intent's one statement) and by the store-review history that creates whole orders; nothing re-derives it from the day,
 * the estimate, a postcode or a package.
 */
const here = dirname(fileURLToPath(import.meta.url));
const edgeRoot = resolve(here, "..", "..", "..");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (name === "node_modules" || name === "dist" || name.startsWith(".")) return [];
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return sourceFiles(p);
    // Test fixtures (src/testing) write rows directly and ship in no service.
    return p.endsWith(".ts") && !p.endsWith(".test.ts") && !p.includes("/src/testing/") ? [p] : [];
  });
}

const strip = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*(\/\/|\*|--).*$/gm, "");
const files = sourceFiles(edgeRoot).map((f) => ({ file: relative(edgeRoot, f), body: strip(readFileSync(f, "utf8")) }));

describe("133 - who delivers is the order's own fact", () => {
  it("scanned the whole backend", () => {
    expect(files.length).toBeGreaterThan(400);
  });

  it("is written by the intent and by the review history only", () => {
    const writers = files
      .filter(({ body }) =>
        /UPDATE public\."order"[\s\S]{0,300}?SET[^;`]*\bdelivery_type\s*=/.test(body) ||
        /INSERT INTO public\."order"\s*\([^)]*\bdelivery_type\b/.test(body))
      .map(({ file }) => file)
      .sort();
    expect(writers).toEqual(["commerce/src/checkout/store.ts", "shared/src/review/demo-work.ts"]);
  });

  it("is never inferred from the day or the estimate being set", () => {
    const inferring = files
      .filter(({ body }) => /\b(delivery_date|courier_estimate)\s+IS\s+(NOT\s+)?NULL\b[^`]{0,80}\b(effy|courier)\b/i.test(body) ||
        /\b(deliveryDate|courierEstimate)\s*(===|!==)\s*null\s*\?\s*["'](effy|courier)["']/.test(body))
      .map(({ file }) => file);
    expect(inferring).toEqual([]);
  });

  it("no package carries a delivery method any more", () => {
    expect(files.filter(({ body }) => /\bdelivery_method\b/.test(body)).map(({ file }) => file)).toEqual([]);
  });
});
