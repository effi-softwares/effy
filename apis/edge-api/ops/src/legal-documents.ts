// 128: checking and publishing the apps' documents - the logic behind `make legal-docs[-check]` and dev's
// legal-documents workflow (publish-legal-documents.ts is the command line). Git, AWS and the legal-content checks come
// in as [LegalDocumentPorts], so every refusal is tested without them. Contract:
// specs/128-in-app-documents/contracts/publish-command.md.
//
//   packages/legal-content/src/documents/<slug>/vN.md  →  s3://<media bucket>/legal-documents/<audience>.json
//                                                      →  https://media.<zone>/legal-documents/<audience>.json
import type { LegalDocument } from "@effy/legal-content";
import { buildPublishedSet, type PublishedAudience, type PublishedSet } from "@effy/legal-content/published";

import { APP_UPDATES_CACHE_CONTROL } from "./app-updates";

export const LEGAL_DOCUMENTS_PREFIX = "legal-documents";
/** A set larger than this is refused (8): a phone reads the whole file on every changed check. */
export const MAX_SET_BYTES = 262_144;
export const LEGAL_AUDIENCES: readonly PublishedAudience[] = ["customer", "driver"];
/** Where the Markdown lives: what "uncommitted" (4) and "differs from the website's branch" (5) are asked about. */
export const LEGAL_CONTENT_SRC = "packages/legal-content/src";

export type LegalEnv = "dev" | "prod";

export function isLegalEnv(value: string): value is LegalEnv {
  return value === "dev" || value === "prod";
}

/** An unfilled gap - the same pattern legal:check warns on. */
const GAP = /\[[A-Z][A-Z0-9_]{2,}\]/g;

/** A conditional write failed: someone published between our read and our write. */
export class PublishConflict extends Error {}

/** The fields of a built document the publish reads. */
export type BuiltDocument = Pick<
  LegalDocument,
  "slug" | "title" | "category" | "audience" | "order" | "currentVersion" | "effectiveDate" | "body"
>;

export interface PublishedFile {
  set: PublishedSet;
  etag: string;
}

export interface LegalDocumentPorts {
  /** legal:check's integrity and drift (no `--release`): its failure line, or none. */
  runLegalCheck(): Promise<string[]>;
  /** Every document, current version (`buildDocuments`). */
  builtDocuments(): Promise<BuiltDocument[]>;
  /** Why a body cannot be drawn by the apps (`parseMarkdown` threw), or null. */
  subsetError(body: string): string | null;
  /** Files under [path] git has not committed (or does not track). */
  uncommitted(path: string): Promise<string[]>;
  /** Files under [path] that differ from `origin/<branch>`, after fetching it. */
  differsFromBranch(branch: string, path: string): Promise<string[]>;
  headCommit(): Promise<string>;
  ssmParameter(name: string): Promise<string>;
  /** The object's text and ETag, or null when there is none. */
  getObject(bucket: string, key: string): Promise<{ body: string; etag: string } | null>;
  /** Throws [PublishConflict] when `ifMatch` / `ifNoneMatch` does not hold. */
  putObject(input: {
    bucket: string;
    key: string;
    body: string;
    contentType: string;
    cacheControl: string;
    commit: string;
    ifMatch?: string;
    ifNoneMatch?: "*";
  }): Promise<void>;
  invalidate(distributionId: string, paths: string[]): Promise<void>;
  log(line: string): void;
  nowMs(): number;
}

export function legalDocumentsKey(audience: PublishedAudience): string {
  return `${LEGAL_DOCUMENTS_PREFIX}/${audience}.json`;
}

function versionNumber(version: string): number {
  const n = Number.parseInt(version.replace(/^v/i, ""), 10);
  return Number.isFinite(n) ? n : 0;
}

export interface CheckInput {
  /** null for `legal-docs-check`: no environment, so no production-only refusals (2, 10). */
  env: LegalEnv | null;
  /** Ask git (4, 5). `legal-docs-check` and `--ci` do not. */
  git: boolean;
  /** The website's branch for 5; ignored without [git]. */
  branch: string | null;
  /** The published sets for 6, 7 and 10; null for `legal-docs-check`. An absent audience is a first publish. */
  published: Partial<Record<PublishedAudience, PublishedSet | null>> | null;
}

export interface CheckResult {
  problems: string[];
  built: BuiltDocument[];
}

/** Every problem refusals 1–10 find (the ones [input] asks for), each naming its document. Empty: it may be published. */
export async function checkSets(ports: LegalDocumentPorts, input: CheckInput): Promise<CheckResult> {
  const problems: string[] = [];

  // 1. legal:check - integrity, drift, links.
  for (const line of await ports.runLegalCheck()) problems.push(`legal:check: ${line}`);

  let built: BuiltDocument[];
  try {
    built = await ports.builtDocuments();
  } catch (e) {
    problems.push(`the documents could not be built: ${e instanceof Error ? e.message : String(e)}`);
    return { problems, built: [] };
  }

  for (const doc of built) {
    const where = `${doc.slug} (${doc.currentVersion})`;
    // 9. an audience the apps do not have.
    if (!(LEGAL_AUDIENCES as readonly string[]).includes(doc.audience)) {
      problems.push(`${doc.slug}: audience "${doc.audience}" is not customer or driver`);
    }
    // 3. a line the apps cannot draw.
    const subset = ports.subsetError(doc.body);
    if (subset) problems.push(`${where}: outside the Markdown the apps draw - ${subset}`);
    // 2. production: an unfilled gap in the current body (superseded versions are never published).
    if (input.env === "prod") {
      const gaps = [...new Set(doc.body.match(GAP) ?? [])];
      if (gaps.length) problems.push(`${where}: unfilled ${gaps.join(", ")} - production needs every gap filled`);
    }
  }

  const sets = LEGAL_AUDIENCES.flatMap((audience) => {
    try {
      // The largest the file can be: the longest revision and commit it will carry.
      return [buildPublishedSet(audience, built, { revision: Number.MAX_SAFE_INTEGER, commit: "0".repeat(40) })];
    } catch (e) {
      problems.push(`the ${audience} set could not be built: ${e instanceof Error ? e.message : String(e)}`);
      return [];
    }
  });

  // 8. too large for a phone to read on each change.
  for (const set of sets) {
    const bytes = Buffer.byteLength(JSON.stringify(set), "utf8");
    if (bytes > MAX_SET_BYTES) problems.push(`the ${set.audience} set is ${bytes} bytes - over the ${MAX_SET_BYTES}-byte limit`);
  }

  if (input.git) {
    // 4. the record of what went live is git: nothing uncommitted.
    const dirty = await ports.uncommitted(LEGAL_CONTENT_SRC);
    if (dirty.length) problems.push(`${LEGAL_CONTENT_SRC} has uncommitted changes - commit them first: ${dirty.join(", ")}`);
    // 5. the apps never say what the website does not.
    if (input.branch) {
      const differs = await ports.differsFromBranch(input.branch, LEGAL_CONTENT_SRC);
      if (differs.length) {
        problems.push(
          `${LEGAL_CONTENT_SRC} differs from origin/${input.branch} (the website's branch) - push it first: ${differs.join(", ")}`,
        );
      }
    }
  }

  if (input.published) {
    for (const set of sets) {
      const published = input.published[set.audience];
      if (!published) continue;
      const next = new Map(set.documents.map((d) => [d.slug, d]));
      for (const old of published.documents) {
        const now = next.get(old.slug);
        // 6. a publish never withdraws a document from the apps.
        if (!now) {
          problems.push(`${old.slug}: published to the ${set.audience} app but missing from this set - a document is never withdrawn by a publish`);
          continue;
        }
        // 7. never back to an older version.
        if (versionNumber(now.version) < versionNumber(old.version)) {
          problems.push(`${old.slug}: version ${now.version} is lower than the published ${old.version}`);
        }
        // 10. production: what a person agreed to is never reworded under the same version and date.
        if (
          input.env === "prod" &&
          now.version === old.version &&
          now.effectiveDate === old.effectiveDate &&
          now.body !== old.body
        ) {
          problems.push(`${old.slug}: a production wording change needs a new version or effective date`);
        }
      }
    }
  }

  return { problems, built };
}

/** The published file, or null when there is none (a first publish). Throws when it cannot be read. */
async function readPublished(ports: LegalDocumentPorts, bucket: string, audience: PublishedAudience): Promise<PublishedFile | null> {
  const key = legalDocumentsKey(audience);
  const object = await ports.getObject(bucket, key);
  if (!object) return null;
  let set: PublishedSet;
  try {
    set = JSON.parse(object.body) as PublishedSet;
  } catch {
    throw new Error(`nothing published: s3://${bucket}/${key} is not readable JSON - look at it by hand before publishing over it`);
  }
  if (set.audience !== audience || !Array.isArray(set.documents) || typeof set.revision !== "number") {
    throw new Error(`nothing published: s3://${bucket}/${key} is not a ${audience} set - look at it by hand before publishing over it`);
  }
  return { set, etag: object.etag };
}

/** The slugs that are new, or whose version or wording changed, since [published]. */
export function changedSlugs(next: PublishedSet, published: PublishedSet | null): string[] {
  const before = new Map((published?.documents ?? []).map((d) => [d.slug, d]));
  return next.documents
    .filter((d) => {
      const old = before.get(d.slug);
      return !old || old.version !== d.version || old.effectiveDate !== d.effectiveDate || old.body !== d.body;
    })
    .map((d) => d.slug);
}

/**
 * `make legal-docs ENV=<env>` (and, with [ci], dev's workflow). Refuses - sending nothing - on any problem
 * [checkSets] finds. Then writes each audience's set conditionally on what it read (a publish that ran meanwhile makes
 * this one stop) and clears the CDN's copy once, so phones see the change within minutes.
 */
export async function publish(ports: LegalDocumentPorts, env: LegalEnv, options: { ci: boolean }): Promise<void> {
  const branch = options.ci ? null : await ports.ssmParameter(`/effy/${env}/web/deploy_branch`);
  const bucket = await ports.ssmParameter(`/effy/${env}/media/bucket`);
  const distributionId = await ports.ssmParameter(`/effy/${env}/media/distribution_id`);
  const publicBase = await ports.ssmParameter(`/effy/${env}/media/public_base_url`);

  const files: Partial<Record<PublishedAudience, PublishedFile | null>> = {};
  for (const audience of LEGAL_AUDIENCES) files[audience] = await readPublished(ports, bucket, audience);

  const published = Object.fromEntries(LEGAL_AUDIENCES.map((a) => [a, files[a]?.set ?? null]));
  const { problems, built } = await checkSets(ports, { env, git: !options.ci, branch, published });
  if (problems.length) throw new Error(`nothing published:\n  ${problems.join("\n  ")}`);

  const commit = await ports.headCommit();
  const clock = Math.floor(ports.nowMs() / 1000);
  const written: string[] = [];
  for (const audience of LEGAL_AUDIENCES) {
    const file = files[audience] ?? null;
    // Above anything a phone holds, even after the bucket was recreated: the clock in seconds is never behind it.
    const revision = Math.max((file?.set.revision ?? 0) + 1, clock);
    const set = buildPublishedSet(audience, built, { revision, commit });
    const key = legalDocumentsKey(audience);
    try {
      await ports.putObject({
        bucket,
        key,
        body: JSON.stringify(set),
        contentType: "application/json",
        cacheControl: APP_UPDATES_CACHE_CONTROL,
        commit,
        ...(file ? { ifMatch: file.etag } : { ifNoneMatch: "*" as const }),
      });
    } catch (e) {
      if (e instanceof PublishConflict) {
        const done = written.length ? ` (${written.join(", ")} was written and is complete on its own)` : "";
        throw new Error(`another publish ran while this one did - run again${done}`);
      }
      throw e;
    }
    written.push(audience);
    const changed = changedSlugs(set, file?.set ?? null);
    ports.log(
      `legal-docs: ${audience} revision ${revision} (commit ${commit.slice(0, 12)}), ${set.documents.length} documents; ` +
        `changed: ${changed.length ? changed.join(", ") : "none"}`,
    );
    ports.log(`  check: curl -sI ${publicBase}/${key}`);
  }
  await ports.invalidate(distributionId, [`/${LEGAL_DOCUMENTS_PREFIX}/*`]);
  ports.log(`legal-docs: published to ${env}; phones see it within a few minutes`);
}
