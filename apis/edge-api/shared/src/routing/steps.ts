// A driver's steps on a route (135, research R9/R10): arrive, pick up every bag, deliver with proof, or fail with a
// photo. One writer per fact: reads and hand-overs through the labels writers, stops and routes through the store,
// the attempt here (its only writer), the day through the one day writer (returns.ts), notifications through notify().
// Every step is `changeId`-idempotent (FR-027). A demo route (`review_set`) tells no customer, counts no attempt and
// refunds nothing (R17). Runs in the caller's transaction; the caller announces after commit.

import type { DeliveryFailureReason, ProofMethod, ReadOutcome } from "@effy/shared-types";

import type { Queryable } from "../lib/db";
import { isProofKeyFor } from "../lib/proof-prefix";
import { recordHandovers } from "../labels/handovers";
import { recordReads } from "../labels/reads";
import { accountFor, expectedParcels, ParcelsUnaccounted, type Accounted, type StepParcel } from "../labels/parcels";
import { notify } from "../notifications/notify";
import { tellDeliveryFailed } from "../notifications/customer-notices";
import { recordLocation, validLocation } from "./location";
import {
  addReturnStops,
  finishRouteIfSettled,
  finishStop,
  markArrived,
  removeStop,
  removeUnneededPickups,
  startRoute,
} from "./store";

export type StepRefusalCode =
  | "not_found"
  | "stop_settled"
  | "not_a_pickup"
  | "not_a_drop"
  | "pickups_first"
  | "proof_invalid"
  | "photo_required"
  | "note_required"
  | "reason_invalid";

/** A refusal the route answers as 404 (`not_found`), 422 (the proof and note rules) or 409 - never 401/403. */
export class StepRefusal extends Error {
  constructor(readonly code: StepRefusalCode) {
    super(code);
    this.name = "StepRefusal";
  }
  get status(): number {
    if (this.code === "not_found") return 404;
    if (this.code === "proof_invalid" || this.code === "photo_required" || this.code === "note_required" || this.code === "reason_invalid") return 422;
    return 409;
  }
}

export const PROOF_METHODS: readonly ProofMethod[] = ["photo", "code", "signature", "contactless"];
export const FAILURE_REASONS: readonly DeliveryFailureReason[] = ["nobody_home", "wrong_address", "customer_refused", "access_blocked", "other"];

/** What a step changed, for the caller's announcements after commit. */
export interface StepOutcome {
  routeId: string;
  /** Nothing changed (a repeat of the same `changeId`). */
  repeat: boolean;
  /** Packages that moved, with the state they left. */
  moves: Array<{ fulfillmentId: string; from: string }>;
  /** Orders whose customer page changed. */
  orderIds: string[];
  /** A drop failed: the attempt and whether the order reached the attempts limit. */
  attempt?: { id: string; count: number; couldNotDeliver: boolean };
  /**
   * A pickup with bags neither scanned nor reported missing: nothing was handed over, but the reads are kept (the
   * transaction commits); the caller answers 409 `parcels_unaccounted`.
   */
  unaccounted?: ParcelsUnaccounted;
}

interface StopRow {
  id: string;
  route_id: string;
  kind: "pickup" | "drop" | "return";
  status: string;
  shop_id: string | null;
  order_id: string | null;
  change_id: string | null;
  route_status: string;
  driver_id: string;
  review_set: string | null;
}

/** The stop, locked with its route; only the route's own driver's, and only on a live route. */
async function lockStop(tx: Queryable, stopId: string, driverId: string): Promise<StopRow> {
  const s = (
    await tx.query<StopRow>(
      `SELECT s.id::text, s.route_id::text, s.kind, s.status, s.shop_id::text, s.order_id::text, s.change_id::text,
              r.status AS route_status, r.driver_id::text, r.review_set
         FROM public.route_stop s JOIN public.route r ON r.id = s.route_id
        WHERE s.id = $1
        FOR UPDATE OF s, r`,
      [stopId],
    )
  ).rows[0];
  if (!s || s.driver_id !== driverId) throw new StepRefusal("not_found");
  return s;
}

const outcome = (routeId: string, repeat = false): StepOutcome => ({ routeId, repeat, moves: [], orderIds: [] });

/** The step's optional location, kept when the driver is on duty. */
async function noteLocation(tx: Queryable, driverId: string, location: unknown): Promise<void> {
  const loc = validLocation(location);
  if (loc) await recordLocation(tx, driverId, loc);
}

/** Moves packages from one of `from` to `to`, recording each change (and an extra event) on the package. */
async function movePackages(
  tx: Queryable,
  ids: readonly string[],
  from: readonly string[],
  to: string,
  extra: "picked_up" | null = null,
): Promise<Array<{ fulfillmentId: string; from: string }>> {
  if (ids.length === 0) return [];
  const moved = (
    await tx.query<{ id: string; was: string }>(
      `WITH old AS (SELECT id, status FROM public.shop_fulfillment WHERE id = ANY($1::uuid[]) AND status = ANY($2::text[]) FOR UPDATE)
       UPDATE public.shop_fulfillment sf SET status = $3, state_changed_at = now(), updated_at = now()
         FROM old WHERE sf.id = old.id
       RETURNING sf.id::text, old.status AS was`,
      [ids, from, to],
    )
  ).rows;
  if (moved.length > 0) {
    await tx.query(
      `INSERT INTO public.fulfillment_event (shop_fulfillment_id, event_type, from_status, to_status)
       SELECT x.id, 'state_changed', x.was, $3 FROM unnest($1::uuid[], $2::text[]) AS x(id, was)`,
      [moved.map((m) => m.id), moved.map((m) => m.was), to],
    );
    if (extra) {
      await tx.query(
        `INSERT INTO public.fulfillment_event (shop_fulfillment_id, event_type) SELECT x, $2 FROM unnest($1::uuid[]) x`,
        [moved.map((m) => m.id), extra],
      );
    }
  }
  return moved.map((m) => ({ fulfillmentId: m.id, from: m.was }));
}

async function customerOf(tx: Queryable, orderId: string): Promise<{ sub: string; email: string | null } | null> {
  return (
    (
      await tx.query<{ sub: string; email: string | null }>(
        `SELECT c.cognito_sub AS sub, c.email FROM public."order" o JOIN public.customer c ON c.id = o.customer_id WHERE o.id = $1`,
        [orderId],
      )
    ).rows[0] ?? null
  );
}

// ── arrive ───────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * The driver is at a stop. The first arrival starts the route. A demo route's return stop completes on arrival (no
 * warehouse scans a demo bag back in).
 */
export async function arrive(tx: Queryable, input: { driverId: string; stopId: string; location?: unknown }): Promise<StepOutcome> {
  const s = await lockStop(tx, input.stopId, input.driverId);
  await noteLocation(tx, input.driverId, input.location);
  if (s.route_status !== "planned" && s.route_status !== "started") throw new StepRefusal("stop_settled");
  if (s.status !== "pending" && s.status !== "arrived") throw new StepRefusal("stop_settled");
  await startRoute(tx, s.route_id);
  await markArrived(tx, s.id);
  const out = outcome(s.route_id);
  if (s.kind === "return" && s.review_set) {
    const back = await returningOnRouteAt(tx, s.route_id, s.shop_id!);
    out.moves.push(...(await movePackages(tx, back, ["returning"], "returned")));
    await finishStop(tx, s.id, "done", null);
    await finishRouteIfSettled(tx, s.route_id);
  }
  return out;
}

/** Packages picked up on this route at `shopId` that are on their way back. */
async function returningOnRouteAt(tx: Queryable, routeId: string, shopId: string): Promise<string[]> {
  return (
    await tx.query<{ id: string }>(
      `SELECT DISTINCT sf.id::text FROM public.package_handover h JOIN public.shop_fulfillment sf ON sf.id = h.shop_fulfillment_id
        WHERE h.route_id = $1 AND h.step = 'pickup' AND sf.shop_id = $2 AND sf.status = 'returning'`,
      [routeId, shopId],
    )
  ).rows.map((r) => r.id);
}

// ── pickup ───────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface PickupInput {
  driverId: string;
  stopId: string;
  changeId: string;
  reads: unknown;
  missing: unknown;
  location?: unknown;
}

/** The live packages a pickup expects: of the route's live drops, at this warehouse, packed and still here. */
async function pickupPackages(tx: Queryable, routeId: string, shopId: string): Promise<Array<{ id: string; order_id: string; status: string }>> {
  return (
    await tx.query<{ id: string; order_id: string; status: string }>(
      `SELECT sf.id::text, sf.order_id::text, sf.status
         FROM public.route_stop d
         JOIN public.shop_fulfillment sf ON sf.order_id = d.order_id AND sf.shop_id = $2
        WHERE d.route_id = $1 AND d.kind = 'drop' AND d.status IN ('pending', 'arrived')
          AND sf.status IN ('ready_for_pickup', 'returned')
        ORDER BY sf.id`,
      [routeId, shopId],
    )
  ).rows;
}

/**
 * Every bag of the stop's packages is scanned (now or earlier at this stop) or reported missing - else
 * `ParcelsUnaccounted` (409 `parcels_unaccounted`); the reads are recorded either way. A missing bag takes its whole
 * order off the route (research R7): nothing of it is handed over here, its package goes back to Picking (the warehouse
 * is told), and what was already picked up for it elsewhere goes back on a return stop.
 */
export async function pickup(tx: Queryable, input: PickupInput): Promise<StepOutcome> {
  const s = await lockStop(tx, input.stopId, input.driverId);
  if (s.kind !== "pickup") throw new StepRefusal("not_a_pickup");
  if (s.status === "done" && s.change_id === input.changeId) return outcome(s.route_id, true);
  if (s.route_status !== "planned" && s.route_status !== "started") throw new StepRefusal("stop_settled");
  if (s.status !== "pending" && s.status !== "arrived") throw new StepRefusal("stop_settled");
  await noteLocation(tx, input.driverId, input.location);

  const packages = await pickupPackages(tx, s.route_id, s.shop_id!);
  const expected = await expectedParcels(tx, { step: "pickup", packageIds: packages.map((p) => p.id), routeId: s.route_id });
  const expectedIds = new Set(expected.map((p) => p.parcelId));
  const routePackages = new Set(
    (
      await tx.query<{ id: string }>(
        `SELECT sf.id::text FROM public.route_stop d JOIN public.shop_fulfillment sf ON sf.order_id = d.order_id
          WHERE d.route_id = $1 AND d.kind = 'drop' AND d.status IN ('pending', 'arrived')`,
        [s.route_id],
      )
    ).rows.map((r) => r.id),
  );
  const judge = (bag: { parcelId: string; packageId: string; shopId: string }): ReadOutcome =>
    expectedIds.has(bag.parcelId)
      ? "accepted"
      : routePackages.has(bag.packageId)
        ? bag.shopId === s.shop_id ? "already_counted" : "belongs_elsewhere"
        : "not_on_this_work";
  const reads = Array.isArray(input.reads) ? input.reads.slice(0, 200) : [];
  await recordReads(tx, { actor: { kind: "driver", driverId: input.driverId }, surface: "driver_app", step: "pickup", routeId: s.route_id, reads, judge });

  // Accepted at this stop - now or in an earlier call - by the server's own judgement.
  const accepted = (
    await tx.query<{ parcel_id: string; method: "scan" | "typed" }>(
      `SELECT DISTINCT ON (parcel_id) parcel_id::text, read_method AS method
         FROM public.label_read
        WHERE route_id = $1 AND step = 'pickup' AND server_outcome = 'accepted' AND parcel_id = ANY($2::uuid[])
        ORDER BY parcel_id, received_at`,
      [s.route_id, [...expectedIds]],
    )
  ).rows;
  const missingIn = Array.isArray(input.missing) ? (input.missing as Array<Record<string, unknown>>) : [];
  const out = outcome(s.route_id);
  let accounted: Accounted;
  try {
    accounted = accountFor(
      "pickup",
      expected,
      accepted.map((a) => ({ parcelId: a.parcel_id, method: a.method })),
      missingIn.map((m) => ({ parcelId: typeof m.parcelId === "string" ? m.parcelId : undefined, reason: m.reason as never })),
    );
  } catch (err) {
    if (!(err instanceof ParcelsUnaccounted)) throw err;
    await startRoute(tx, s.route_id);
    await markArrived(tx, s.id);
    out.unaccounted = err;
    return out;
  }

  const ordersMissing = new Set(accounted.missing.map((m) => packages.find((p) => p.id === m.parcel.packageId)!.order_id));
  for (const orderId of [...ordersMissing].sort()) {
    const lost = accounted.missing.filter((m) => packages.find((p) => p.id === m.parcel.packageId)?.order_id === orderId);
    out.moves.push(...(await takeOffForMissingBag(tx, s, orderId, lost)));
    out.orderIds.push(orderId);
  }

  const keep = accounted.handed.filter((h) => !ordersMissing.has(packages.find((p) => p.id === h.parcel.packageId)!.order_id));
  await recordHandovers(tx, {
    step: "pickup",
    actor: { kind: "driver", driverId: input.driverId },
    routeId: s.route_id,
    changeId: input.changeId,
    parcels: keep.map((h) => ({ parcelId: h.parcel.parcelId, method: h.method })),
    allowed: new Map(keep.map((h) => [h.parcel.parcelId, h.parcel.packageId])),
  });
  const keptPackages = [...new Set(keep.map((h) => h.parcel.packageId))];
  // A package whose every live bag is now handed over on this route goes with the driver.
  const whole = await wholeOnRoute(tx, s.route_id, keptPackages);
  out.moves.push(...(await movePackages(tx, whole, ["ready_for_pickup", "returned"], "with_driver", "picked_up")));

  await startRoute(tx, s.route_id);
  await finishStop(tx, s.id, "done", input.changeId);

  // An order whose every package is now with the driver is on its way.
  for (const orderId of [...new Set(packages.filter((p) => whole.includes(p.id)).map((p) => p.order_id))]) {
    out.orderIds.push(orderId);
    if (s.review_set) continue;
    const rest = (
      await tx.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM public.shop_fulfillment WHERE order_id = $1 AND status NOT IN ('with_driver', 'cant_supply', 'withdrawn')`,
        [orderId],
      )
    ).rows[0]!.n;
    if (rest > 0) continue;
    const who = await customerOf(tx, orderId);
    if (who) {
      await notify(tx, {
        type: "order_out_for_delivery", recipients: [who], subject: { entityId: orderId }, dedupeScope: `${orderId}:${s.route_id}`,
        channels: ["push", "email"],
      });
    }
  }
  await finishRouteIfSettled(tx, s.route_id);
  return out;
}

/** Of `packageIds`, those whose every live bag has been picked up on this route. */
async function wholeOnRoute(tx: Queryable, routeId: string, packageIds: readonly string[]): Promise<string[]> {
  if (packageIds.length === 0) return [];
  return (
    await tx.query<{ id: string }>(
      `SELECT sf.id::text FROM public.shop_fulfillment sf
        WHERE sf.id = ANY($1::uuid[])
          AND NOT EXISTS (SELECT 1 FROM public.package_parcel p
                           WHERE p.shop_fulfillment_id = sf.id AND p.voided_at IS NULL
                             AND NOT EXISTS (SELECT 1 FROM public.package_handover h
                                              WHERE h.parcel_id = p.id AND h.route_id = $2 AND h.step = 'pickup'))`,
      [packageIds, routeId],
    )
  ).rows.map((r) => r.id);
}

/** A bag not at its warehouse: the order leaves the route (R7), the warehouse is told, earlier pickups go back. */
async function takeOffForMissingBag(
  tx: Queryable,
  s: StopRow,
  orderId: string,
  lost: Array<{ parcel: StepParcel; reason: string }>,
): Promise<Array<{ fulfillmentId: string; from: string }>> {
  const moves: Array<{ fulfillmentId: string; from: string }> = [];
  const here = [...new Set(lost.map((l) => l.parcel.packageId))];
  for (const l of lost) {
    await tx.query(
      `INSERT INTO public.fulfillment_event (shop_fulfillment_id, event_type, detail) VALUES ($1, 'bag_missing', $2)`,
      [l.parcel.packageId, l.reason],
    );
  }
  // B's one reversal: the warehouse finds the bag and marks the package Ready again.
  moves.push(...(await movePackages(tx, here, ["ready_for_pickup"], "picking")));
  // Packages of the order already picked up at earlier stops come back.
  const picked = (
    await tx.query<{ id: string; shop_id: string }>(
      `SELECT sf.id::text, sf.shop_id::text FROM public.shop_fulfillment sf
        WHERE sf.order_id = $1 AND sf.status = 'with_driver'
          AND EXISTS (SELECT 1 FROM public.package_handover h WHERE h.shop_fulfillment_id = sf.id AND h.route_id = $2 AND h.step = 'pickup')`,
      [orderId, s.route_id],
    )
  ).rows;
  moves.push(...(await movePackages(tx, picked.map((p) => p.id), ["with_driver"], "returning")));
  if (picked.length > 0) await addReturnStops(tx, s.route_id, picked.map((p) => p.shop_id));
  const drop = (
    await tx.query<{ id: string }>(
      `SELECT id::text FROM public.route_stop WHERE route_id = $1 AND order_id = $2 AND kind = 'drop' AND status IN ('pending', 'arrived')`,
      [s.route_id, orderId],
    )
  ).rows[0];
  if (drop) await removeStop(tx, drop.id, "bag_missing");
  await removeUnneededPickups(tx, s.route_id, "bag_missing");
  if (!s.review_set) {
    const staff = (
      await tx.query<{ sub: string }>(
        `SELECT cognito_sub AS sub FROM public.shop_staff WHERE shop_id = $1 AND status = 'active' AND cognito_sub IS NOT NULL`,
        [s.shop_id],
      )
    ).rows;
    for (const pkg of here) {
      await notify(tx, { type: "shop_bag_missing", recipients: staff, subject: { entityId: pkg }, dedupeScope: `${pkg}:${s.route_id}`, channels: ["push"] });
    }
  }
  return moves;
}

// ── deliver ──────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface DeliverInput {
  driverId: string;
  stopId: string;
  changeId: string;
  proof: unknown;
  parcels?: unknown;
  location?: unknown;
}

/** A pickup still to do on the route: the drops wait for it (FR-021). */
async function pickupsUnfinished(tx: Queryable, routeId: string): Promise<boolean> {
  const r = await tx.query(`SELECT 1 FROM public.route_stop WHERE route_id = $1 AND kind = 'pickup' AND status IN ('pending', 'arrived') LIMIT 1`, [routeId]);
  return (r.rowCount ?? 0) > 0;
}

/** The proof, checked: a photo or signature uploaded under this stop, a code, a short note. */
export function parseProof(stopId: string, v: unknown): { method: ProofMethod; mediaKey: string | null; note: string | null } {
  if (typeof v !== "object" || v === null) throw new StepRefusal("proof_invalid");
  const p = v as Record<string, unknown>;
  const method = PROOF_METHODS.find((m) => m === p.method);
  if (!method) throw new StepRefusal("proof_invalid");
  const mediaKey = typeof p.mediaKey === "string" && p.mediaKey !== "" ? p.mediaKey : null;
  if ((method === "photo" || method === "signature") && (!mediaKey || !isProofKeyFor(stopId, mediaKey))) throw new StepRefusal("proof_invalid");
  if (mediaKey && !isProofKeyFor(stopId, mediaKey)) throw new StepRefusal("proof_invalid");
  const code = typeof p.code === "string" ? p.code.trim() : "";
  if (method === "code" && (code === "" || code.length > 32)) throw new StepRefusal("proof_invalid");
  const note = typeof p.note === "string" && p.note.trim() !== "" ? p.note.trim() : null;
  if (note && note.length > 500) throw new StepRefusal("proof_invalid");
  return { method, mediaKey, note: method === "code" ? [`Code ${code}`, note].filter(Boolean).join(" - ") : note };
}

/** Hands every bag of the drop's order to the customer, with proof; the order is delivered. */
export async function deliver(tx: Queryable, input: DeliverInput): Promise<StepOutcome> {
  const s = await lockStop(tx, input.stopId, input.driverId);
  if (s.kind !== "drop") throw new StepRefusal("not_a_drop");
  if (s.status === "done" && s.change_id === input.changeId) return outcome(s.route_id, true);
  if (s.route_status !== "started" || (s.status !== "pending" && s.status !== "arrived")) {
    throw new StepRefusal(s.route_status === "planned" ? "pickups_first" : "stop_settled");
  }
  if (await pickupsUnfinished(tx, s.route_id)) throw new StepRefusal("pickups_first");
  const proof = parseProof(s.id, input.proof);
  await noteLocation(tx, input.driverId, input.location);

  const packages = (
    await tx.query<{ id: string }>(
      `SELECT id::text FROM public.shop_fulfillment WHERE order_id = $1 AND status = 'with_driver' ORDER BY id`,
      [s.order_id],
    )
  ).rows.map((r) => r.id);
  const bags = (
    await tx.query<{ id: string; package_id: string; code: string }>(
      `SELECT p.id::text, p.shop_fulfillment_id::text AS package_id, p.parcel_code AS code FROM public.package_parcel p
        WHERE p.shop_fulfillment_id = ANY($1::uuid[]) AND p.voided_at IS NULL`,
      [packages],
    )
  ).rows;
  const given = new Map<string, "scan" | "typed" | "manual">();
  for (const h of Array.isArray(input.parcels) ? (input.parcels as Array<Record<string, unknown>>) : []) {
    const bag = bags.find((b) => b.id === h.parcelId || (typeof h.parcelCode === "string" && b.code === h.parcelCode.toUpperCase()));
    if (bag && (h.method === "scan" || h.method === "typed" || h.method === "manual")) given.set(bag.id, h.method);
  }
  await recordHandovers(tx, {
    step: "deliver",
    actor: { kind: "driver", driverId: input.driverId },
    routeId: s.route_id,
    changeId: input.changeId,
    parcels: bags.map((b) => ({ parcelId: b.id, method: given.get(b.id) ?? "manual" })),
    allowed: new Map(bags.map((b) => [b.id, b.package_id])),
  });
  const out = outcome(s.route_id);
  out.moves.push(...(await movePackages(tx, packages, ["with_driver"], "delivered")));
  await tx.query(
    `INSERT INTO public.delivery_proof (stop_id, method, media_key, note, captured_by_driver_id, captured_at, change_id)
     VALUES ($1, $2, $3, $4, $5, now(), $6) ON CONFLICT DO NOTHING`,
    [s.id, proof.method, proof.mediaKey, proof.note, input.driverId, input.changeId],
  );
  await finishStop(tx, s.id, "done", input.changeId);
  out.orderIds.push(s.order_id!);
  if (!s.review_set) {
    const who = await customerOf(tx, s.order_id!);
    if (who) {
      await notify(tx, { type: "order_delivered", recipients: [who], subject: { entityId: s.order_id! }, dedupeScope: s.order_id!, channels: ["push", "email"] });
    }
  }
  await finishRouteIfSettled(tx, s.route_id);
  return out;
}

// ── fail ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface FailInput {
  driverId: string;
  stopId: string;
  changeId: string;
  reason: unknown;
  note?: unknown;
  photoKey?: unknown;
  location?: unknown;
}

/**
 * A drop that could not be made (R10): one attempt (a demo route counts none), the bags back on a return stop per
 * warehouse, and the customer told - or, at the attempts limit, the order marked could-not-deliver (commerce's
 * reconciler refunds its items; the fee is kept). The new day follows when the bags are back (returns.ts).
 */
export async function fail(tx: Queryable, input: FailInput): Promise<StepOutcome> {
  const s = await lockStop(tx, input.stopId, input.driverId);
  if (s.kind !== "drop") throw new StepRefusal("not_a_drop");
  if (s.status === "failed" && s.change_id === input.changeId) return outcome(s.route_id, true);
  if (s.route_status !== "started" || (s.status !== "pending" && s.status !== "arrived")) {
    throw new StepRefusal(s.route_status === "planned" ? "pickups_first" : "stop_settled");
  }
  if (await pickupsUnfinished(tx, s.route_id)) throw new StepRefusal("pickups_first");
  const reason = FAILURE_REASONS.find((r) => r === input.reason);
  if (!reason) throw new StepRefusal("reason_invalid");
  const note = typeof input.note === "string" && input.note.trim() !== "" ? input.note.trim() : null;
  if (reason === "other" && note === null) throw new StepRefusal("note_required");
  if (note && note.length > 500) throw new StepRefusal("note_required");
  const photoKey = typeof input.photoKey === "string" && input.photoKey !== "" ? input.photoKey : null;
  if (photoKey && !isProofKeyFor(s.id, photoKey)) throw new StepRefusal("photo_required");
  if (reason !== "other" && !photoKey) throw new StepRefusal("photo_required");
  await noteLocation(tx, input.driverId, input.location);

  await tx.query(`SELECT 1 FROM public."order" WHERE id = $1 FOR UPDATE`, [s.order_id]);
  const out = outcome(s.route_id);
  if (!s.review_set) {
    const attempt = (
      await tx.query<{ id: string }>(
        `INSERT INTO public.delivery_attempt (order_id, stop_id, driver_id, reason, note, photo_key, failed_at, change_id)
         VALUES ($1, $2, $3, $4, $5, $6, now(), $7)
         ON CONFLICT DO NOTHING RETURNING id::text`,
        [s.order_id, s.id, input.driverId, reason, note, photoKey, input.changeId],
      )
    ).rows[0];
    if (!attempt) return outcome(s.route_id, true);
    const counts = (
      await tx.query<{ n: number; lim: number }>(
        `SELECT (SELECT count(*)::int FROM public.delivery_attempt WHERE order_id = $1) AS n,
                COALESCE((SELECT attempts_limit FROM public.delivery_settings WHERE id = 1), 3) AS lim`,
        [s.order_id],
      )
    ).rows[0]!;
    const couldNotDeliver = counts.n >= counts.lim;
    out.attempt = { id: attempt.id, count: counts.n, couldNotDeliver };
    if (couldNotDeliver) {
      await tx.query(`UPDATE public."order" SET could_not_deliver_at = COALESCE(could_not_deliver_at, now()), updated_at = now() WHERE id = $1`, [s.order_id]);
    } else {
      await tellDeliveryFailed(tx, attempt.id);
    }
  }
  await finishStop(tx, s.id, "failed", input.changeId);
  const back = (
    await tx.query<{ id: string; shop_id: string }>(
      `SELECT id::text, shop_id::text FROM public.shop_fulfillment WHERE order_id = $1 AND status = 'with_driver'`,
      [s.order_id],
    )
  ).rows;
  out.moves.push(...(await movePackages(tx, back.map((b) => b.id), ["with_driver"], "returning")));
  await addReturnStops(tx, s.route_id, back.map((b) => b.shop_id));
  out.orderIds.push(s.order_id!);
  await finishRouteIfSettled(tx, s.route_id);
  return out;
}
