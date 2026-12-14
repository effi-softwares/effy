// The review grants the auth triggers read (129 research R1; contracts/auth-review-code.md): ONE item per marked review
// driver in 035's DynamoDB table, written ONLY here, always from Postgres (the source of truth). The trigger has 5 s and
// no Postgres, so it reads this mirror. `expiresAt` is the driver's own set's end while that set is on and has a code, else 0
// (closed: no code works and no email is sent). Amendment B: the digest is the set's code, which both its drivers share. Also reads the sign-ins the trigger recorded.
import { REVIEW_LIST_CAP } from "@effy/shared-types";

import type { Queryable } from "../lib/db";
import { getSecretString } from "../lib/secrets";
import { signAwsPost } from "../lib/sigv4";

import { grantKey, reviewDigest, usePk } from "./digest";

const CALL_TIMEOUT_MS = 3_000;

export interface GrantDeps {
  fetch?: typeof fetch;
  env?: NodeJS.ProcessEnv;
  now?: () => number;
}

type Action = "PutItem" | "DeleteItem" | "Query" | "GetItem";

async function dynamo(action: Action, input: Record<string, unknown>, deps: GrantDeps): Promise<Record<string, unknown>> {
  const env = deps.env ?? process.env;
  const region = env.AWS_REGION;
  const table = env.OTP_TABLE_NAME;
  if (!region || !table) throw new Error("review grants: AWS_REGION and OTP_TABLE_NAME are required");
  const host = `dynamodb.${region}.amazonaws.com`;
  const body = JSON.stringify({ TableName: table, ...input });
  const headers = signAwsPost(
    { service: "dynamodb", host, path: "/", region, body, headers: { "content-type": "application/x-amz-json-1.0", "x-amz-target": `DynamoDB_20120810.${action}` } },
    { accessKeyId: env.AWS_ACCESS_KEY_ID ?? "", secretAccessKey: env.AWS_SECRET_ACCESS_KEY ?? "", sessionToken: env.AWS_SESSION_TOKEN },
    new Date((deps.now ?? Date.now)()),
  );
  const res = await (deps.fetch ?? fetch)(`https://${host}/`, { method: "POST", headers, body, signal: AbortSignal.timeout(CALL_TIMEOUT_MS) });
  const answer = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (res.status !== 200) throw new Error(`review grants: ${action} answered ${res.status}`);
  return answer;
}

function poolId(env: NodeJS.ProcessEnv = process.env): string {
  const id = env.DRIVER_USER_POOL_ID;
  if (!id) throw new Error("review grants: DRIVER_USER_POOL_ID is not set");
  return id;
}

/** The OTP key, as the auth service reads it (a bare string or `{"key": "..."}`). */
export async function otpKey(env: NodeJS.ProcessEnv = process.env): Promise<string> {
  const arn = env.OTP_HMAC_SECRET_ARN;
  if (!arn) throw new Error("review grants: OTP_HMAC_SECRET_ARN is not set");
  const raw = await getSecretString(arn);
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (typeof parsed?.["key"] === "string") return parsed["key"] as string;
  } catch {
    // a bare string
  }
  return raw;
}

/** A code's digest exactly as the trigger computes it from the answer. */
export async function digestReviewCode(code: string, env?: NodeJS.ProcessEnv): Promise<string> {
  return reviewDigest(code, await otpKey(env));
}

interface GrantFacts {
  sub: string;
  marked: boolean;
  digest: string | null;
  endsAt: Date | null;
}

async function factsFor(q: Queryable, driverId: string): Promise<GrantFacts | null> {
  const r = await q.query<{ sub: string; marked: boolean; digest: string | null; ends_at: Date | null }>(
    `SELECT d.cognito_sub AS sub,
            m.set_key IS NOT NULL AS marked,
            (SELECT c.digest FROM public.review_driver_code c WHERE c.set_key = m.set_key) AS digest,
            (SELECT ra.ends_at FROM public.review_access ra WHERE ra.set_key = m.set_key AND public.review_access_on(ra.set_key)) AS ends_at
       FROM public.driver d
       LEFT JOIN public.review_account m ON m.driver_id = d.id
      WHERE d.id = $1`,
    [driverId],
  );
  const row = r.rows[0];
  return row ? { sub: row.sub, marked: row.marked, digest: row.digest, endsAt: row.ends_at } : null;
}

/** What the item should hold now; null when the driver is not marked (no item). */
export function grantItemOf(f: GrantFacts): { digest: string; expiresAt: number } | null {
  if (!f.marked) return null;
  const open = f.digest !== null && f.endsAt !== null;
  return { digest: open ? f.digest! : "", expiresAt: open ? Math.floor(f.endsAt!.getTime() / 1000) : 0 };
}

/** Writes (or removes) one driver's grant from Postgres. Called after the change has committed. */
export async function writeGrant(q: Queryable, driverId: string, deps: GrantDeps = {}): Promise<void> {
  const f = await factsFor(q, driverId);
  if (!f) return;
  const item = grantItemOf(f);
  const pool = poolId(deps.env);
  if (!item) {
    await dynamo("DeleteItem", { Key: grantKey(pool, f.sub) }, deps);
    return;
  }
  await dynamo(
    "PutItem",
    { Item: { ...grantKey(pool, f.sub), digest: { S: item.digest }, expiresAt: { N: String(item.expiresAt) } } },
    deps,
  );
}

/** An unmarked driver: the row is gone, so the sub is the caller's. */
export async function removeGrant(sub: string, deps: GrantDeps = {}): Promise<void> {
  await dynamo("DeleteItem", { Key: grantKey(poolId(deps.env), sub) }, deps);
}

/** Every marked review driver's grant, rewritten from Postgres (after any access change, and on every upkeep pass). */
export async function syncAllGrants(q: Queryable, deps: GrantDeps = {}): Promise<number> {
  const r = await q.query<{ driver_id: string }>(`SELECT driver_id::text AS driver_id FROM public.review_account WHERE driver_id IS NOT NULL`);
  for (const row of r.rows) await writeGrant(q, row.driver_id, deps);
  return r.rows.length;
}

/** The newest code sign-ins of one review driver (the trigger's records), newest first. */
export async function readUses(sub: string, deps: GrantDeps = {}): Promise<{ at: Date; client: string | null }[]> {
  const out = await dynamo(
    "Query",
    {
      KeyConditionExpression: "pk = :pk",
      ExpressionAttributeValues: { ":pk": { S: usePk(poolId(deps.env), sub) } },
      ScanIndexForward: false,
      Limit: REVIEW_LIST_CAP + 1,
    },
    deps,
  );
  const items = (out.Items as Array<{ windowStart?: { N?: string }; client?: { S?: string } }> | undefined) ?? [];
  return items
    .map((i) => ({ at: new Date(Number(i.windowStart?.N ?? 0) * 1000), client: i.client?.S ?? null }))
    .filter((u) => u.at.getTime() > 0);
}
