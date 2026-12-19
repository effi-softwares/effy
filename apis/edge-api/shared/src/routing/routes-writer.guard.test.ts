import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/**
 * 135 R5: runs, routes, stops, the waiting list, failed drops and drivers' locations are written only by
 * `@effy/edge-shared/routing` (the store, the step writers, returns, release, location); a driver's location is also
 * cleared by the one duty writer.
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

const TABLES = ["route", "route_stop", "delivery_run", "delivery_run_waiting", "delivery_attempt", "driver_location"];
const writes = (table: string) => new RegExp(`(INSERT INTO|UPDATE|DELETE FROM)\\s+public\\.${table}\\b`);

describe("135 — runs, routes and stops have one writer", () => {
  it("scans the services", () => expect(sources.length).toBeGreaterThan(300));

  it.each(TABLES.filter((t) => t !== "driver_location" && t !== "delivery_attempt"))("%s is written only inside shared/src/routing/", (table) => {
    const writers = sources.filter((s) => writes(table).test(s.src)).map((s) => s.file);
    expect(writers.filter((f) => !f.startsWith("shared/src/routing/"))).toEqual([]);
  });

  it("delivery_attempt is inserted by the fail step only; erasure and the photo clean-up only clear what they must", () => {
    const inserts = sources.filter((s) => /INSERT INTO\s+public\.delivery_attempt\b/.test(s.src)).map((s) => s.file);
    expect(inserts).toEqual(["shared/src/routing/steps.ts"]);
    const changers = sources.filter((s) => /(UPDATE|DELETE FROM)\s+public\.delivery_attempt\b/.test(s.src)).map((s) => s.file).sort();
    expect(changers).toEqual(["customer/src/erasure/photos.ts", "customer/src/erasure/repository.ts"]);
  });

  it("driver_location is written and forgotten only by routing/location.ts", () => {
    const writers = sources.filter((s) => writes("driver_location").test(s.src)).map((s) => s.file).sort();
    expect(writers.filter((f) => f !== "shared/src/routing/location.ts")).toEqual([]);
  });
});
