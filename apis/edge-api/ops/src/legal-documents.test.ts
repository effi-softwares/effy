// 128: every refusal of `make legal-docs`, with git, AWS and legal:check faked (contracts/publish-command.md).
import type { PublishedSet } from "@effy/legal-content/published";
import { describe, expect, it } from "vitest";

import {
  checkSets,
  publish,
  PublishConflict,
  type BuiltDocument,
  type LegalDocumentPorts,
} from "./legal-documents";

const doc = (slug: string, over: Partial<BuiltDocument> = {}): BuiltDocument => ({
  slug: slug as BuiltDocument["slug"],
  title: slug,
  category: "legal",
  audience: slug.startsWith("driver-") ? "driver" : "customer",
  order: 1,
  currentVersion: "v1",
  effectiveDate: "2026-12-01",
  body: `# ${slug}\n\nWords.`,
  ...over,
});

const DOCS = [doc("privacy-policy"), doc("terms-of-service", { order: 2 }), doc("driver-privacy"), doc("driver-terms", { order: 2 })];

const publishedOf = (audience: "customer" | "driver", docs: BuiltDocument[], revision = 5): PublishedSet => ({
  format: 1,
  audience,
  revision,
  commit: "old",
  documents: docs
    .filter((d) => d.audience === audience)
    .map((d) => ({
      slug: d.slug,
      title: d.title,
      category: d.category,
      order: d.order,
      version: d.currentVersion,
      effectiveDate: d.effectiveDate,
      body: d.body,
    })),
});

interface Fake extends LegalDocumentPorts {
  puts: { key: string; body: string; ifMatch?: string; ifNoneMatch?: "*" }[];
  invalidations: string[][];
  lines: string[];
  asked: string[];
}

function fake(
  opts: {
    docs?: BuiltDocument[];
    check?: string[];
    dirty?: string[];
    differs?: string[];
    published?: Partial<Record<"customer" | "driver", PublishedSet>>;
    now?: number;
    conflictOn?: string;
  } = {},
): Fake {
  const objects = new Map<string, { body: string; etag: string }>();
  for (const [aud, set] of Object.entries(opts.published ?? {})) {
    objects.set(`legal-documents/${aud}.json`, { body: JSON.stringify(set), etag: `"etag-${aud}"` });
  }
  const f: Fake = {
    puts: [],
    invalidations: [],
    lines: [],
    asked: [],
    runLegalCheck: async () => opts.check ?? [],
    builtDocuments: async () => opts.docs ?? DOCS,
    subsetError: (body) => (/^\|.*\|$/m.test(body) && !body.includes("---") ? "Table row without a separator row" : null),
    uncommitted: async (path) => {
      f.asked.push(`uncommitted ${path}`);
      return opts.dirty ?? [];
    },
    differsFromBranch: async (branch, path) => {
      f.asked.push(`differs ${branch} ${path}`);
      return opts.differs ?? [];
    },
    headCommit: async () => "abcdef0123456789abcdef0123456789abcdef01",
    ssmParameter: async (name) => {
      if (name.endsWith("/web/deploy_branch")) return "dev";
      if (name.endsWith("/media/bucket")) return "media-bucket";
      if (name.endsWith("/media/distribution_id")) return "E123";
      if (name.endsWith("/media/public_base_url")) return "https://media.dev.example.test";
      throw new Error(`unexpected parameter ${name}`);
    },
    getObject: async (_bucket, key) => objects.get(key) ?? null,
    putObject: async (input) => {
      if (opts.conflictOn === input.key) throw new PublishConflict("PreconditionFailed");
      f.puts.push({ key: input.key, body: input.body, ifMatch: input.ifMatch, ifNoneMatch: input.ifNoneMatch });
    },
    invalidate: async (_id, paths) => {
      f.invalidations.push(paths);
    },
    log: (line) => f.lines.push(line),
    nowMs: () => opts.now ?? 1_000_000_000,
  };
  return f;
}

async function refused(ports: Fake, env: "dev" | "prod" = "dev", ci = false): Promise<string> {
  const error = await publish(ports, env, { ci }).then(
    () => null,
    (e: unknown) => e,
  );
  expect(error, "the publish was refused").toBeInstanceOf(Error);
  expect(ports.puts, "nothing was put").toEqual([]);
  expect(ports.invalidations, "nothing was invalidated").toEqual([]);
  return (error as Error).message;
}

describe("make legal-docs - the refusals", () => {
  it("1: legal:check fails", async () => {
    const message = await refused(fake({ check: ["drift: the driver app's built-in legal-documents.json is stale"] }));
    expect(message).toContain("legal:check: drift: the driver app's built-in legal-documents.json is stale");
  });

  it("2: production refuses an unfilled gap that dev allows", async () => {
    const docs = [doc("privacy-policy", { body: "Effy Pty Ltd, ABN [ABN_NUMBER]." }), ...DOCS.slice(1)];
    expect(await refused(fake({ docs }), "prod")).toContain("privacy-policy (v1): unfilled [ABN_NUMBER]");
    const dev = fake({ docs });
    await publish(dev, "dev", { ci: false });
    expect(dev.puts).toHaveLength(2);
  });

  it("3: a line outside the Markdown the apps draw", async () => {
    const docs = [doc("driver-terms", { body: "| a | b |" }), ...DOCS.filter((d) => d.slug !== "driver-terms")];
    expect(await refused(fake({ docs }))).toContain("driver-terms (v1): outside the Markdown the apps draw");
  });

  it("4: uncommitted changes", async () => {
    const message = await refused(fake({ dirty: ["packages/legal-content/src/documents/driver-terms/v1.md"] }));
    expect(message).toContain("has uncommitted changes");
    expect(message).toContain("driver-terms/v1.md");
  });

  it("5: the Markdown differs from the website's branch", async () => {
    const message = await refused(fake({ differs: ["packages/legal-content/src/documents/privacy-policy/v3.md"] }));
    expect(message).toContain("differs from origin/dev (the website's branch)");
    expect(message).toContain("privacy-policy/v3.md");
  });

  it("6: a published document missing from the new set", async () => {
    const published = { driver: publishedOf("driver", [...DOCS, doc("driver-handbook", { order: 3 })]) };
    expect(await refused(fake({ published }))).toContain("driver-handbook: published to the driver app but missing from this set");
  });

  it("7: a version lower than the published one", async () => {
    const published = { customer: publishedOf("customer", [doc("privacy-policy", { currentVersion: "v3" }), DOCS[1]!]) };
    expect(await refused(fake({ published }))).toContain("privacy-policy: version v1 is lower than the published v3");
  });

  it("8: a set over 256 KB", async () => {
    const docs = [doc("driver-handbook", { body: "Words. ".repeat(40_000) }), ...DOCS];
    expect(await refused(fake({ docs }))).toMatch(/the driver set is \d+ bytes - over the 262144-byte limit/);
  });

  it("9: an audience the apps do not have", async () => {
    const docs = [...DOCS, doc("shop-terms", { audience: "shop" as BuiltDocument["audience"] })];
    expect(await refused(fake({ docs }))).toContain('shop-terms: audience "shop" is not customer or driver');
  });

  it("10: production refuses rewording under the same version and date; dev allows it", async () => {
    const published = { customer: publishedOf("customer", [doc("privacy-policy", { body: "Old words." }), DOCS[1]!]) };
    expect(await refused(fake({ published }), "prod")).toContain(
      "privacy-policy: a production wording change needs a new version or effective date",
    );
    const dev = fake({ published });
    await publish(dev, "dev", { ci: false });
    expect(dev.puts).toHaveLength(2);
    // A new effective date is enough in production.
    const redated = fake({ published, docs: [doc("privacy-policy", { effectiveDate: "2026-12-20" }), ...DOCS.slice(1)] });
    await publish(redated, "prod", { ci: false });
    expect(redated.puts).toHaveLength(2);
  });

  it("lists every problem at once", async () => {
    const docs = [doc("privacy-policy", { body: "[ABN_NUMBER]" }), ...DOCS.slice(1)];
    const message = await refused(fake({ docs, dirty: ["x.md"] }), "prod");
    expect(message).toContain("unfilled [ABN_NUMBER]");
    expect(message).toContain("has uncommitted changes");
  });

  it("--ci skips refusals 4 and 5 only", async () => {
    const ci = fake({ dirty: ["x.md"], differs: ["y.md"] });
    await publish(ci, "dev", { ci: true });
    expect(ci.asked).toEqual([]);
    expect(ci.puts).toHaveLength(2);
    expect(await refused(fake({ check: ["broken"] }), "dev", true)).toContain("legal:check: broken");
  });

  it("legal-docs-check asks neither git nor a published set", async () => {
    const ports = fake({ dirty: ["x.md"] });
    const { problems } = await checkSets(ports, { env: null, git: false, branch: null, published: null });
    expect(problems).toEqual([]);
    expect(ports.asked).toEqual([]);
  });
});

describe("make legal-docs - publishing", () => {
  it("a first publish: the clock as the revision, written only where nothing is", async () => {
    const ports = fake({ now: 1_765_000_000_123 });
    await publish(ports, "dev", { ci: false });
    expect(ports.puts.map((p) => [p.key, p.ifNoneMatch, p.ifMatch])).toEqual([
      ["legal-documents/customer.json", "*", undefined],
      ["legal-documents/driver.json", "*", undefined],
    ]);
    const set = JSON.parse(ports.puts[0]!.body) as PublishedSet;
    expect(set).toMatchObject({ format: 1, audience: "customer", revision: 1_765_000_000, commit: "abcdef0123456789abcdef0123456789abcdef01" });
    expect(set.documents.map((d) => d.slug)).toEqual(["privacy-policy", "terms-of-service"]);
    expect(ports.invalidations).toEqual([["/legal-documents/*"]]);
  });

  it("the revision is the published one + 1 when that is ahead of the clock", async () => {
    const published = { customer: publishedOf("customer", DOCS, 2_000_000_000), driver: publishedOf("driver", DOCS, 7) };
    const ports = fake({ published, now: 1_765_000_000_000 });
    await publish(ports, "dev", { ci: false });
    const [customer, driver] = ports.puts.map((p) => JSON.parse(p.body) as PublishedSet);
    expect(customer!.revision).toBe(2_000_000_001);
    expect(driver!.revision).toBe(1_765_000_000);
    expect(ports.puts.map((p) => p.ifMatch)).toEqual(['"etag-customer"', '"etag-driver"']);
  });

  it("another publish meanwhile: stop, say to run again, invalidate nothing", async () => {
    const ports = fake({ conflictOn: "legal-documents/driver.json" });
    const error = await publish(ports, "dev", { ci: false }).catch((e: unknown) => e as Error);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain("another publish ran while this one did - run again");
    expect((error as Error).message).toContain("customer was written");
    expect(ports.invalidations).toEqual([]);
  });

  it("logs what changed per audience, and how to check it", async () => {
    const published = {
      customer: publishedOf("customer", [doc("privacy-policy", { body: "Old words." }), DOCS[1]!]),
      driver: publishedOf("driver", DOCS),
    };
    const ports = fake({ published, now: 1_765_000_000_000 });
    await publish(ports, "dev", { ci: false });
    expect(ports.lines).toContain(
      "legal-docs: customer revision 1765000000 (commit abcdef012345), 2 documents; changed: privacy-policy",
    );
    expect(ports.lines).toContain("legal-docs: driver revision 1765000000 (commit abcdef012345), 2 documents; changed: none");
    expect(ports.lines).toContain("  check: curl -sI https://media.dev.example.test/legal-documents/driver.json");
  });

  it("refuses to publish over a file it cannot read", async () => {
    const ports = fake();
    ports.getObject = async () => ({ body: "<html>", etag: '"x"' });
    expect(await refused(ports)).toContain("is not readable JSON");
  });
});
