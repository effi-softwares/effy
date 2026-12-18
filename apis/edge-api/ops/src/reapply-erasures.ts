// make reapply-erasures ENV=<env> SINCE=<YYYY-MM-DD> [APPLY=1]   after restoring a database backup
// make purge-old-labels ENV=<env> [APPLY=1]                      once: every courier label file (133 removed labels)
//
// 122. Run by the operator from a workstation; dry run unless --apply. Prints internal ids only.
// Uses the AWS command line rather than an SDK (as publish-app-updates.ts). Runbook: docs/runbooks/restore-a-backup.md.
import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { parseFlags, runTool, withDatabase } from "./db";
import { findBack, markDue, readLedger, type Db } from "./reapply-erasures.core";

const run = promisify(execFile);
const log = (line: string) => console.log(line);

async function aws(args: string[]): Promise<string> {
  const { stdout } = await run("aws", args, { env: process.env, maxBuffer: 64 << 20 });
  return stdout.trim();
}
const ssm = (name: string) => aws(["ssm", "get-parameter", "--name", name, "--query", "Parameter.Value", "--output", "text"]);

async function listKeys(bucket: string, prefix: string): Promise<string[]> {
  const text = await aws(["s3api", "list-objects-v2", "--bucket", bucket, "--prefix", prefix, "--query", "Contents[].Key", "--output", "json"]);
  return (text ? (JSON.parse(text) as string[] | null) : null) ?? [];
}

interface Version { Key: string; VersionId: string }
async function listVersions(bucket: string, prefix: string): Promise<Version[]> {
  const text = await aws(["s3api", "list-object-versions", "--bucket", bucket, "--prefix", prefix,
    "--query", "[Versions[].{Key:Key,VersionId:VersionId}, DeleteMarkers[].{Key:Key,VersionId:VersionId}]", "--output", "json"]);
  const [versions, markers] = JSON.parse(text || "[null,null]") as [Version[] | null, Version[] | null];
  return [...(versions ?? []), ...(markers ?? [])];
}

runTool("reapply-erasures", async () => {
  const [command, ...rest] = process.argv.slice(2);
  const flags = parseFlags(rest, { env: "string", since: "string", apply: "boolean" });
  const env = String(flags.env ?? "");
  if (!/^[a-z]+$/.test(env)) throw new Error("--env is required");
  const apply = flags.apply === true;

  if (command === "reapply") {
    const since = new Date(`${String(flags.since ?? "")}T00:00:00Z`);
    if (Number.isNaN(since.getTime())) throw new Error("--since YYYY-MM-DD is required: a day before the backup was taken");
    const bucket = await ssm(`/effy/${env}/customer/erasure_ledger_bucket`);
    const entries = await readLedger(
      { listKeys: (p) => listKeys(bucket, p), readObject: (k) => aws(["s3", "cp", `s3://${bucket}/${k}`, "-"]), log },
      since,
      new Date(),
    );
    await withDatabase(async (client) => {
      const db = client as unknown as Db;
      const { back, fine } = await findBack(db, entries);
      log(`reapply-erasures: ${entries.length} erased accounts listed; ${fine} are erased here; ${back.length} are back`);
      for (const id of back) log(`  ${id}`);
      if (back.length === 0) return;
      if (!apply) return log("dry run - nothing changed. Run again with APPLY=1");
      await markDue(db, back);
      log("marked due. accountErasure erases them on its next hourly run (Settings › Clean-ups); check it before opening the system");
    });
    return;
  }

  if (command === "labels") {
    const bucket = await ssm(`/effy/${env}/media/bucket`);
    const versions = await listVersions(bucket, "courier-label/");
    // 133: courier labels and consignments are gone, so nothing points at any stored label any more.
    const keys = new Set(versions.map((v) => v.Key));
    log(`purge-old-labels: ${keys.size} label files stored, all unused since 133 (${versions.length} versions)`);
    if (versions.length === 0) return;
    if (!apply) return log("dry run - nothing deleted. Run again with APPLY=1");
    for (const v of versions) await aws(["s3api", "delete-object", "--bucket", bucket, "--key", v.Key, "--version-id", v.VersionId]);
    log("deleted");
    return;
  }
  throw new Error("usage: reapply-erasures.ts reapply --env <env> --since <YYYY-MM-DD> [--apply] | labels --env <env> [--apply]");
});
