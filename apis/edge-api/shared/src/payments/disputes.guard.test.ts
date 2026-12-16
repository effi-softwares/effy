import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/**
 * 130: ONE writer of the dispute tables - `payments/disputes.ts`. The history and the money movements are append-only:
 * nothing anywhere updates or deletes them. A source scan over every service, failing with the file.
 */
const here = dirname(fileURLToPath(import.meta.url));
const apis = resolve(here, "../../..");
const WRITER = join("shared", "src", "payments", "disputes.ts");

function* sources(dir: string): Generator<string> {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry.startsWith(".")) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) yield* sources(full);
    else if (entry.endsWith(".ts") && !entry.endsWith(".test.ts")) yield full;
  }
}

const WRITE = /\b(INSERT\s+INTO|UPDATE|DELETE\s+FROM|TRUNCATE)\s+(public\.)?payment_dispute(_event|_movement)?\b/i;
const CHANGE_APPEND_ONLY = /\b(UPDATE|DELETE\s+FROM|TRUNCATE)\s+(public\.)?payment_dispute_(event|movement)\b/i;

describe("130: the dispute tables have one writer", () => {
  const files = [...sources(apis)];

  it("scans real source", () => {
    expect(files.length).toBeGreaterThan(300);
    expect(files.some((f) => f.endsWith(WRITER))).toBe(true);
  });

  it("writes them only in payments/disputes.ts", () => {
    const offences = files
      .filter((f) => !f.endsWith(WRITER))
      .flatMap((f) => readFileSync(f, "utf8").split("\n").map((line, i) => ({ f, line, i })))
      .filter(({ line }) => WRITE.test(line))
      .map(({ f, line, i }) => `${f.slice(apis.length + 1)}:${i + 1}  ${line.trim()}`);
    expect(offences).toEqual([]);
  });

  it("never updates or deletes the history or the money movements", () => {
    const offences = files
      .flatMap((f) => readFileSync(f, "utf8").split("\n").map((line, i) => ({ f, line, i })))
      .filter(({ line }) => CHANGE_APPEND_ONLY.test(line))
      .map(({ f, line, i }) => `${f.slice(apis.length + 1)}:${i + 1}  ${line.trim()}`);
    expect(offences).toEqual([]);
  });
});
