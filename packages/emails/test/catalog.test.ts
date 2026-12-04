import { readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { CATALOG, templateIds } from "../src/catalog.js";
import { render } from "../src/render.js";

const here = dirname(fileURLToPath(import.meta.url));
const templatesDir = resolve(here, "../templates");
const identity = { sender: "x@y.z", replyToPublic: "hello@effyshopping.com", replyToInternal: "workspace-admin@effyshopping.com" };

async function fixturesOf(id: string): Promise<Record<string, unknown>> {
  return ((await import(resolve(templatesDir, id, "template.tsx"))).default as { fixtures: Record<string, unknown> }).fixtures;
}

describe("the catalogue", () => {
  it("has a sending policy for exactly the templates there are", () => {
    const folders = readdirSync(templatesDir).filter((d) => !d.startsWith("_")).sort();
    expect(templateIds().sort()).toEqual(folders);
  });

  it("ids are valid SES tag values, since the id is the tag", () => {
    for (const id of templateIds()) expect(id).toMatch(/^[a-z][a-z0-9-]{0,255}$/);
  });

  it("⚠ keeps every Cognito-sent email inside the CustomMessage limit (20,000 characters)", async () => {
    for (const id of templateIds().filter((t) => CATALOG[t].sentBy === "cognito")) {
      for (const audience of CATALOG[id].audiences) {
        const r = render(id, { code: "{####}" } as never, audience, identity);
        expect(r.html.length, `${id} for ${audience}`).toBeLessThan(20_000);
        expect(r.subject.length).toBeLessThan(140);
      }
    }
  });

  it("renders every fixture of every template for every audience it is addressed to", async () => {
    for (const id of templateIds()) {
      for (const [name, data] of Object.entries(await fixturesOf(id))) {
        for (const audience of CATALOG[id].audiences) {
          const r = render(id, data as never, audience, identity);
          expect(r.text.length, `${id}.${name}`).toBeGreaterThan(80);
          expect(r.html.length, `${id}.${name}`).toBeLessThan(97_000);
        }
      }
    }
  });
});
