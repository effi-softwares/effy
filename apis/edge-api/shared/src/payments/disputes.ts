/**
 * 130: card disputes - the ONE writer of `payment_dispute`, `payment_dispute_event` and `payment_dispute_movement`
 * (`disputes.guard.test.ts`). Called inside the webhook's transaction, after its `stripe_event` insert, so a redelivery
 * does nothing and a failure records nothing (the provider sends it again).
 *
 * Order-proof: every event carries the whole dispute, and one older than the newest applied is ignored (movements are
 * facts with their own ids and are always kept). Staff emails are not sent from here: the admin service's `disputeMail`
 * claims each one, once (`claimDueEmails`, `claimReminders`), and sends it within five minutes.
 */
import { REFUND_BLOCKING_STATUSES, type DisputeEmailKind, type DisputeStatus } from "@effy/shared-types";

import type { Queryable } from "../lib/db";
import type { DisputeEventData } from "./gateway";
import { releaseHeldForOrder } from "./refunds/repository";

export interface DisputeRecorded {
  disputeId: string;
  /** null: the provider named a payment Effy has no record of. */
  orderId: string | null;
  status: DisputeStatus;
  /** The first time this dispute was seen. */
  firstSight: boolean;
  /** Held refunds this event released (the dispute ended in Effy's favour); submit them after the commit. */
  released: string[];
}

interface Row {
  id: string;
  status: DisputeStatus;
  evidence_submitted: boolean;
  last_event_at: Date;
  order_id: string | null;
}

/** Ended in Effy's favour or without money moving: refunds held for it can go. */
const RELEASES: readonly DisputeStatus[] = ["won", "warning_closed", "prevented"];
const ENDED_SQL = `('warning_closed', 'won', 'lost', 'prevented')`;
const BLOCKING_SQL = `(${REFUND_BLOCKING_STATUSES.map((s) => `'${s}'`).join(", ")})`;

const cents = (n: number) => (Math.abs(n) / 100).toFixed(2);

export async function recordDisputeEvent(tx: Queryable, eventId: string, d: DisputeEventData): Promise<DisputeRecorded> {
  const payment = (
    await tx.query<{ id: string; order_id: string }>(
      `SELECT id::text, order_id::text FROM public.payment WHERE stripe_payment_intent_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [d.paymentIntentId],
    )
  ).rows[0];

  // A first sighting may race another event for the same dispute: the insert does nothing for the loser, and both
  // then read the row under its lock.
  const inserted = await tx.query<{ id: string }>(
    `INSERT INTO public.payment_dispute
        (provider_dispute_id, payment_intent_id, payment_id, order_id, amount, currency, reason, status,
         evidence_due_by, evidence_submitted, livemode, opened_at, ended_at, last_event_at)
     VALUES ($1, $2, $3, $4, $5::numeric, $6, $7, $8, $9, $10, $11, $12,
             CASE WHEN $8 IN ${ENDED_SQL} THEN $13::timestamptz END, $13)
     ON CONFLICT (provider_dispute_id) DO NOTHING
     RETURNING id::text`,
    [
      d.id, d.paymentIntentId, payment?.id ?? null, payment?.order_id ?? null, cents(d.amountCents), d.currency,
      d.reason, d.status, d.dueBy, d.evidenceSubmitted, d.livemode, d.createdAt, d.eventCreatedAt,
    ],
  );
  const firstSight = (inserted.rowCount ?? 0) > 0;

  const row = (
    await tx.query<Row>(
      `SELECT id::text, status, evidence_submitted, last_event_at, order_id::text
         FROM public.payment_dispute WHERE provider_dispute_id = $1 FOR UPDATE`,
      [d.id],
    )
  ).rows[0];
  if (!row) throw new Error("disputes: the dispute row vanished inside its transaction");

  let status = row.status;
  if (firstSight) {
    await history(tx, row.id, eventId, d.eventCreatedAt, null, d.status, d.evidenceSubmitted);
  } else if (Date.parse(d.eventCreatedAt) >= row.last_event_at.getTime()) {
    // The newest word wins; an older event changes nothing but its movements.
    await tx.query(
      `UPDATE public.payment_dispute
          SET amount = $2::numeric, currency = $3, reason = $4, status = $5, evidence_due_by = $6,
              evidence_submitted = $7, last_event_at = $8, updated_at = now(),
              ended_at = CASE WHEN $5 IN ${ENDED_SQL} THEN COALESCE(ended_at, $8::timestamptz) END
        WHERE id = $1`,
      [row.id, cents(d.amountCents), d.currency, d.reason, d.status, d.dueBy, d.evidenceSubmitted, d.eventCreatedAt],
    );
    if (row.status !== d.status || row.evidence_submitted !== d.evidenceSubmitted) {
      await history(tx, row.id, eventId, d.eventCreatedAt, row.status, d.status, d.evidenceSubmitted);
    }
    status = d.status;
  }

  for (const m of d.movements) {
    await tx.query(
      `INSERT INTO public.payment_dispute_movement (dispute_id, provider_txn_id, direction, amount, fee, currency, occurred_at)
       VALUES ($1, $2, $3, $4::numeric, $5::numeric, $6, $7)
       ON CONFLICT (provider_txn_id) DO NOTHING`,
      [row.id, m.id, m.amountCents < 0 ? "taken" : "returned", cents(m.amountCents), cents(m.feeCents), m.currency, m.createdAt],
    );
  }

  let released: string[] = [];
  if (RELEASES.includes(status) && row.order_id && !(await stillBlocked(tx, row.order_id))) {
    released = await releaseHeldForOrder(tx, row.order_id);
  }

  return { disputeId: row.id, orderId: row.order_id, status, firstSight, released };
}

async function history(
  tx: Queryable, disputeId: string, eventId: string, at: string, from: DisputeStatus | null, to: DisputeStatus, evidence: boolean,
): Promise<void> {
  await tx.query(
    `INSERT INTO public.payment_dispute_event (dispute_id, provider_event_id, occurred_at, from_status, to_status, evidence_submitted)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (provider_event_id) DO NOTHING`,
    [disputeId, eventId, at, from, to, evidence],
  );
}

/**
 * Staff emails now due (130 FR-005, FR-007): a dispute opened (or a warning raised) and an outcome, each claimed once in
 * the statement that selects it - a crash after the claim loses an email, never sends one twice. Oldest first.
 */
export async function claimDueEmails(q: Queryable): Promise<{ disputeId: string; kind: DisputeEmailKind }[]> {
  const claimed = async (kind: DisputeEmailKind, column: string, where: string) =>
    (
      await q.query<{ id: string }>(
        `UPDATE public.payment_dispute SET ${column} = now() WHERE ${column} IS NULL AND ${where} RETURNING id::text`,
      )
    ).rows.map((r) => ({ disputeId: r.id, kind }));
  return [
    ...(await claimed("warning", "warning_emailed_at", `status IN ('warning_needs_response', 'warning_under_review')`)),
    ...(await claimed("opened", "opened_emailed_at", `status IN ${BLOCKING_SQL}`)),
    ...(await claimed("outcome", "outcome_emailed_at", `ended_at IS NOT NULL`)),
  ];
}

/** Another formal dispute on the same order is still open. */
async function stillBlocked(tx: Queryable, orderId: string): Promise<boolean> {
  const r = await tx.query(
    `SELECT 1 FROM public.payment_dispute WHERE order_id = $1 AND status IN ${BLOCKING_SQL} LIMIT 1`,
    [orderId],
  );
  return (r.rowCount ?? 0) > 0;
}

/** The order's open formal dispute, if any: refunds wait for the bank (130 FR-016). */
export async function blockingDispute(q: Queryable, orderId: string): Promise<string | null> {
  const r = await q.query<{ id: string }>(
    `SELECT id::text FROM public.payment_dispute WHERE order_id = $1 AND status IN ${BLOCKING_SQL}
      ORDER BY opened_at LIMIT 1`,
    [orderId],
  );
  return r.rows[0]?.id ?? null;
}

/** The card money a bank took back for good on this order, in cents (130 FR-017). */
export async function lostDisputeCents(q: Queryable, orderId: string): Promise<number> {
  const r = await q.query<{ cents: string }>(
    `SELECT COALESCE(SUM(round(amount * 100)), 0)::bigint::text AS cents
       FROM public.payment_dispute WHERE order_id = $1 AND status = 'lost'`,
    [orderId],
  );
  return Number(r.rows[0]?.cents ?? 0);
}

/** Reminders (130 FR-006): disputes still needing an answer whose deadline is near, claimed once each. */
export async function claimReminders(q: Queryable): Promise<string[]> {
  const base = `ended_at IS NULL AND status IN ('needs_response', 'warning_needs_response') AND NOT evidence_submitted
                AND evidence_due_by > now()`;
  // One day left: claim the one-day reminder (and the three-day one with it, so it never follows late).
  const oneDay = await q.query<{ id: string }>(
    `UPDATE public.payment_dispute SET reminded_1d_at = now(), reminded_3d_at = COALESCE(reminded_3d_at, now())
      WHERE ${base} AND evidence_due_by <= now() + interval '1 day' AND reminded_1d_at IS NULL
      RETURNING id::text`,
  );
  // Three days left - not for one opened in the last day, whose opening email already said when.
  const threeDays = await q.query<{ id: string }>(
    `UPDATE public.payment_dispute SET reminded_3d_at = now()
      WHERE ${base} AND evidence_due_by <= now() + interval '3 days' AND evidence_due_by > now() + interval '1 day'
        AND reminded_3d_at IS NULL AND opened_at < now() - interval '1 day'
      RETURNING id::text`,
  );
  return [...oneDay.rows, ...threeDays.rows].map((r) => r.id);
}
