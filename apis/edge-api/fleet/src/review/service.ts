// Settings › Review access (129). Every rule and every write is `@effy/edge-shared/review`; this orders them, mirrors the
// grants after the commit (never instead of it), ends a review driver's sessions when its code goes, and tells the open
// screens. A grant that fails to write is logged and rewritten by the next upkeep pass.
import { logger, pooled, withTransaction, type Queryable } from "@effy/edge-shared";
import { announce, type LiveChange } from "@effy/edge-shared/live";
import { endDriverSessions, removeReviewPhones, type SignedOutDriver } from "@effy/edge-shared/phones";
import {
  digestReviewCode,
  logChange,
  mark,
  ReviewRefusal,
  removeGrant,
  setAccessOff,
  setAccessOn,
  setCode,
  setPhoneCode,
  syncAllGrants,
  unmark,
  writeGrant,
} from "@effy/edge-shared/review";
import { isReviewSlot as reviewSlotKnown, type ReviewAccessRequest, type ReviewSlot } from "@effy/shared-types";

import { finishSignOut } from "../phones/service";
import { FleetError } from "../shared/errors";
import { recordAudit } from "../shared/audit";

/** Back-office's Review access page: announced after each change commits. */
export const REVIEWERS: LiveChange = { scope: "ops", kind: "reviewers" };

/** Hooks the demo-work and history parts plug into (US2, US6), so this file stays the one place that orders a change. */
export interface ReviewHooks {
  /** A review driver's open demo set ends (unmarked or reset). Inside the change's transaction. */
  endDemoSet?: (tx: Queryable, driverId: string, reason: "unmarked" | "reset", actorSub: string | null) => Promise<void>;
  /** After review access is turned on: top up and restore every review customer (daily part, now). */
  afterTurnedOn?: () => Promise<void>;
  /** An Administrator's reset: a fresh demo set now (driver) or history, address and points now (customer). */
  resetDriver?: (driverId: string, actorSub: string) => Promise<void>;
  resetCustomer?: (customerId: string, actorSub: string) => Promise<void>;
}

let hooks: ReviewHooks = {};
export function useReviewHooks(h: ReviewHooks): void {
  hooks = h;
}

async function mirror(what: string, run: () => Promise<unknown>): Promise<void> {
  try {
    await run();
  } catch (err) {
    logger.error({ err: err instanceof Error ? err.name : "UnknownError", what }, "review: grant not mirrored; the upkeep rewrites it");
  }
}

function parseAccess(body: Record<string, unknown>): ReviewAccessRequest {
  if (body.on === false) return { on: false };
  if (body.on === true) return { on: true, endsOn: typeof body.endsOn === "string" ? body.endsOn : "" };
  throw new FleetError("validation", "say whether review access is on", [{ field: "on", message: "true or false" }]);
}

export async function setAccess(body: Record<string, unknown>, actorSub: string): Promise<void> {
  const req = parseAccess(body);
  let signedOut: SignedOutDriver[] = [];
  const turnedOn = await withTransaction(async (tx) => {
    if (!req.on) {
      await setAccessOff(tx, actorSub);
      await recordAudit({ actorSub, action: "review.access_off", driverId: null, targetType: "review_access" }, tx);
      // 129 A: review phones go with review access, now rather than at the next upkeep pass.
      const phones = await removeReviewPhones(tx);
      if (phones.removed > 0) await logChange(tx, { kind: "phones_removed", actorSub, detail: { count: phones.removed } });
      signedOut = phones.signedOut;
      return false;
    }
    const before = (await tx.query<{ on: boolean }>(`SELECT public.review_access_on() AS on`)).rows[0]?.on === true;
    const endsAt = await setAccessOn(tx, req.endsOn, actorSub);
    await recordAudit({ actorSub, action: "review.access_on", driverId: null, targetType: "review_access", detail: { endsAt: endsAt.toISOString() } }, tx);
    return !before;
  });
  await mirror("access", () => syncAllGrants(pooled));
  await finishSignOut(signedOut);
  if (turnedOn && hooks.afterTurnedOn) await mirror("turned-on", hooks.afterTurnedOn);
  await announce(signedOut.length > 0 || !req.on ? [REVIEWERS, PHONES] : [REVIEWERS]);
}

/** Back-office's Effy phones list: announced when review phones go. */
export const PHONES: LiveChange = { scope: "ops", kind: "phones" };

/** 129 A: a new review setup code, returned once. Phones already registered with the old one stay. */
export async function newPhoneSetupCode(actorSub: string): Promise<{ code: string; setAt: string }> {
  const c = await withTransaction(async (tx) => {
    const made = await setPhoneCode(tx, actorSub);
    await recordAudit({ actorSub, action: "review.phone_code_set", driverId: null, targetType: "review_access", detail: { replaced: made.replaced } }, tx);
    return made;
  });
  await announce([REVIEWERS]);
  return { code: c.code, setAt: c.setAt.toISOString() };
}

export async function markSlot(slot: string, actorSub: string): Promise<void> {
  const marked = await withTransaction(async (tx) => {
    const m = await mark(tx, slot, actorSub);
    await recordAudit({ actorSub, action: "review.marked", driverId: m.driverId ?? m.customerId, targetType: "review_access", detail: { slot: m.slot } }, tx);
    return m;
  });
  if (marked.driverId) await mirror("mark", () => writeGrant(pooled, marked.driverId!));
  await announce([REVIEWERS]);
}

export async function unmarkSlot(slot: string, actorSub: string): Promise<void> {
  const signedOut = await withTransaction(async (tx) => {
    const m = await unmark(tx, slot, actorSub);
    await recordAudit({ actorSub, action: "review.unmarked", driverId: m.driverId ?? m.customerId, targetType: "review_access", detail: { slot: m.slot } }, tx);
    let out: SignedOutDriver[] = [];
    if (m.driverId) {
      if (hooks.endDemoSet) await hooks.endDemoSet(tx, m.driverId, "unmarked", actorSub);
      // The same way a suspension ends a driver's sessions: the record refuses the tokens, the pool ends them.
      out = await endDriverSessions(tx, [m.driverId], "driver_suspended");
    }
    return out;
  });
  for (const d of signedOut) await mirror("unmark", () => removeGrant(d.sub));
  await finishSignOut(signedOut);
  await announce([REVIEWERS]);
}

/** The code, returned once; a replaced one ends the driver's sessions at once. */
export async function newCode(slot: string, actorSub: string): Promise<{ code: string; setAt: string }> {
  const { code, setAt, driverId, signedOut } = await withTransaction(async (tx) => {
    const c = await setCode(tx, slot, actorSub, (raw) => digestReviewCode(raw));
    await recordAudit({ actorSub, action: "review.code_set", driverId: c.driverId, targetType: "review_access", detail: { slot, replaced: c.replaced } }, tx);
    const out = c.replaced ? await endDriverSessions(tx, [c.driverId], "driver_suspended") : [];
    return { code: c.code, setAt: c.setAt, driverId: c.driverId, signedOut: out };
  });
  await mirror("code", () => writeGrant(pooled, driverId));
  await finishSignOut(signedOut);
  await announce([REVIEWERS]);
  return { code, setAt: setAt.toISOString() };
}

/** Reset one review account's demo work (driver) or history (customer), now. */
export async function resetSlot(slot: string, actorSub: string): Promise<void> {
  const m = (
    await pooled.query<{ slot: string; customer_id: string | null; driver_id: string | null }>(
      `SELECT slot, customer_id::text AS customer_id, driver_id::text AS driver_id FROM public.review_account WHERE slot = $1`,
      [slot],
    )
  ).rows[0];
  if (!m) throw new ReviewRefusal(reviewSlotKnown(slot) ? "not_marked" : "unknown_slot", "mark this review account first");
  await withTransaction(async (tx) => {
    await logChange(tx, { kind: m.driver_id ? "demo_reset" : "history_reset", actorSub, slot: m.slot as ReviewSlot });
    await recordAudit({ actorSub, action: "review.reset", driverId: m.driver_id ?? m.customer_id, targetType: "review_access", detail: { slot } }, tx);
  });
  if (m.driver_id && hooks.resetDriver) await hooks.resetDriver(m.driver_id, actorSub);
  if (m.customer_id && hooks.resetCustomer) await hooks.resetCustomer(m.customer_id, actorSub);
  await announce([REVIEWERS]);
}
