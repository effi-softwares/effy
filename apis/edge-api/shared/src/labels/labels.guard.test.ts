import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/**
 * One writer each (`package_handover`: handovers.ts; `label_read`: reads.ts; `label_print`: the shop's
 * parcels repository; `tax_document`: documents), none updated or deleted; every `shop_fulfillment`
 * writer creates bag 1; every hand-over judges completeness via `expectedParcels` + `accountFor`.
 */
const here = dirname(fileURLToPath(import.meta.url));
const services = resolve(here, "../../..");
const SKIP = new Set(["node_modules", "build", "dist", ".serverless", "generated"]);

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const path = resolve(dir, name);
    if (statSync(path).isDirectory()) files(path, out);
    // Test fixtures (src/testing) write rows directly and ship in no service.
    else if (name.endsWith(".ts") && !/\.(test|spec)\.ts$/.test(name) && !path.includes("/src/testing/")) out.push(path);
  }
  return out;
}
const strip = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*(\/\/|--).*$/gm, "");
const sources = files(services).map((f) => ({ file: relative(services, f), src: strip(readFileSync(f, "utf8")) }));
const writers = (table: string) =>
  sources.filter((s) => new RegExp(`INSERT INTO\\s+public\\.${table}\\b`).test(s.src)).map((s) => s.file).sort();
const changers = (table: string) =>
  sources.filter((s) => new RegExp(`(UPDATE\\s+public\\.${table}\\b|DELETE FROM\\s+public\\.${table}\\b)`).test(s.src)).map((s) => s.file);

describe("096 — the bag record's one writers", () => {
  it("scans the services", () => expect(sources.length).toBeGreaterThan(300));

  it("package_handover is written by labels/handovers.ts only", () =>
    expect(writers("package_handover")).toEqual(["shared/src/labels/handovers.ts"]));

  it("label_read is written by labels/reads.ts only", () => expect(writers("label_read")).toEqual(["shared/src/labels/reads.ts"]));

  it("label_print is written by the shop's parcels repository only", () =>
    expect(writers("label_print")).toEqual(["shop/src/parcels/repository.ts"]));

  it("tax_document is written by the documents module only", () =>
    expect(writers("tax_document")).toEqual(["shared/src/documents/tax-invoice.ts"]));

  it("every writer of shop_fulfillment gives its packages bag 1 (createFirstParcels) — no trigger does it", () => {
    const fanOut = sources.filter((s) => /INSERT INTO\s+public\.shop_fulfillment\b/.test(s.src));
    expect(fanOut.length).toBeGreaterThan(0);
    expect(fanOut.filter((s) => !/\bcreateFirstParcels\(/.test(s.src)).map((s) => s.file)).toEqual([]);
  });

  it.each(["label_read", "label_print", "tax_document", "package_handover"])("%s is never updated or deleted", (table) =>
    expect(changers(table)).toEqual([]));

  /**
   * 134: the callers of the one read and hand-over writers are named - the warehouse's pack scan (parcels), Sent by
   * courier (one hand-over per bag) and the returned-bags scan - plus back-office's lookup, and (135) the driver's steps
   * on a route. A new caller is a decision.
   */
  it("the read and hand-over writers are called from the named places only", () => {
    const callers = sources
      .filter((s) => /\b(recordHandovers|recordReads)\(/.test(s.src) && !/^shared\/src\/labels\//.test(s.file))
      .map((s) => s.file)
      .sort();
    expect(callers).toEqual([
      "orders/src/lookup/service.ts",
      "shared/src/routing/steps.ts",
      "shop/src/courier/repository.ts",
      "shop/src/parcels/repository.ts",
      "shop/src/returns/repository.ts",
    ]);
  });

  /** A shop sees its own bags' records but never a driver's name. */
  it("no shop route reads a driver's name alongside a read or hand-over", () => {
    const leaking = sources
      .filter((s) => /^shop\//.test(s.file) && /public\.(package_handover|label_read)\b/.test(s.src))
      .filter((s) => /JOIN\s+public\.driver\b/.test(s.src))
      .map((s) => s.file);
    expect(leaking).toEqual([]);
  });
});
