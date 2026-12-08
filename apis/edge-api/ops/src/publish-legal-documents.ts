// make legal-docs-check             → tsx src/publish-legal-documents.ts check
// make legal-docs ENV=<env>          → tsx src/publish-legal-documents.ts publish --env <env>
// .github/workflows/legal-documents.yml → tsx src/publish-legal-documents.ts publish --env dev --ci
//
// 128: the apps' documents. Run by the operator from a workstation on their own AWS credentials (AWS_PROFILE), or by
// dev's workflow on its short-lived role. Uses the AWS and git command lines, as publish-app-updates.ts does: a handful
// of calls, no new dependency. Contract: specs/128-in-app-documents/contracts/publish-command.md.
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { MarkdownSubsetError, parseMarkdown } from "@effy/legal-content";
import { buildDocuments } from "@effy/legal-content/published";

import { parseFlags, runTool } from "./db";
import { checkSets, isLegalEnv, publish, PublishConflict, type LegalDocumentPorts } from "./legal-documents";

const run = promisify(execFile);
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");

async function out(cmd: string, args: string[]): Promise<string> {
  const { stdout } = await run(cmd, args, { cwd: repoRoot, env: process.env, maxBuffer: 8 << 20 });
  return stdout.trim();
}

/** The AWS command line's error text (its stderr), for telling one failure from another. */
function stderrOf(e: unknown): string {
  const err = e as { stderr?: string; message?: string };
  return `${err.stderr ?? ""} ${err.message ?? ""}`;
}

const lines = (text: string) => text.split("\n").map((l) => l.trim()).filter(Boolean);

const ports: LegalDocumentPorts = {
  runLegalCheck: async () => {
    try {
      await run("node", ["scripts/check.mjs"], { cwd: join(repoRoot, "packages/legal-content"), env: process.env });
      return [];
    } catch (e) {
      const failed = lines(stderrOf(e)).filter((l) => l.startsWith("legal:check FAILED"));
      return failed.length ? failed.map((l) => l.replace(/^legal:check FAILED - /, "")) : [stderrOf(e).trim()];
    }
  },
  builtDocuments: async () => buildDocuments(),
  subsetError: (body) => {
    try {
      parseMarkdown(body);
      return null;
    } catch (e) {
      if (e instanceof MarkdownSubsetError) return e.message;
      throw e;
    }
  },
  uncommitted: async (path) => {
    const status = await out("git", ["status", "--porcelain", "--untracked-files=all", "--", path]);
    return lines(status).map((l) => l.slice(3));
  },
  differsFromBranch: async (branch, path) => {
    await out("git", ["fetch", "--quiet", "origin", branch]);
    return lines(await out("git", ["diff", "--name-only", "HEAD", `origin/${branch}`, "--", path]));
  },
  headCommit: () => out("git", ["rev-parse", "HEAD"]),
  ssmParameter: (name) => out("aws", ["ssm", "get-parameter", "--name", name, "--query", "Parameter.Value", "--output", "text"]),
  getObject: async (bucket, key) => {
    const dir = await mkdtemp(join(tmpdir(), "legal-documents-"));
    const file = join(dir, "body.json");
    try {
      const meta = JSON.parse(await out("aws", ["s3api", "get-object", "--bucket", bucket, "--key", key, file])) as { ETag: string };
      return { body: await readFile(file, "utf8"), etag: meta.ETag };
    } catch (e) {
      // NoSuchKey - or AccessDenied, which is how S3 answers a missing key to a caller without s3:ListBucket (the dev
      // workflow's role, deliberately). Either way this is a first publish, and the write below is `--if-none-match *`:
      // if a file is there after all, S3 refuses it and nothing is published.
      if (/NoSuchKey|AccessDenied|\(404\)|\(403\)/.test(stderrOf(e))) return null;
      throw e;
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  },
  putObject: async ({ bucket, key, body, contentType, cacheControl, commit, ifMatch, ifNoneMatch }) => {
    const dir = await mkdtemp(join(tmpdir(), "legal-documents-"));
    const file = join(dir, "body.json");
    try {
      await writeFile(file, body);
      await out("aws", [
        "s3api", "put-object",
        "--bucket", bucket,
        "--key", key,
        "--body", file,
        "--content-type", contentType,
        "--cache-control", cacheControl,
        "--metadata", `commit=${commit}`,
        ...(ifMatch ? ["--if-match", ifMatch] : []),
        ...(ifNoneMatch ? ["--if-none-match", ifNoneMatch] : []),
      ]);
    } catch (e) {
      if (/PreconditionFailed|ConditionalRequestConflict|\(412\)|\(409\)/.test(stderrOf(e))) throw new PublishConflict(key);
      throw e;
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  },
  invalidate: async (distributionId, paths) => {
    await out("aws", ["cloudfront", "create-invalidation", "--distribution-id", distributionId, "--paths", ...paths]);
  },
  log: (line) => console.log(line),
  nowMs: () => Date.now(),
};

runTool("legal-docs", async () => {
  const [command, ...rest] = process.argv.slice(2);
  if (command === "check") {
    const { problems, built } = await checkSets(ports, { env: null, git: false, branch: null, published: null });
    if (problems.length) throw new Error(`a publish would refuse:\n  ${problems.join("\n  ")}`);
    console.log(`legal-docs: OK - ${built.length} documents may be published (git, the published sets and production gaps are checked at publish)`);
    return;
  }
  if (command !== "publish") throw new Error("usage: publish-legal-documents.ts check | publish --env <dev|prod> [--ci]");

  const flags = parseFlags(rest, { env: "string", ci: "boolean" });
  const env = String(flags.env ?? "");
  if (!isLegalEnv(env)) throw new Error(`--env must be dev or prod (got "${env}")`);
  if (flags.ci === true && env !== "dev") throw new Error("--ci is for dev's workflow only: production is published by a person");
  await publish(ports, env, { ci: flags.ci === true });
});
