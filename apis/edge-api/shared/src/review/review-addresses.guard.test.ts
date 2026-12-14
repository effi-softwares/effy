import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { REVIEW_ACCOUNTS } from "@effy/shared-types";

import { EDGE_API_DIR } from "../lib/serverless-stacks";

/**
 * 129 amendment B (constitution v4.6.0): six addresses - ordinary people's names on effyshopping.com, two review sets of a
 * customer and two drivers - are approved for the store review accounts ONLY. They are written once
 * (`@effy/shared-types/review-access.ts`) and named only where the operator reads them. The first version's four
 * `hello+` review addresses are retired: they may stay only in the history that records them, and no other `hello+`
 * address is approved at all.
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
/** Where the retired hello+ review addresses may still be read: the records of what was built and decided. */
const HISTORY = ["specs/129-store-review-access/", ".specify/memory/constitution.md", "FEATURE-HISTORY.md", "docs/store-submission/review-access.md"];
const PLUS = /hello\+[a-z0-9-]+@effyshopping\.com/gi;

function trackedFiles(): string[] {
  // Tracked and untracked-but-not-ignored, so a file being written now is checked too.
  const out = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: REPO, encoding: "utf8" });
  return out.split("\n").filter((f) => f && !/\.(png|jpe?g|webp|gif|ico|pdf|ttf|woff2?|jar|apk|aab|zip|lock)$/i.test(f));
}

function read(file: string): string | null {
  try {
    return readFileSync(resolve(REPO, file), "utf8");
  } catch {
    return null;
  }
}

describe("the six review addresses (129 amendment B)", () => {
  const approved = REVIEW_ACCOUNTS.map((a) => a.address.toLowerCase());
  const files = trackedFiles();
  const texts = files.map((file) => ({ file, text: read(file)?.toLowerCase() ?? "" }));

  it("are six, each once", () => {
    expect(new Set(approved).size).toBe(6);
  });

  it("are written only where they are allowed", () => {
    const elsewhere = texts.flatMap(({ file, text }) =>
      approved.filter((a) => text.includes(a) && !ALLOWED.some((p) => file === p || file.startsWith(p))).map((a) => `${file}: ${a}`),
    );
    expect(elsewhere).toEqual([]);
  });

  it("no hello+ address appears anywhere but in the history of the first version", () => {
    const hits = texts.flatMap(({ file, text }) => [...text.matchAll(PLUS)].map((m) => ({ file, address: m[0] })));
    expect(hits.filter((h) => !HISTORY.some((p) => h.file === p || h.file.startsWith(p))).map((h) => `${h.file}: ${h.address}`)).toEqual([]);
  });

  it("found them (the guard must not pass vacuously)", () => {
    const home = texts.find((t) => t.file === "packages/shared-types/src/review-access.ts")?.text ?? "";
    expect(approved.every((a) => home.includes(a))).toBe(true);
  });
});
