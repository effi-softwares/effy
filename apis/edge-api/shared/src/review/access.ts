// Review access, the marks and the codes (129; amendment B: per review set): the ONE writer of `review_access`,
// `review_account`, `review_driver_code`, `review_phone_code` (129 A) and `review_access_change` (`review.guard.test.ts`).
// Every change appends to the change log in the same transaction. A code is returned to the caller once and kept only as
// its digest. Each set ('apple' | 'google') has its own switch, its own driver code (both its drivers sign in with it)
// and its own phone setup code; nothing here ever touches the other set.
import { randomInt } from "node:crypto";

import {
  isReviewSet,
  OPERATING_TZ,
  REVIEW_ACCESS_MAX_DAYS,
  reviewAccount,
  type ReviewSet,
  type ReviewSlot,
} from "@effy/shared-types";

import type { Queryable } from "../lib/db";
import { newPhoneCode } from "../phones/registry";
import { sha256 } from "../phones/signature";

export type ReviewRefusalReason =
  | "end_too_far"
  | "end_in_past"
  | "end_invalid"
  | "unknown_slot"
  | "unknown_set"
  | "no_account"
  | "already_marked"
  | "not_marked";

/** A refusal the caller answers as 404/409/422; nothing was written. */
export class ReviewRefusal extends Error {
  constructor(readonly reason: ReviewRefusalReason, message: string) {
    super(message);
    this.name = "ReviewRefusal";
  }
}

export type ReviewChangeKind =
  | "turned_on" | "end_changed" | "turned_off" | "ended_by_date"
  | "marked" | "unmarked" | "code_set" | "demo_reset" | "history_reset"
  | "phone_code_set" | "phones_removed";

/** Append-only. Never a code in `detail`. The set follows from the slot when one is named. */
export async function logChange(
  q: Queryable,
  c: {
    kind: ReviewChangeKind;
    actorSub: string | null;
    set?: ReviewSet | null;
    slot?: ReviewSlot | null;
    endsAt?: Date | null;
    detail?: Record<string, unknown>;
  },
): Promise<void> {
  const set = c.set ?? (c.slot ? reviewAccount(c.slot)!.set : null);
  await q.query(
    `INSERT INTO public.review_access_change (actor_sub, kind, set_key, slot, ends_at, detail) VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
    [c.actorSub, c.kind, set, c.slot ?? null, c.endsAt ?? null, JSON.stringify(c.detail ?? {})],
  );
}

/** The set named by a caller, as given; anything else is refused. */
export function setOf(raw: unknown): ReviewSet {
  if (!isReviewSet(raw)) throw new ReviewRefusal("unknown_set", "there is no such review set");
  return raw;
}

export interface AccessState {
  on: boolean;
  endsAt: Date | null;
  turnedOnAt: Date | null;
  turnedOnBy: string | null;
}

export async function readAccess(q: Queryable, set: ReviewSet): Promise<AccessState> {
  const r = await q.query<{ on: boolean; ends_at: Date | null; turned_on_at: Date | null; turned_on_by: string | null }>(
    `SELECT public.review_access_on(set_key) AS on, ends_at, turned_on_at, turned_on_by FROM public.review_access WHERE set_key = $1`,
    [set],
  );
  const row = r.rows[0];
  return { on: row?.on === true, endsAt: row?.ends_at ?? null, turnedOnAt: row?.turned_on_at ?? null, turnedOnBy: row?.turned_on_by ?? null };
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The end of `endsOn` (23:59:59.999 that day on Effy's clock) as an instant, after checking it is today or later and at
 * most `REVIEW_ACCESS_MAX_DAYS` after today. The database works the calendar so the time zone is written once.
 */
async function endOfDay(q: Queryable, endsOn: unknown): Promise<Date> {
  if (typeof endsOn !== "string" || !DAY.test(endsOn)) throw new ReviewRefusal("end_invalid", "choose an end date");
  const r = await q.query<{ ends_at: Date; days: number; valid: boolean }>(
    `SELECT ((($1::text::date + 1)::timestamp AT TIME ZONE '${OPERATING_TZ}') - interval '1 millisecond') AS ends_at,
            ($1::text::date - (now() AT TIME ZONE '${OPERATING_TZ}')::date) AS days,
            to_char($1::text::date, 'YYYY-MM-DD') = $1::text AS valid`,
    [endsOn],
  ).catch(() => {
    throw new ReviewRefusal("end_invalid", "choose an end date");
  });
  const row = r.rows[0]!;
  if (!row.valid) throw new ReviewRefusal("end_invalid", "choose an end date");
  if (row.days < 0) throw new ReviewRefusal("end_in_past", "the end date has passed");
  if (row.days > REVIEW_ACCESS_MAX_DAYS) throw new ReviewRefusal("end_too_far", `the end date can be at most ${REVIEW_ACCESS_MAX_DAYS} days ahead`);
  return row.ends_at;
}

/** Turns a set's review access on, or moves its end. Returns the end. */
export async function setAccessOn(tx: Queryable, rawSet: unknown, endsOn: unknown, actorSub: string): Promise<Date> {
  const set = setOf(rawSet);
  const endsAt = await endOfDay(tx, endsOn);
  const before = await readAccess(tx, set);
  // Turned on: stamped now. A new end for access already on keeps who turned it on and when, unless the end would then
  // be more than the table's 31 days after it - then it is re-stamped, as if turned on again now.
  await tx.query(
    `UPDATE public.review_access
        SET turned_on_at = CASE WHEN public.review_access_on(set_key) AND $1 <= turned_on_at + interval '31 days' THEN turned_on_at ELSE now() END,
            turned_on_by = CASE WHEN public.review_access_on(set_key) AND $1 <= turned_on_at + interval '31 days' THEN turned_on_by ELSE $2 END,
            ends_at = $1,
            updated_at = now()
      WHERE set_key = $3`,
    [endsAt, actorSub, set],
  );
  await logChange(tx, { kind: before.on ? "end_changed" : "turned_on", actorSub, set, endsAt });
  return endsAt;
}

export async function setAccessOff(tx: Queryable, rawSet: unknown, actorSub: string): Promise<boolean> {
  const set = setOf(rawSet);
  const before = await readAccess(tx, set);
  await tx.query(
    `UPDATE public.review_access SET ends_at = NULL, turned_on_at = NULL, turned_on_by = NULL, updated_at = now() WHERE set_key = $1`,
    [set],
  );
  if (!before.on) return false;
  await logChange(tx, { kind: "turned_off", actorSub, set });
  return true;
}

/** Once per end: the log says a set's review access ended by itself. Returns the sets it wrote for. */
export async function noteEndedByDate(tx: Queryable): Promise<ReviewSet[]> {
  const r = await tx.query<{ set_key: ReviewSet; ends_at: Date }>(
    `UPDATE public.review_access
        SET end_noted_at = ends_at
      WHERE ends_at IS NOT NULL AND ends_at <= now() AND end_noted_at IS DISTINCT FROM ends_at
      RETURNING set_key, ends_at`,
  );
  for (const ended of r.rows) await logChange(tx, { kind: "ended_by_date", actorSub: null, set: ended.set_key, endsAt: ended.ends_at });
  return r.rows.map((x) => x.set_key);
}

export interface MarkedAccount {
  slot: ReviewSlot;
  customerId: string | null;
  driverId: string | null;
}

/** The account at `slot`'s address in its own audience, marked or not. */
export async function accountAt(q: Queryable, slot: ReviewSlot): Promise<{ id: string; name: string } | null> {
  const a = reviewAccount(slot)!;
  const sql = a.audience === "customer"
    ? `SELECT c.id::text AS id, COALESCE(NULLIF(TRIM(CONCAT_WS(' ', c.given_name, c.family_name)), ''), c.email::text) AS name
         FROM public.customer c WHERE c.email = $1::citext AND c.closure_state <> 'erased'`
    : `SELECT d.id::text AS id, d.name FROM public.driver d WHERE d.work_email = $1::citext`;
  return (await q.query<{ id: string; name: string }>(sql, [a.address])).rows[0] ?? null;
}

export async function marks(q: Queryable): Promise<MarkedAccount[]> {
  const r = await q.query<{ slot: ReviewSlot; customer_id: string | null; driver_id: string | null }>(
    `SELECT slot, customer_id::text AS customer_id, driver_id::text AS driver_id FROM public.review_account ORDER BY slot`,
  );
  return r.rows.map((x) => ({ slot: x.slot, customerId: x.customer_id, driverId: x.driver_id }));
}

function slotOf(slot: unknown): ReviewSlot {
  const a = typeof slot === "string" ? reviewAccount(slot) : null;
  if (!a) throw new ReviewRefusal("unknown_slot", "there is no such review account");
  return a.slot;
}

/** Marks the account found at the slot's approved address. Nothing else can be marked. */
export async function mark(tx: Queryable, rawSlot: unknown, actorSub: string): Promise<MarkedAccount> {
  const slot = slotOf(rawSlot);
  const a = reviewAccount(slot)!;
  const found = await accountAt(tx, slot);
  if (!found) throw new ReviewRefusal("no_account", `no ${a.audience} account has the address ${a.address}`);
  const ins = await tx.query(
    `INSERT INTO public.review_account (slot, customer_id, driver_id, marked_by)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (slot) DO NOTHING`,
    [slot, a.audience === "customer" ? found.id : null, a.audience === "driver" ? found.id : null, actorSub],
  );
  if ((ins.rowCount ?? 0) === 0) throw new ReviewRefusal("already_marked", "this review account is already marked");
  await logChange(tx, { kind: "marked", actorSub, slot });
  return { slot, customerId: a.audience === "customer" ? found.id : null, driverId: a.audience === "driver" ? found.id : null };
}

/** Unmarks. The caller ends a driver's demo set, removes its grant and ends its sessions (the set's code stays the set's). */
export async function unmark(tx: Queryable, rawSlot: unknown, actorSub: string): Promise<MarkedAccount> {
  const slot = slotOf(rawSlot);
  const r = await tx.query<{ customer_id: string | null; driver_id: string | null }>(
    `DELETE FROM public.review_account WHERE slot = $1 RETURNING customer_id::text AS customer_id, driver_id::text AS driver_id`,
    [slot],
  );
  const row = r.rows[0];
  if (!row) throw new ReviewRefusal("not_marked", "this review account is not marked");
  await logChange(tx, { kind: "unmarked", actorSub, slot });
  return { slot, customerId: row.customer_id, driverId: row.driver_id };
}

/** Six digits, uniformly drawn. */
export function newReviewCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

/**
 * A new driver code for a set: both its drivers sign in with it (amendment B: Apple's form holds one credential). Stored
 * as `digest(code)` only, the code returned once. `digest` is the caller's (`digestReviewCode`, under the OTP key), so this
 * file needs no secret. Returns the set's marked drivers, whose grants and sessions the caller rewrites and ends.
 */
export async function setCode(
  tx: Queryable,
  rawSet: unknown,
  actorSub: string,
  digest: (code: string) => Promise<string>,
): Promise<{ code: string; set: ReviewSet; driverIds: string[]; setAt: Date; replaced: boolean }> {
  const set = setOf(rawSet);
  const code = newReviewCode();
  const r = await tx.query<{ set_at: Date; replaced: boolean }>(
    `INSERT INTO public.review_driver_code (set_key, digest, set_by) VALUES ($1, $2, $3)
     ON CONFLICT (set_key) DO UPDATE SET digest = EXCLUDED.digest, set_at = now(), set_by = EXCLUDED.set_by
     RETURNING set_at, (xmax <> 0) AS replaced`,
    [set, await digest(code), actorSub],
  );
  const drivers = await tx.query<{ driver_id: string }>(
    `SELECT driver_id::text AS driver_id FROM public.review_account WHERE set_key = $1 AND driver_id IS NOT NULL ORDER BY slot`,
    [set],
  );
  await logChange(tx, { kind: "code_set", actorSub, set });
  return { code, set, driverIds: drivers.rows.map((d) => d.driver_id), setAt: r.rows[0]!.set_at, replaced: r.rows[0]!.replaced };
}

/** A set's driver code: whether one is set, and when. Never the code. */
export async function driverCodeState(q: Queryable, set: ReviewSet): Promise<{ set: boolean; setAt: string | null }> {
  const r = await q.query<{ set_at: Date }>(`SELECT set_at FROM public.review_driver_code WHERE set_key = $1`, [set]);
  const at = r.rows[0]?.set_at ?? null;
  return { set: at !== null, setAt: at ? at.toISOString() : null };
}

/**
 * 129 A (constitution v4.5.0; amendment B: one per set): a new review setup code - in the registration format, so the
 * app's "Set up as an Effy phone" takes it as it is - returned once, kept only as its SHA-256 digest, as a single-use code
 * is. A phone set up with it is the set's, and offers only the set's drivers. Replacing it stops the old one at once;
 * phones already registered with it stay until the set's access ends.
 */
export async function setPhoneCode(tx: Queryable, rawSet: unknown, actorSub: string): Promise<{ code: string; setAt: Date; replaced: boolean }> {
  const set = setOf(rawSet);
  const staff = (await tx.query<{ id: string }>(`SELECT id::text AS id FROM admin.staff WHERE cognito_sub = $1`, [actorSub])).rows[0];
  if (!staff) throw new Error("review: no staff record for the caller");
  const code = newPhoneCode();
  const r = await tx.query<{ set_at: Date; replaced: boolean }>(
    `INSERT INTO public.review_phone_code (set_key, code_digest, set_by, staff_id) VALUES ($4, $1, $2, $3)
     ON CONFLICT (set_key) DO UPDATE SET code_digest = EXCLUDED.code_digest, set_by = EXCLUDED.set_by, staff_id = EXCLUDED.staff_id, set_at = now()
     RETURNING set_at, (xmax <> 0) AS replaced`,
    [sha256(code), actorSub, staff.id, set],
  );
  await logChange(tx, { kind: "phone_code_set", actorSub, set });
  return { code, setAt: r.rows[0]!.set_at, replaced: r.rows[0]!.replaced };
}

/** A set's review setup code for the page, and how many of its review phones are registered now. Never the code. */
export async function phoneCodeState(q: Queryable, set: ReviewSet): Promise<{ set: boolean; setAt: string | null; phones: number }> {
  const r = await q.query<{ set_at: Date | null; phones: number }>(
    `SELECT (SELECT set_at FROM public.review_phone_code WHERE set_key = $1) AS set_at,
            (SELECT count(*)::int FROM public.shared_phone WHERE review_set = $1 AND removed_at IS NULL) AS phones`,
    [set],
  );
  const row = r.rows[0];
  return { set: row?.set_at != null, setAt: row?.set_at ? row.set_at.toISOString() : null, phones: row?.phones ?? 0 };
}
