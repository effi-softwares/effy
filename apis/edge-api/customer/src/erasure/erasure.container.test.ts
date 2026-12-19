import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql"
import { transactorFor, type ErasureLedgerEntry, type Transactor } from "@effy/edge-shared"
import { credit } from "@effy/edge-shared/points"
import { migrationSql, routeFixture } from "@effy/edge-shared/testing"
import { Pool } from "pg"
import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { digest } from "./fingerprint"
import { runErasure, type ErasureDeps } from "./job"
import { REFUND_MESSAGE_REMOVED } from "./repository"

/**
 * 113 SC-002: after erasure, nothing anywhere in the database names the customer - except a tax invoice Effy issued at
 * their request (FR-014) and the address of an order still on its way (until it finishes). The scan reads every text
 * column of every table, so a table added later with a customer column fails here until erasure handles it.
 */
const RUN = process.env.CONTAINER_TESTS === "1"

let container: StartedPostgreSqlContainer
let pool: Pool
let transact: Transactor
let seq = 0

const KEY = "test-fingerprint-key"
const one = async <T>(sql: string, args: unknown[] = []) => (await pool.query(sql, args)).rows[0] as T
const id = async (sql: string, args: unknown[] = []) => (await one<{ id: string }>(sql, args)).id

interface Marks {
  name: string
  email: string
  phone: string
  street: string
}

interface Seeded {
  customerId: string
  sub: string
  requestId: string
  marks: Marks
  paidOrderId: string
  inTransitOrderId: string
  inTransitFulfilmentId: string
  unpaidOrderId: string
  abandonedOrderId: string
}

async function shop(): Promise<string> {
  return id(`INSERT INTO public.shop (code, name, latitude, longitude) VALUES ($1, 'Shop', -37.8136, 144.9631) RETURNING id::text AS id`, [`S${++seq}${Date.now() % 1e5}`])
}

/** A customer with something personal in every place Effy keeps it, closed with a date in the past. */
async function seedCustomer(opts: { barred?: boolean; due?: boolean } = {}): Promise<Seeded> {
  const n = ++seq
  const marks: Marks = {
    name: `Zelda${n}Q`,
    email: `zelda${n}q@example.test`,
    phone: `+61 400 ${String(n).padStart(3, "0")} 777`,
    street: `${n} Quokka Lane`,
  }
  const sub = `erase-sub-${n}`
  const customerId = await id(
    `INSERT INTO public.customer (cognito_sub, email, given_name, family_name, phone, status, closure_state, stripe_customer_id, avatar)
     VALUES ($1, $2, $3, 'Marks', $4, $5, 'closing', $6, 'w04') RETURNING id::text AS id`,
    [sub, marks.email, marks.name, marks.phone, opts.barred ? "barred" : "active", `cus_${n}`],
  )
  const requestId = await id(
    `INSERT INTO public.customer_closure_request (customer_id, erase_after, verification_method)
     VALUES ($1, now() ${opts.due === false ? "+" : "-"} interval '1 hour', 'email_code') RETURNING id::text AS id`,
    [customerId],
  )

  // Theirs alone.
  await pool.query(
    `INSERT INTO public.customer_address (customer_id, recipient_name, phone, line1, city, postal_code)
     VALUES ($1, $2, $3, $4, 'Carlton', '3053')`,
    [customerId, marks.name, marks.phone, marks.street],
  )
  await pool.query(`INSERT INTO public.cart (customer_id) VALUES ($1)`, [customerId])
  await pool.query(`INSERT INTO public.customer_list (customer_id, name) VALUES ($1, $2)`, [customerId, `${marks.name}'s list`]).catch(
    () => pool.query(`INSERT INTO public.customer_list (customer_id) VALUES ($1)`, [customerId]),
  )
  const feedback = await id(
    `INSERT INTO public.feedback_submission (reference_code, category, message, platform, customer_id, submitter_name, submitter_email)
     VALUES ($1, 'complaint', $2, 'web', $3, $4, $5) RETURNING id::text AS id`,
    [`FB-${n}`, `Please call ${marks.phone}`, customerId, marks.name, marks.email],
  )
  await pool.query(`INSERT INTO public.feedback_reply (submission_id, body, staff_sub) VALUES ($1, $2, 'staff-1')`, [
    feedback,
    `Hi ${marks.name}`,
  ])
  await pool.query(
    `INSERT INTO public.customer_marketing_consent (customer_id, category, granted, surface, via, wording_version)
     VALUES ($1, 'offers', true, 'web', 'settings', 'marketing-2026-11')`,
    [customerId],
  )
  await pool.query(
    `INSERT INTO public.customer_notification_choice (customer_id, category, channel, enabled, surface) VALUES ($1, 'orders', 'email', false, 'web')`,
    [customerId],
  )
  await transact((tx) =>
    credit(tx, {
      customerId, points: 1200, kind: "staff_credit", reason: "goodwill", author: { kind: "staff", sub: "staff-1" }, now: new Date(),
    }),
  )
  await pool.query(`INSERT INTO public.points_expiry_notice (customer_id, expiry_date, points) VALUES ($1, current_date + 30, 1200)`, [
    customerId,
  ])
  const promotionId = await id(
    `INSERT INTO public.promotion (name, kind, trigger, value_type, amount_off, applies_to, published_at, created_by)
     VALUES ($1, 'cart', 'automatic', 'amount', 5, 'cart', now() - interval '1 minute', 'staff-1') RETURNING id::text AS id`,
    [`P${n}`],
  )
  await pool.query(`INSERT INTO public.promotion_customer (promotion_id, customer_id) VALUES ($1, $2)`, [promotionId, customerId])
  await pool.query(
    `INSERT INTO public.device_token (subject_sub, audience, platform, fcm_token) VALUES ($1, 'customer', 'android', $2)`,
    [sub, `tok-${n}`],
  )
  await pool.query(
    `INSERT INTO public.notification (recipient_sub, audience, type, category, title, body, destination, dedupe_key)
     VALUES ($1, 'customer', 'order_paid', 'orders', 'Order placed', $2, '{"kind":"orders"}', $3)`,
    [sub, `Thanks ${marks.name}`, `d-${n}`],
  )
  await pool.query(`INSERT INTO public.newsletter_subscriber (email) VALUES ($1)`, [marks.email])
  await pool.query(
    `INSERT INTO public.email_delivery_status (address, raw_address, last_event_at) VALUES ($1, $2, now())`,
    [marks.email, marks.email],
  )
  await pool.query(
    `INSERT INTO public.email_delivery_event (address, raw_address, event_type, message_id, occurred_at) VALUES ($1, $2, 'bounce', $3, now())`,
    [marks.email, marks.email, `m-${n}`],
  )
  await pool.query(
    `INSERT INTO admin.audit_log (actor_sub, action, target_type, target_id, detail)
     VALUES ('staff-1', 'email_delivery.repair', 'email_address', NULL, $1::jsonb)`,
    [JSON.stringify({ address: marks.email, previousState: "undeliverable", note: `Spoke to ${marks.name}` })],
  )

  const address = JSON.stringify({
    recipientName: marks.name, phone: marks.phone, line1: marks.street, line2: null, city: "Carlton", region: "VIC",
    postalCode: "3053", country: "AU",
  })
  const order = (status: string, extra = "") =>
    id(
      `INSERT INTO public."order" (customer_id, order_number, status, item_subtotal_amount, grand_total_amount, delivery_address,
                                   billing_address, delivery_note, delivery_type, delivery_date, delivery_choice, placed_at)
       VALUES ($1, $2, $3, 40, 40, $4::jsonb, $4::jsonb, $5, 'effy', current_date + 1, 'next', ${status === "paid" ? "now()" : "NULL"}) RETURNING id::text AS id${extra}`,
      [customerId, `EFY-${status.slice(0, 2).toUpperCase()}${n}${++seq}`, status, address, `Ring ${marks.name}`],
    )

  // A paid, finished order: refund request, business identity, receipt, tax invoice.
  const paidOrderId = await order("paid")
  const s = await shop()
  await id(
    `INSERT INTO public.shop_fulfillment (order_id, shop_id, item_count, subtotal_amount, status) VALUES ($1, $2, 1, 40, 'delivered') RETURNING id::text AS id`,
    [paidOrderId, s],
  )
  await pool.query(`INSERT INTO public.refund_request (order_id, customer_id, message) VALUES ($1, $2, $3)`, [
    paidOrderId,
    customerId,
    `It was for ${marks.name} at ${marks.street}`,
  ])
  await pool.query(`INSERT INTO public.order_business_identity (order_id, business_name, abn) VALUES ($1, $2, '12345678901')`, [
    paidOrderId,
    `${marks.name} Pty`,
  ])
  await pool.query(`INSERT INTO public.receipt_dispatch (order_id, reason, recipient) VALUES ($1, 'order_paid', $2)`, [
    paidOrderId,
    marks.email,
  ])
  await pool.query(
    `INSERT INTO public.tax_document (kind, order_id, number, snapshot, issuer) VALUES ('invoice', $1, $2, $3::jsonb, '{}'::jsonb)`,
    [paidOrderId, `INV-${n}`, JSON.stringify({ buyer: { name: `${marks.name} Pty`, email: marks.email } })],
  )

  // A paid order still on its way: keeps its address until it finishes.
  const inTransitOrderId = await order("paid")
  const inTransitFulfilmentId = await id(
    `INSERT INTO public.shop_fulfillment (order_id, shop_id, item_count, subtotal_amount, status) VALUES ($1, $2, 1, 40, 'ready_for_pickup') RETURNING id::text AS id`,
    [inTransitOrderId, s],
  )

  // An unpaid checkout holding a promotion use (RESTRICT): stripped, never deleted.
  const unpaidOrderId = await order("pending_payment")
  await pool.query(
    `INSERT INTO public.promotion_use (promotion_id, customer_id, order_id, goods_amount, status, hold_expires_at)
     VALUES ($1, $2, $3, 5, 'held', now() + interval '10 minutes')`,
    [promotionId, customerId, unpaidOrderId],
  )

  // An abandoned order with a late-payment refund (RESTRICT, and a money record).
  const abandonedOrderId = await order("abandoned")
  await pool.query(
    `INSERT INTO public.refund (order_id, kind, amount, reason, idempotency_key, actor_kind, status)
     VALUES ($1, 'unplaced', 40, 'order_abandoned', $2, 'system', 'succeeded')`,
    [abandonedOrderId, `unplaced:pi_${n}`],
  )

  return { customerId, sub, requestId, marks, paidOrderId, inTransitOrderId, inTransitFulfilmentId, unpaidOrderId, abandonedOrderId }
}

/** Every text-like column of every table in public and admin that contains any mark, as `table.column`. */
async function placesNaming(marks: Marks): Promise<string[]> {
  const cols = (
    await pool.query<{ s: string; t: string; c: string }>(
      `SELECT c.table_schema AS s, c.table_name AS t, c.column_name AS c
         FROM information_schema.columns c
         JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name
        WHERE c.table_schema IN ('public', 'admin') AND t.table_type = 'BASE TABLE'
          AND (c.data_type IN ('text', 'character varying', 'jsonb', 'json') OR c.udt_name = 'citext')`,
    )
  ).rows
  const needles = [marks.name, marks.email, marks.phone, marks.street].map((m) => `%${m.toLowerCase()}%`)
  const found: string[] = []
  for (const { s, t, c } of cols) {
    const hit = await pool.query(
      `SELECT 1 FROM "${s}"."${t}" WHERE lower("${c}"::text) LIKE ANY($1::text[]) LIMIT 1`,
      [needles],
    )
    if ((hit.rowCount ?? 0) > 0) found.push(`${t}.${c}`)
  }
  return found.sort()
}

function fakes(over: Partial<ErasureDeps> = {}) {
  const calls = {
    /** Every outside step, in order. */
    order: [] as string[],
    ledger: [] as ErasureLedgerEntry[],
    provider: [] as string[],
    signIn: [] as string[],
    labels: [] as string[],
    emails: [] as [string, string][],
    analytics: [] as string[][],
  }
  const deps: ErasureDeps = {
    transact,
    q: pool,
    writeLedger: async (e) => void (calls.order.push("ledger"), calls.ledger.push(e)),
    deleteProviderCustomer: async (c) => void (calls.order.push("provider"), calls.provider.push(c)),
    deleteSignIn: async (s) => void (calls.order.push("sign-in"), calls.signIn.push(s)),
    deleteFile: async (k) => void calls.labels.push(k),
    analyticsDeleter: async () => async (ids) => void calls.analytics.push(ids),
    sendErased: async (to, on) => void (calls.order.push("email"), calls.emails.push([to, on])),
    fingerprintKey: async () => KEY,
    ...over,
  }
  return { deps, calls }
}

describe.skipIf(!RUN)("113 - account erasure against real PostgreSQL", () => {
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:16-alpine").start()
    pool = new Pool({ connectionString: container.getConnectionUri() })
    await pool.query(migrationSql())
    transact = transactorFor(pool)
  }, 300_000)

  afterAll(async () => {
    await pool?.end()
    await container?.stop()
  })

  it("leaves nothing that names the customer, apart from the issued invoice and an order still on its way", async () => {
    const c = await seedCustomer()
    expect((await placesNaming(c.marks)).length).toBeGreaterThan(10)

    const { deps, calls } = fakes()
    const out = await runErasure(deps)
    expect(out.counts).toMatchObject({ erased: 1, retried: 0, pointsForfeited: 1200 })
    expect(out.problems).toEqual([])
    expect(calls.provider).toEqual([expect.stringMatching(/^cus_/)])
    expect(calls.signIn).toEqual([c.sub])
    expect(calls.labels).toEqual([])

    expect(await placesNaming(c.marks)).toEqual(["order.billing_address", "order.delivery_address", "order.delivery_note", "tax_document.snapshot"])
    const transit = await one<{ delivery_address: Record<string, unknown> }>(`SELECT delivery_address FROM public."order" WHERE id = $1`, [
      c.inTransitOrderId,
    ])
    expect(transit.delivery_address).toHaveProperty("line1", c.marks.street)

    // The order finishes; the next run clears it.
    await pool.query(`UPDATE public.shop_fulfillment SET status = 'delivered' WHERE id = $1`, [c.inTransitFulfilmentId])
    const later = await runErasure(fakes().deps)
    expect(later.counts.ordersScrubbedLater).toBeGreaterThanOrEqual(1)
    expect(await placesNaming(c.marks)).toEqual(["tax_document.snapshot"])
  })

  it("115: removes the unsubscribe token and the record of which automatic messages reached them", async () => {
    const c = await seedCustomer()
    await pool.query(`UPDATE public.customer SET email_unsubscribe_token = $2 WHERE id = $1`, [c.customerId, "T".repeat(43)])
    const automationId = await id(
      `INSERT INTO public.message_automation (name, kind, audience, destination, title, body, mode, trigger_kind, trigger_value, created_by)
       VALUES ('Win back', 'offer', 'customer', '{"kind":"home"}'::jsonb, 'From Effy', 'We miss you at Effy', 'trigger', 'not_ordered_days', 30, 'staff-1')
       RETURNING id::text AS id`,
    )
    const runId = await id(
      `INSERT INTO public.message_automation_run (automation_id, outcome, matched) VALUES ($1, 'nobody', 0) RETURNING id::text AS id`,
      [automationId],
    )
    await pool.query(
      `INSERT INTO public.message_automation_recipient (automation_id, customer_id, occurrence_key, run_id) VALUES ($1, $2, 'none', $3)`,
      [automationId, c.customerId, runId],
    )

    await runErasure(fakes().deps)

    expect(await one(`SELECT email_unsubscribe_token FROM public.customer WHERE id = $1`, [c.customerId])).toEqual({ email_unsubscribe_token: null })
    expect((await pool.query(`SELECT 1 FROM public.message_automation_recipient WHERE customer_id = $1`, [c.customerId])).rowCount).toBe(0)
  })

  it("116: removes a queued badge correction for the account", async () => {
    const c = await seedCustomer()
    await pool.query(`INSERT INTO public.notification_badge_correction (recipient_sub, audience) VALUES ($1, 'customer')`, [c.sub])
    await runErasure(fakes().deps)
    expect((await pool.query(`SELECT 1 FROM public.notification_badge_correction WHERE recipient_sub = $1`, [c.sub])).rowCount).toBe(0)
  })

  it("keeps every order, stripped to suburb and postcode, and forfeits the points against the empty record", async () => {
    const c = await seedCustomer()
    await runErasure(fakes().deps)

    const orders = await pool.query<{ id: string; delivery_address: Record<string, unknown>; delivery_note: string | null }>(
      `SELECT id::text AS id, delivery_address, delivery_note FROM public."order" WHERE customer_id = $1`,
      [c.customerId],
    )
    expect(orders.rows.map((o) => o.id).sort()).toEqual(
      [c.paidOrderId, c.inTransitOrderId, c.unpaidOrderId, c.abandonedOrderId].sort(),
    )
    const paid = orders.rows.find((o) => o.id === c.paidOrderId)!
    expect(paid.delivery_address).toEqual({ city: "Carlton", region: "VIC", postalCode: "3053", country: "AU" })
    expect(paid.delivery_note).toBeNull()
    expect(await one(`SELECT message FROM public.refund_request WHERE order_id = $1`, [c.paidOrderId])).toEqual({
      message: REFUND_MESSAGE_REMOVED,
    })
    expect(await one(`SELECT count(*)::int AS n FROM public.refund WHERE order_id = $1`, [c.abandonedOrderId])).toEqual({ n: 1 })

    expect(
      await one(`SELECT points, kind FROM public.points_entry WHERE customer_id = $1 AND kind = 'forfeited'`, [c.customerId]),
    ).toEqual({ points: -1200, kind: "forfeited" })
    expect(await one(`SELECT public.points_usable($1, now()) AS u`, [c.customerId])).toEqual({ u: 0 })

    expect(
      await one(
        `SELECT email, given_name, family_name, phone, stripe_customer_id, avatar, closure_state, (erased_at IS NOT NULL) AS erased
           FROM public.customer WHERE id = $1`,
        [c.customerId],
      ),
    ).toEqual({ email: null, given_name: null, family_name: null, phone: null, stripe_customer_id: null, avatar: null, closure_state: "erased", erased: true })
    expect(await one(`SELECT (erased_at IS NOT NULL) AS erased FROM public.customer_closure_request WHERE id = $1`, [c.requestId])).toEqual({
      erased: true,
    })
  })

  it("frees the email for a new, empty account", async () => {
    const c = await seedCustomer()
    await runErasure(fakes().deps)
    const fresh = await id(`INSERT INTO public.customer (cognito_sub, email) VALUES ('new-sub-${c.sub}', $1) RETURNING id::text AS id`, [
      c.marks.email,
    ])
    expect(fresh).not.toBe(c.customerId)
    expect(await one(`SELECT count(*)::int AS n FROM public."order" WHERE customer_id = $1`, [fresh])).toEqual({ n: 0 })
  })

  it("never erases a closure that was restored, or one not yet due", async () => {
    const restored = await seedCustomer()
    await pool.query(
      `UPDATE public.customer_closure_request SET cancelled_at = now(), cancelled_reason = 'restored_by_customer' WHERE id = $1`,
      [restored.requestId],
    )
    await pool.query(`UPDATE public.customer SET closure_state = 'open' WHERE id = $1`, [restored.customerId])
    const notDue = await seedCustomer({ due: false })

    await runErasure(fakes().deps)

    for (const c of [restored, notDue]) {
      expect(await one(`SELECT email FROM public.customer WHERE id = $1`, [c.customerId])).toEqual({ email: c.marks.email })
    }
  })

  it("a failed sign-in removal leaves the account closing, and the next run finishes it", async () => {
    const c = await seedCustomer()
    class TooManyRequestsException extends Error {
      override name = "TooManyRequestsException"
    }
    const failing = fakes({
      deleteSignIn: async () => {
        throw new TooManyRequestsException("slow down")
      },
    })
    const first = await runErasure(failing.deps)
    expect(first.counts).toMatchObject({ erased: 0, retried: 1 })
    expect(first.problems).toEqual(["sign-in: TooManyRequestsException"])
    expect(await one(`SELECT closure_state FROM public.customer WHERE id = $1`, [c.customerId])).toEqual({ closure_state: "closing" })

    const second = await runErasure(fakes().deps)
    expect(second.counts.erased).toBe(1)
    // Twice changes nothing more.
    const third = await runErasure(fakes().deps)
    expect(third.counts.erased).toBe(0)
    expect(await one(`SELECT count(*)::int AS n FROM public.points_entry WHERE customer_id = $1 AND kind = 'forfeited'`, [c.customerId])).toEqual({ n: 1 })
  })

  it("keeps a fingerprint only for a barred account (email and phone)", async () => {
    const open = await seedCustomer()
    const barred = await seedCustomer({ barred: true })
    await runErasure(fakes().deps)

    const prints = await pool.query<{ kind: string; digest: Buffer }>(`SELECT kind, digest FROM public.erased_barred_fingerprint`)
    const has = (kind: "email" | "phone", value: string) =>
      prints.rows.some((p) => p.kind === kind && p.digest.equals(digest(kind, value, KEY)))
    expect(has("email", barred.marks.email)).toBe(true)
    expect(has("phone", barred.marks.phone)).toBe(true)
    expect(has("email", open.marks.email)).toBe(false)
  })

  it("122: the list first, then the provider and the sign-in, then one email after the commit", async () => {
    const c = await seedCustomer()
    const { deps, calls } = fakes({ now: () => new Date("2026-12-29T14:30:00Z") })
    await runErasure(deps)
    expect(calls.order).toEqual(["ledger", "provider", "sign-in", "email"])
    expect(calls.ledger[0]).toMatchObject({ customerId: c.customerId, closureId: c.requestId })
    // 1:30am on the 30th in Melbourne.
    expect(calls.emails).toEqual([[c.marks.email, "2026-12-30"]])
    // Nothing anywhere remembers the address the email went to (FR-015).
    expect(await placesNaming({ ...c.marks, name: "no-such-name", street: "no-such-street", phone: "no-such-phone" })).toEqual(["tax_document.snapshot"])

    const again = fakes()
    await runErasure(again.deps)
    expect(again.calls.emails).toEqual([])
  })

  it("122: no ledger entry, no erasure - and a failed email leaves the account erased", async () => {
    const c = await seedCustomer()
    const noLedger = fakes({ writeLedger: async () => { throw new Error("s3") } })
    const first = await runErasure(noLedger.deps)
    expect(first.counts).toMatchObject({ erased: 0, retried: 1 })
    expect(first.problems).toContain("ledger: Error")
    expect(noLedger.calls.provider).toEqual([])

    await runErasure(fakes().deps)
    expect(await one(`SELECT closure_state, (SELECT completion_email_at IS NOT NULL FROM public.customer_closure_request WHERE id = $2) AS told FROM public.customer WHERE id = $1`, [c.customerId, c.requestId]))
      .toEqual({ closure_state: "erased", told: true })
  })

  it("122: an erasure applied again after a restored backup sends no second email", async () => {
    const c = await seedCustomer()
    await pool.query(`UPDATE public.customer_closure_request SET completion_email_at = now() WHERE id = $1`, [c.requestId])
    const { deps, calls } = fakes()
    const out = await runErasure(deps)
    expect(out.counts.erased).toBe(1)
    expect(calls.emails).toEqual([])
  })

  it("122: a transaction that fails sends nothing, and owes nothing", async () => {
    const c = await seedCustomer()
    let n = 0
    const { deps, calls } = fakes({
      // The first call claims; the second is the account's own transaction.
      transact: (fn) => (++n === 2 ? Promise.reject(new Error("db")) : transact(fn)),
    })
    const out = await runErasure(deps)
    expect(out.counts).toMatchObject({ erased: 0, retried: 1 })
    expect(calls.emails).toEqual([])
    expect(await one(`SELECT completion_email_at FROM public.customer_closure_request WHERE id = $1`, [c.requestId])).toEqual({ completion_email_at: null })
    await runErasure(fakes().deps)
  })

  describe("122: delivery photos", () => {
    async function proof(orderId: string, daysAgo: number, method = "photo") {
      const n = ++seq
      const driverId = await id(
        `INSERT INTO public.driver (cognito_sub, name, work_email) VALUES ($1, 'Ada', ($1 || '@example.test')::citext) RETURNING id::text AS id`, [`drv-${n}`])
      const { routeId } = await routeFixture(pool, driverId, { status: "finished" })
      const stopId = await id(
        `INSERT INTO public.route_stop (route_id, seq, kind, order_id, status, finished_at) VALUES ($1, 1, 'drop', $2, 'done', now()) RETURNING id::text AS id`, [routeId, orderId])
      return id(
        `INSERT INTO public.delivery_proof (stop_id, method, media_key, captured_by_driver_id, captured_at, change_id)
         VALUES ($1, $2, $3, $4, now() - make_interval(days => $5), gen_random_uuid()) RETURNING id::text AS id`,
        [stopId, method, method === "contactless" ? null : `proof/${driverId}/${n}.jpg`, driverId, daysAgo])
    }
    const media = (proofId: string) => one<{ media_key: string | null; removed: boolean }>(
      `SELECT media_key, media_removed_at IS NOT NULL AS removed FROM public.delivery_proof WHERE id = $1`, [proofId])

    it("go 180 days after the delivery, for erased customers only; a file that can't be deleted keeps its key", async () => {
      const gone = await seedCustomer()
      const old = await proof(gone.paidOrderId, 181)
      const recent = await proof(gone.abandonedOrderId, 179)
      const open = await seedCustomer({ due: false })
      const kept = await proof(open.paidOrderId, 400)
      const contactless = await proof(open.abandonedOrderId, 400, "contactless")

      const failing = fakes({ deleteFile: async (k) => { if (k.startsWith("proof/")) throw new Error("s3") } })
      const first = await runErasure(failing.deps)
      expect(first.counts.photosRemoved).toBe(0)
      expect(first.problems).toContain("photo: Error")
      expect((await media(old)).media_key).toMatch(/^proof\//)

      const { deps, calls } = fakes()
      const second = await runErasure(deps)
      expect(second.counts.photosRemoved).toBe(1)
      expect(calls.labels.filter((k) => k.startsWith("proof/"))).toHaveLength(1)
      expect(await media(old)).toEqual({ media_key: null, removed: true })
      for (const p of [recent, kept]) expect((await media(p)).media_key).toMatch(/^proof\//)
      expect(await media(contactless)).toEqual({ media_key: null, removed: false })
    })

    // 135: a failed drop carries a photo of the door and a note the driver wrote about the customer's address.
    it("135: a failed drop's note goes with the customer, and its door photo by the same 180 days", async () => {
      const gone = await seedCustomer()
      const n = ++seq
      const driverId = await id(
        `INSERT INTO public.driver (cognito_sub, name, work_email) VALUES ($1, 'Ada', ($1 || '@example.test')::citext) RETURNING id::text AS id`, [`drv-${n}`])
      const { routeId } = await routeFixture(pool, driverId, { status: "finished" })
      const stopId = await id(
        `INSERT INTO public.route_stop (route_id, seq, kind, order_id, status, finished_at) VALUES ($1, 1, 'drop', $2, 'failed', now()) RETURNING id::text AS id`,
        [routeId, gone.paidOrderId])
      const attemptId = await id(
        `INSERT INTO public.delivery_attempt (order_id, stop_id, driver_id, reason, note, photo_key, failed_at, change_id)
         VALUES ($1, $2, $3, 'nobody_home', 'Dog in the yard, gate code 1234', $4, now() - interval '181 days', gen_random_uuid()) RETURNING id::text AS id`,
        [gone.paidOrderId, stopId, driverId, `proof/${stopId}/door.jpg`])

      await runErasure(fakes().deps)
      expect(await one(
        `SELECT note, note_erased_at IS NOT NULL AS note_gone, photo_key, photo_removed_at IS NOT NULL AS photo_gone FROM public.delivery_attempt WHERE id = $1`,
        [attemptId],
      )).toEqual({ note: null, note_gone: true, photo_key: null, photo_gone: true })
    })
  })

  describe("122: analytics", () => {
    it("asks for the customer id and the sign-in id, once, when the provider accepts", async () => {
      await runErasure(fakes().deps)
      const c = await seedCustomer()
      const { deps, calls } = fakes()
      const out = await runErasure(deps)
      expect(calls.analytics).toEqual([[c.customerId, c.sub]])
      expect(out.counts).toMatchObject({ analyticsRequested: 1, analyticsPending: 0 })
      const again = fakes()
      await runErasure(again.deps)
      expect(again.calls.analytics).toEqual([])
    })

    it("a refusal never holds up erasure and is tried again", async () => {
      const c = await seedCustomer()
      const refused = fakes({ analyticsDeleter: async () => async () => { throw new Error("503") } })
      const first = await runErasure(refused.deps)
      expect(first.counts).toMatchObject({ erased: 1, analyticsRequested: 0, analyticsPending: 1 })
      expect(first.problems).toContain("analytics: Error")
      expect(await one(`SELECT attempts FROM public.analytics_deletion WHERE customer_id = $1`, [c.customerId])).toEqual({ attempts: 1 })
      expect((await runErasure(fakes().deps)).counts).toMatchObject({ analyticsRequested: 1, analyticsPending: 0 })
    })

    it("not configured: it waits, quietly; an unseeded key is said", async () => {
      await seedCustomer()
      const quiet = await runErasure(fakes({ analyticsDeleter: async () => null }).deps)
      expect(quiet.counts.analyticsPending).toBe(1)
      expect(quiet.problems).toEqual([])
      const said = await runErasure(fakes({ analyticsDeleter: async () => { throw new Error("unseeded") } }).deps)
      expect(said.problems).toEqual(["analytics: Error"])
      await runErasure(fakes().deps)
    })
  })
})
