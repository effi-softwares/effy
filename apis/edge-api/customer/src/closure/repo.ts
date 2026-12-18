import { DELETION_GRACE_DAYS } from "@effy/shared-types"
import { pooled, query, withTransaction } from "@effy/edge-shared"
import { balanceSummary } from "@effy/edge-shared/points"

import { CUSTOMER_COLUMNS, type CustomerRow } from "../customer/model"
import { realOrderSql } from "@effy/edge-shared/review"

/** Every statement is scoped by the resolved internal customer id. */

/**
 * How long a paid order blocks closure: how long goods may still be in transit (hours for groceries,
 * 7 days as a backstop). Not the 30-day grace period, which answers a different question; a longer
 * bound would stop weekly shoppers from ever deleting.
 */
export const IN_TRANSIT_BLOCK_DAYS = 7

export interface BlockingOrderRow {
  id: string
  /** The `EFY-…` reference. */
  order_number: string
  status: string
  created_at: Date
  clears_at: Date
}

/** Projects no order data into the account domain. `clears_at` is computed in SQL and never null: a block must state its end. */
export async function findBlockingOrders(customerId: string): Promise<BlockingOrderRow[]> {
  const res = await query<BlockingOrderRow>(
    `SELECT o.id,
            o.order_number,
            o.status,
            o.created_at,
            -- ⚠ NEVER NULL: a block must state when it ends, and the DTO's non-nullable field makes
            -- any other blocker unrepresentable.
            o.created_at + ($2 || ' days')::interval AS clears_at
       FROM public."order" o
      WHERE o.customer_id = $1
        -- Only a paid order on its way blocks. An unpaid checkout no longer does (113): closing the
        -- account closes it (findUnpaidOrders + abandonOrder).
        AND o.status = 'paid'
        -- 129: a review account's prepared history and demo work never block, and are never named.
        AND ${realOrderSql("o")}
        AND o.created_at > now() - ($2 || ' days')::interval
        -- The fulfilment term: an order blocks while ANY package is not yet finished.
        -- ⚠ The finished states are LISTED, so a new working state blocks (safe by default)
        -- while a new finished one must be added here deliberately.
        AND EXISTS (
              SELECT 1
                FROM public.shop_fulfillment f
               WHERE f.order_id = o.id
                 AND f.status NOT IN ('delivered', 'sent_by_courier', 'could_not_deliver', 'cant_supply', 'withdrawn')
            )
      ORDER BY o.created_at DESC`,
    [customerId, String(IN_TRANSIT_BLOCK_DAYS)],
  )
  return res.rows
}

/** 113: the customer's checkouts still awaiting payment, closed (abandoned) when they close the account. */
export interface UnpaidOrderRow {
  id: string
  order_number: string
  /** The provider's payment, when checkout got that far. */
  intent: string | null
}

export async function findUnpaidOrders(customerId: string): Promise<UnpaidOrderRow[]> {
  const res = await query<UnpaidOrderRow>(
    `SELECT o.id::text AS id, o.order_number,
            (SELECT p.stripe_payment_intent_id FROM public.payment p WHERE p.order_id = o.id) AS intent
       FROM public."order" o
      WHERE o.customer_id = $1 AND o.status = 'pending_payment'
      ORDER BY o.created_at`,
    [customerId],
  )
  return res.rows
}

/** How long a closed account can be recovered; not the order-block window. */
export const GRACE_PERIOD_DAYS = DELETION_GRACE_DAYS

export interface ClosureRequestRow {
  id: string
  customer_id: string
  requested_at: Date
  erase_after: Date
  verification_method: string
  cancelled_at: Date | null
  cancelled_reason: string | null
}

/** null when there is none. */
export async function findLiveRequest(customerId: string): Promise<ClosureRequestRow | null> {
  const res = await query<ClosureRequestRow>(
    `SELECT id, customer_id, requested_at, erase_after, verification_method,
            cancelled_at, cancelled_reason
       FROM public.customer_closure_request
      WHERE customer_id = $1
        AND cancelled_at IS NULL`,
    [customerId],
  )
  return res.rows[0] ?? null
}

/**
 * One transaction. The service re-checks blockers inside it (an order can arrive after the preview).
 * `erase_after` is stored, not derived: the customer was told that date.
 */
export async function closeAccount(input: {
  customerId: string
  cognitoSub: string
  verificationMethod: "email_code"
}): Promise<{ customer: CustomerRow; requestedAt: Date; eraseAfter: Date }> {
  return withTransaction(async (tx) => {
    const req = await tx.query<{ requested_at: Date; erase_after: Date }>(
      `INSERT INTO public.customer_closure_request
            (customer_id, erase_after, verification_method)
       VALUES ($1, now() + ($2 || ' days')::interval, $3)
       RETURNING requested_at, erase_after`,
      [input.customerId, String(GRACE_PERIOD_DAYS), input.verificationMethod],
    )

    const cust = await tx.query<CustomerRow>(
      `UPDATE public.customer
          SET closure_state = 'closing',
              updated_at    = now()
        WHERE cognito_sub = $1
        RETURNING ${CUSTOMER_COLUMNS}`,
      [input.cognitoSub],
    )

    // 109: the closure signs out every session, so no push may reach this person any more. Their notifications
    // themselves go when the account is erased (the notifications purge, after `erase_after`).
    await tx.query(`DELETE FROM public.device_token WHERE subject_sub = $1 AND audience = 'customer'`, [input.cognitoSub])

    return { customer: cust.rows[0]!, requestedAt: req.rows[0]!.requested_at, eraseAfter: req.rows[0]!.erase_after }
  })
}

/**
 * The only way out of the window, and an explicit call: signing in shows the choice but never makes
 * it, or anyone holding the token could un-delete the account. null when there was nothing to cancel.
 * A barred account can't be restored (122): its owner may delete it, and that is all.
 */
export async function restoreAccount(input: {
  customerId: string
  cognitoSub: string
}): Promise<CustomerRow | null> {
  return withTransaction(async (tx) => {
    const cancelled = await tx.query<{ id: string }>(
      `UPDATE public.customer_closure_request
          SET cancelled_at     = now(),
              cancelled_reason = 'restored_by_customer',
              updated_at       = now()
        WHERE customer_id  = $1
          AND cancelled_at IS NULL
          -- 113 FR-009: past the date the customer was told, it can't be undone, even before erasure runs.
          AND erase_after > now()
          AND EXISTS (SELECT 1 FROM public.customer c WHERE c.id = $1 AND c.status = 'active')
        RETURNING id`,
      [input.customerId],
    )
    if (cancelled.rows.length === 0) return null

    const cust = await tx.query<CustomerRow>(
      `UPDATE public.customer
          SET closure_state = 'open',
              updated_at    = now()
        WHERE cognito_sub = $1
        RETURNING ${CUSTOMER_COLUMNS}`,
      [input.cognitoSub],
    )
    return cust.rows[0] ?? null
  })
}

/** From @effy/edge-shared/points, as the account page shows. Nothing is forfeited by reading it. */
export async function findPointsHeld(customerId: string): Promise<{ points: number; valueCents: number }> {
  const s = await balanceSummary(pooled, customerId, new Date())
  return { points: s.usable, valueCents: s.valueCents }
}
