// The review driver code's shared shape (129; contracts/auth-review-code.md). No pg and no AWS SDK: the auth triggers
// import this file alone, and `grants.ts` computes the same digest when a code is set. A code is never stored or logged:
// only HMAC-SHA256('review:' + code) under the OTP key, which the trigger recomputes from the answer.
import { createHmac, timingSafeEqual } from "node:crypto";

/** Domain-separated, so a review digest can never equal an emailed code's. */
export function reviewDigest(code: string, key: string): string {
  return createHmac("sha256", key).update(`review:${code}`, "utf8").digest("hex");
}

export function reviewDigestsMatch(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  return left.length === right.length && timingSafeEqual(left, right);
}

/** The grant the triggers read: one item per marked review driver. `expiresAt` 0 = closed. */
export function grantKey(userPoolId: string, sub: string): { pk: { S: string }; windowStart: { N: string } } {
  return { pk: { S: `review#${userPoolId}#${sub}` }, windowStart: { N: "0" } };
}

/** Review sessions counted per hour and per day (research R1). */
export function triesKey(userPoolId: string, sub: string, windowStart: number): { pk: { S: string }; windowStart: { N: string } } {
  return { pk: { S: `review-tries#${userPoolId}#${sub}` }, windowStart: { N: String(windowStart) } };
}

/** One recorded sign-in with the code; `windowStart` is its epoch second. */
export function usePk(userPoolId: string, sub: string): string {
  return `review-use#${userPoolId}#${sub}`;
}

export const REVIEW_TRIES_PER_HOUR = 6;
export const REVIEW_TRIES_PER_DAY = 24;
export const REVIEW_USE_TTL_SECONDS = 90 * 24 * 3600;

export interface OfferedReview {
  digest: string;
  expiresAt: number;
}

const VERSION = "r1";

export function encodeReviewOffer(o: OfferedReview): string {
  return `${VERSION}:${o.expiresAt}:${o.digest}`;
}

/** null for anything else - an email envelope or a PIN ticket above all. */
export function decodeReviewOffer(raw: string | undefined): OfferedReview | null {
  const m = /^r1:(\d{1,12}):([0-9a-f]{64})$/.exec(raw ?? "");
  return m ? { expiresAt: Number(m[1]), digest: m[2]! } : null;
}
