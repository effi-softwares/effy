import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/**
 * 131: ONE writer of a departed driver's erasure - `fleet/src/retention/repository.ts` writes `driver_erasure`,
 * `driver_erasure_hold` and the erasure columns, and is the only code that rewrites `admin.audit_log` (the scrub).
 */
const here = dirname(fileURLToPath(import.meta.url));
const apis = resolve(here, "../../..");
const WRITER = join("fleet", "src", "retention", "repository.ts");

function* sources(dir: string): Generator<string> {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry.startsWith(".")) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) yield* sources(full);
    else if (entry.endsWith(".ts") && !entry.endsWith(".test.ts")) yield full;
  }
}

/** Customer erasure (113/122) scrubs a customer's own audit rows; it is the one other rewrite, and touches no driver. */
const ALSO_SCRUBS_AUDIT = join("customer", "src", "erasure", "repository.ts");

const RULES: [string, RegExp][] = [
  ["writes driver_erasure*", /\b(INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+(public\.)?driver_erasure(_hold)?\b/i],
  ["rewrites the audit log", /\b(UPDATE|DELETE\s+FROM)\s+admin\.audit_log\b/i],
  ["sets an erasure column", /\b(personal_erased_at|anonymised_at|former_number)\s*=/i],
];

describe("131: a departed driver's data has one writer", () => {
  const files = [...sources(apis)].filter((f) => !f.endsWith(WRITER));

  it("scans real source", () => expect(files.length).toBeGreaterThan(300));

  it.each(RULES)("nothing else %s", (_what, re) => {
    const offences = files
      .flatMap((f) => readFileSync(f, "utf8").split("\n").map((line, i) => ({ f, line, i })))
      .filter(({ f, line }) => re.test(line) && !(f.endsWith(ALSO_SCRUBS_AUDIT) && /audit_log/.test(line)))
      .map(({ f, line, i }) => `${f.slice(apis.length + 1)}:${i + 1}  ${line.trim()}`);
    expect(offences).toEqual([]);
  });
});
