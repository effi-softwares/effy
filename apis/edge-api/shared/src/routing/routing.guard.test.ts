import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/** 135 R1, FR-018: the route engine is pure - no database, logger or network, no clock, no randomness. */
const here = dirname(fileURLToPath(import.meta.url));
const PURE = ["engine.ts", "geo.ts", "sweep.ts", "route.ts", "improve.ts", "types.ts"];
const strip = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

describe("the route engine is pure (135)", () => {
  it.each(PURE)("%s imports only the engine's own modules", (file) => {
    const src = strip(readFileSync(resolve(here, file), "utf8"));
    const imports = [...src.matchAll(/from\s+["']([^"']+)["']/g)].map((m) => m[1]!);
    for (const i of imports) expect(i, `${file} imports ${i}`).toMatch(/^\.\/(engine|geo|sweep|route|improve|types)$/);
  });

  it.each(PURE)("%s reads no clock and draws no random number", (file) => {
    const src = strip(readFileSync(resolve(here, file), "utf8"));
    expect(src).not.toMatch(/Date\.now|new Date\(|Math\.random|performance\.now|process\.env/);
  });
});
