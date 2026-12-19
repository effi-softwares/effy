// make reapply-erasures ENV=<env> SINCE=<YYYY-MM-DD> [APPLY=1]   after restoring a database backup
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

  throw new Error("usage: reapply-erasures.ts reapply --env <env> --since <YYYY-MM-DD> [--apply]");
});
