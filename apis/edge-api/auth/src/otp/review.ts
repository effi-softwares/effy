/**
 * A store review driver's reusable code (129, constitution v4.4.0; specs/129-store-review-access/contracts/auth-review-code.md).
 * The grant - written only by `@effy/edge-shared/review` `grants.ts`, from Postgres - says which driver accounts are review
 * accounts and until when their code works. Read here, never written. A review account is never emailed a code: its
 * sign-in is the review code while review access is on, and closed otherwise. Driver pool only.
 */
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand, PutCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import {
  decodeReviewOffer,
  encodeReviewOffer,
  grantKey,
  REVIEW_TRIES_PER_DAY,
  REVIEW_TRIES_PER_HOUR,
  REVIEW_USE_TTL_SECONDS,
  reviewDigest,
  reviewDigestsMatch,
  triesKey,
  usePk,
  type OfferedReview,
} from "@effy/edge-shared/review-digest";

import type { ChallengeResult } from "./types.js";
import { CUSTOM_CHALLENGE } from "./types.js";

/** A review account's closed sign-in, kept in the session so a retry never falls through to an emailed code. */
export const REVIEW_CLOSED = "r0";

const CALL_TIMEOUT_MS = 1_500;

let doc: DynamoDBDocumentClient | undefined;
function client(): DynamoDBDocumentClient {
  doc ??= DynamoDBDocumentClient.from(new DynamoDBClient({}));
  return doc;
}

function plainKey(k: { pk: { S: string }; windowStart: { N: string } }): { pk: string; windowStart: number } {
  return { pk: k.pk.S, windowStart: Number(k.windowStart.N) };
}

export type ReviewGate =
  /** Not a review account (or the store could not be read): today's emailed code. */
  | { kind: "none"; unreadable?: boolean }
  /** A review account whose code works now. */
  | { kind: "open"; offer: OfferedReview }
  /** A review account that cannot sign in now: off, ended, no code, or over its limits. Never emailed. */
  | { kind: "closed"; why: "off" | "limited" };

/** What this session already decided on its first call, if it was a review sign-in. */
export function reviewFromSession(session: readonly ChallengeResult[]): ReviewGate | null {
  const last = session[session.length - 1];
  if (!last || last.challengeName !== CUSTOM_CHALLENGE) return null;
  if (last.challengeMetadata === REVIEW_CLOSED) return { kind: "closed", why: "off" };
  const offer = decodeReviewOffer(last.challengeMetadata);
  return offer ? { kind: "open", offer } : null;
}

export function reviewMetadata(gate: ReviewGate): string {
  return gate.kind === "open" ? encodeReviewOffer(gate.offer) : REVIEW_CLOSED;
}

/** Counts one review session against the hour and the day; false when over either. Fails closed. */
async function countTry(table: string, pool: string, sub: string, nowSeconds: number): Promise<boolean> {
  const hour = Math.floor(nowSeconds / 3600) * 3600;
  const day = Math.floor(nowSeconds / 86_400) * 86_400;
  const add = async (windowStart: number, ttl: number) => {
    const out = await client().send(
      new UpdateCommand({
        TableName: table,
        Key: plainKey(triesKey(pool, sub, windowStart)),
        UpdateExpression: "SET expiresAt = if_not_exists(expiresAt, :ttl) ADD tries :one",
        ExpressionAttributeValues: { ":ttl": ttl, ":one": 1 },
        ReturnValues: "UPDATED_NEW",
      }),
      { abortSignal: AbortSignal.timeout(CALL_TIMEOUT_MS) },
    );
    return Number(out.Attributes?.["tries"] ?? 0);
  };
  try {
    const [inHour, inDay] = await Promise.all([add(hour, hour + 7200), add(day + 1, day + 172_800)]);
    return inHour <= REVIEW_TRIES_PER_HOUR && inDay <= REVIEW_TRIES_PER_DAY;
  } catch {
    return false;
  }
}

/** The first call of a driver's session: is this a review account, and may it sign in now? */
export async function reviewGate(pool: string, sub: string, nowSeconds: number): Promise<ReviewGate> {
  const table = process.env.OTP_TABLE_NAME;
  if (!table) return { kind: "none", unreadable: true };
  let item: Record<string, unknown> | undefined;
  try {
    const out = await client().send(
      new GetCommand({ TableName: table, Key: plainKey(grantKey(pool, sub)), ConsistentRead: true }),
      { abortSignal: AbortSignal.timeout(CALL_TIMEOUT_MS) },
    );
    item = out.Item;
  } catch {
    // Treated as no grant: the emailed code goes to the account's own (approved) address, which only the operator reads.
    return { kind: "none", unreadable: true };
  }
  if (!item) return { kind: "none" };
  const digest = typeof item["digest"] === "string" ? (item["digest"] as string) : "";
  const expiresAt = Number(item["expiresAt"] ?? 0);
  if (!/^[0-9a-f]{64}$/.test(digest) || !Number.isSafeInteger(expiresAt) || expiresAt <= nowSeconds) return { kind: "closed", why: "off" };
  if (!(await countTry(table, pool, sub, nowSeconds))) return { kind: "closed", why: "limited" };
  return { kind: "open", offer: { digest, expiresAt } };
}

/** Constant-time; no I/O. */
export function verifyReview(answer: string, offer: OfferedReview, nowSeconds: number, key: string): boolean {
  const matches = reviewDigestsMatch(reviewDigest(answer, key), offer.digest);
  return matches && nowSeconds <= offer.expiresAt;
}

/** After a correct answer: the sign-in is recorded for Review access. Never throws; false when not recorded. */
export async function recordUse(pool: string, sub: string, clientId: string, nowSeconds: number): Promise<boolean> {
  const table = process.env.OTP_TABLE_NAME;
  if (!table) return false;
  try {
    await client().send(
      new PutCommand({
        TableName: table,
        Item: { pk: usePk(pool, sub), windowStart: nowSeconds, client: clientId, expiresAt: nowSeconds + REVIEW_USE_TTL_SECONDS },
      }),
      { abortSignal: AbortSignal.timeout(CALL_TIMEOUT_MS) },
    );
    return true;
  } catch {
    return false;
  }
}
