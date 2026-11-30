// The bridge from a checked PIN to Cognito (124 research R1; contracts/auth-ticket.md). The driver service writes a
// one-time ticket; the auth worker's CreateAuthChallenge OFFERS it once (and sends no email); the app answers with it.
// In 035's DynamoDB table, because a Cognito trigger has 5 s and no Postgres. No pg import: the auth bundle stays lean.
import { createHash, randomBytes } from "node:crypto";

import { signAwsPost } from "../lib/sigv4";

export const TICKET_SECONDS = 30;
const CALL_TIMEOUT_MS = 1_500;

export interface TicketDeps {
  fetch?: typeof fetch;
  env?: NodeJS.ProcessEnv;
  now?: () => number;
}

/** Only the digest is ever stored: a 32-byte random ticket needs no key. */
export function ticketDigest(ticket: string): string {
  return createHash("sha256").update(ticket, "utf8").digest("hex");
}

export function ticketKey(userPoolId: string, sub: string): { pk: { S: string }; windowStart: { N: string } } {
  return { pk: { S: `pin#${userPoolId}#${sub}` }, windowStart: { N: "0" } };
}

interface DynamoAnswer {
  status: number;
  body: Record<string, unknown>;
}

async function dynamo(action: "PutItem" | "UpdateItem", input: Record<string, unknown>, deps: TicketDeps): Promise<DynamoAnswer> {
  const env = deps.env ?? process.env;
  const region = env.AWS_REGION;
  const table = env.OTP_TABLE_NAME;
  if (!region || !table) throw new Error("ticket: AWS_REGION and OTP_TABLE_NAME are required");
  const host = `dynamodb.${region}.amazonaws.com`;
  const body = JSON.stringify({ TableName: table, ...input });
  const headers = signAwsPost(
    { service: "dynamodb", host, path: "/", region, body, headers: { "content-type": "application/x-amz-json-1.0", "x-amz-target": `DynamoDB_20120810.${action}` } },
    { accessKeyId: env.AWS_ACCESS_KEY_ID ?? "", secretAccessKey: env.AWS_SECRET_ACCESS_KEY ?? "", sessionToken: env.AWS_SESSION_TOKEN },
    new Date((deps.now ?? Date.now)()),
  );
  const res = await (deps.fetch ?? fetch)(`https://${host}/`, { method: "POST", headers, body, signal: AbortSignal.timeout(CALL_TIMEOUT_MS) });
  return { status: res.status, body: (await res.json().catch(() => ({}))) as Record<string, unknown> };
}

/** Replaces any older ticket for this person. Throws when it could not be kept: the sign-in must then fail. */
export async function issueTicket(input: { userPoolId: string; sub: string }, deps: TicketDeps = {}): Promise<string> {
  const ticket = randomBytes(32).toString("base64url");
  const expiresAt = Math.floor((deps.now ?? Date.now)() / 1000) + TICKET_SECONDS;
  const res = await dynamo(
    "PutItem",
    { Item: { ...ticketKey(input.userPoolId, input.sub), digest: { S: ticketDigest(ticket) }, expiresAt: { N: String(expiresAt) }, offered: { BOOL: false } } },
    deps,
  );
  if (res.status !== 200) throw new Error(`ticket: PutItem answered ${res.status}`);
  return ticket;
}

export interface OfferedTicket {
  digest: string;
  expiresAt: number;
}

/**
 * Takes this person's live ticket, once. null: there is none, it lapsed, or it was already offered - the caller goes on
 * with the email code. Never throws: a store that is away must cost the PIN, not the email code.
 */
export async function offerTicket(input: { userPoolId: string; sub: string }, deps: TicketDeps = {}): Promise<OfferedTicket | null> {
  const now = Math.floor((deps.now ?? Date.now)() / 1000);
  try {
    const res = await dynamo(
      "UpdateItem",
      {
        Key: ticketKey(input.userPoolId, input.sub),
        UpdateExpression: "SET offered = :yes",
        ConditionExpression: "attribute_exists(digest) AND offered = :no AND expiresAt > :now",
        ExpressionAttributeValues: { ":yes": { BOOL: true }, ":no": { BOOL: false }, ":now": { N: String(now) } },
        ReturnValues: "ALL_NEW",
      },
      deps,
    );
    if (res.status !== 200) return null;
    const item = res.body.Attributes as { digest?: { S?: string }; expiresAt?: { N?: string } } | undefined;
    const digest = item?.digest?.S;
    const expiresAt = Number(item?.expiresAt?.N);
    return digest && /^[0-9a-f]{64}$/.test(digest) && Number.isSafeInteger(expiresAt) ? { digest, expiresAt } : null;
  } catch {
    return null;
  }
}

// ── The challenge's own memory: what travels between the triggers ─────────────────────────────────────────────

const VERSION = "t1";

export function encodeOffered(t: OfferedTicket): string {
  return `${VERSION}:${t.expiresAt}:${t.digest}`;
}

/** null for anything else - a code's envelope above all. */
export function decodeOffered(raw: string | undefined): OfferedTicket | null {
  const m = /^t1:(\d{10}):([0-9a-f]{64})$/.exec(raw ?? "");
  return m ? { expiresAt: Number(m[1]), digest: m[2]! } : null;
}
