import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { REVIEW_ACCOUNTS } from "@effy/shared-types";

import { EDGE_API_DIR } from "../lib/serverless-stacks";

/**
 * 129 (constitution v4.4.0): four plus-addresses on hello@ are approved for the store review accounts ONLY. They are
 * written once (`@effy/shared-types/review-access.ts`) and named only where the operator reads them; any other `hello+`
 * address is an address nobody approved.
 */
const REPO = resolve(EDGE_API_DIR, "../..");
const ALLOWED = [
  "packages/shared-types/src/review-access.ts",
  "docs/store-submission/",
  "specs/129-store-review-access/",
  ".specify/memory/constitution.md",
  "CLAUDE.md",
  "FEATURE-HISTORY.md",
];
const PLUS = /hello\+[a-z0-9-]+@effyshopping\.com/gi;

function trackedFiles(): string[] {
  // Tracked and untracked-but-not-ignored, so a file being written now is checked too.
  const out = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: REPO, encoding: "utf8" });
  return out.split("\n").filter((f) => f && !/\.(png|jpe?g|webp|gif|ico|pdf|ttf|woff2?|jar|apk|aab|zip|lock)$/i.test(f));
}

describe("the four review addresses (129)", () => {
  const approved = new Set(REVIEW_ACCOUNTS.map((a) => a.address.toLowerCase()));
  const files = trackedFiles();
  const hits = files.flatMap((file) => {
    let text: string;
    try {
      text = readFileSync(resolve(REPO, file), "utf8");
    } catch {
      return [];
    }
    return [...text.matchAll(PLUS)].map((m) => ({ file, address: m[0].toLowerCase() }));
  });

  it("are the only hello+ addresses anywhere", () => {
    expect(hits.filter((h) => !approved.has(h.address))).toEqual([]);
  });

  it("are written only where they are allowed", () => {
    const elsewhere = hits.filter((h) => !ALLOWED.some((a) => h.file === a || h.file.startsWith(a)));
    expect(elsewhere.map((h) => `${h.file}: ${h.address}`)).toEqual([]);
  });

  it("found them (the guard must not pass vacuously)", () => {
    expect(hits.some((h) => h.file === "packages/shared-types/src/review-access.ts")).toBe(true);
  });
});
