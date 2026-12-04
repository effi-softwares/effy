import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { CATALOG, type TemplateId } from "../src/catalog.js";
import { render } from "../src/render.js";

const here = dirname(fileURLToPath(import.meta.url));
const templatesDir = resolve(here, "../templates");
const identity = { sender: "x@y.z", replyToPublic: "hello@effyshopping.com", replyToInternal: "workspace-admin@effyshopping.com" };

async function fixturesOf(id: string): Promise<Record<string, unknown>> {
  return ((await import(resolve(templatesDir, id, "template.tsx"))).default as { fixtures: Record<string, unknown> }).fixtures;
}

const templateIds = () => Object.keys(CATALOG) as TemplateId[];

describe("the catalogue", () => {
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
