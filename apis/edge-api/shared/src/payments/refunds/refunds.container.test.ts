import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { transactorFor, type Transactor } from "../../lib/db";
import { dayLoadSql } from "../../delivery/days";
import { migrationSql } from "../../testing/migrations";
import { finalizeSucceeded } from "../finalize";
import { RefusedError, type CreateRefundInput, type PaymentGateway, type Refund, type WebhookEvent } from "../gateway";
import {
  AlreadyCancelledError, CeilingExceededError, LineOverRefundedError, LinesNotYoursError, NotCancellableError, PaymentDisputedError, ProviderRefusedError,
  RefundOrderNotFoundError, RequestAlreadyOpenError, RequestNotFoundError,
} from "./errors";
import { cancelHeldRefund, createRefundRepository, recordRefundIn, releaseHeldRefund } from "./repository";
import { claimDueEmails, claimReminders, recordDisputeEvent } from "../disputes";
import type { DisputeEventData } from "../gateway";
import { createRefundService, type IssueInput, type RefundService } from "./service";

/**
 * Refunds, cancellation and refund requests against the real schema: the rules are row locks, unique
 * keys and where clauses. Only the provider is faked.
 */
const RUN = process.env.CONTAINER_TESTS === "1";
const d = RUN ? describe : describe.skip;

/** The provider's refund side, in memory, keyed on the idempotency key as the real one is. */
function fakeProvider() {
  const byKey = new Map<string, Refund & { intent: string }>();
  let n = 0;
  let mode: "ok" | "timeout" | "timeout-after-accepting" | "refuse" = "ok";
  const calls: CreateRefundInput[] = [];
  const gw = {
    async createRefund(input: CreateRefundInput) {
      calls.push(input);
      if (mode === "refuse") throw new RefusedError("charge_already_refunded");
      if (mode === "timeout") throw new Error("socket hang up");
      let r = byKey.get(input.idempotencyKey);
      if (!r) {
        r = { id: `re_${++n}_${Math.random().toString(36).slice(2, 8)}`, status: "pending", failureReason: "", amountCents: input.amountCents, metadata: input.metadata ?? {}, intent: input.paymentIntentId };
        byKey.set(input.idempotencyKey, r);
      }
      if (mode === "timeout-after-accepting") throw new Error("socket hang up");
      return r;
    },
    async listRefunds(intent: string) {
      return [...byKey.values()].filter((r) => r.intent === intent);
    },
  } as unknown as PaymentGateway;
  return { gw, calls, created: () => byKey.size, set: (m: typeof mode) => { mode = m; } };
}

let container: StartedPostgreSqlContainer;
let pool: Pool;
let transact: Transactor;
let provider: ReturnType<typeof fakeProvider>;
let svc: RefundService;
let shopA: string;
let shopB: string;
const product: Record<string, string> = {};
let seq = 0;

const one = async <T>(sql: string, args: unknown[] = []) => (await pool.query(sql, args)).rows[0] as T;
const count = async (sql: string, args: unknown[] = []) => Number((await one<{ n: string }>(`SELECT count(*) AS n FROM (${sql}) q`, args)).n);
const refunds = (orderId: string) =>
  pool.query<{ kind: string; amount: string; status: string; actor_kind: string; actor_sub: string | null; provider_refund_id: string | null }>(
    `SELECT kind, amount::text, status, actor_kind, actor_sub, provider_refund_id FROM public.refund WHERE order_id = $1 ORDER BY created_at, id`,
    [orderId],
  ).then((r) => r.rows);
const stockOf = async (name: string) => (await one<{ n: number }>(`SELECT stock_on_hand AS n FROM public.product_variant WHERE product_id = $1`, [product[name]])).n;

/** A paid order: 2 × Tracked (5.00) from shop a and 1 × Plain (10.00) from shop B, plus 6.00 delivery = 26.00. */
async function paidOrder() {
  const tag = `rf-${++seq}`;
  const customerId = (await one<{ id: string }>(`INSERT INTO public.customer (cognito_sub, email) VALUES ($1, $2) RETURNING id::text AS id`, [tag, `${tag}@example.test`])).id;
  const orderId = (
    await one<{ id: string }>(
      `INSERT INTO public."order" (customer_id, order_number, status, currency, item_subtotal_amount, grand_total_amount, delivery_fee_amount, delivery_address, delivery_type, delivery_date, delivery_choice)
       VALUES ($1, $2, 'pending_payment', 'AUD', 20.00, 26.00, 6.00, '{}'::jsonb, 'effy', current_date + 1, 'next') RETURNING id::text AS id`,
      [customerId, `EFY-${tag}`],
    )
  ).id;
  const item: Record<string, string> = {};
  for (const [name, shop, price, qty] of [["Tracked", shopA, "5.00", 2], ["Plain", shopB, "10.00", 1]] as const) {
    item[name] = (
      await one<{ id: string }>(
        `INSERT INTO public.order_item (order_id, product_id, variant_id, shop_id, product_name, unit_price_amount, quantity, line_subtotal_amount, shop_unit_price_amount, shop_line_subtotal_amount)
         VALUES ($1, $2, (SELECT v.id FROM public.product_variant v WHERE v.product_id = ($2)::uuid ORDER BY v.position LIMIT 1), $3, $4, $5::numeric, $6::int, $5::numeric * $6::int, $5::numeric, $5::numeric * $6::int) RETURNING id::text AS id`,
        [orderId, product[name], shop, name, price, qty],
      )
    ).id;
  }
  const intent = `pi_${tag}`;
  await pool.query(
    `INSERT INTO public.payment (order_id, provider, stripe_payment_intent_id, amount, currency, status) VALUES ($1, 'stripe', $2, 26.00, 'AUD', 'requires_payment')`,
    [orderId, intent],
  );
  await transact((tx) => finalizeSucceeded(tx, orderId));
  return { orderId, customerId, item, intent };
}

/** As `paidOrder`, part- or wholly-paid with points at one cent each; the total stays 26.00. */
async function pointsPaidOrder(cardCents: number) {
  const o = await paidOrder();
  const points = 2600 - cardCents;
  await pool.query(
    `UPDATE public."order" SET points_used = $2::int, points_cents_per_point = 1, points_value_amount = $2::int / 100.0 WHERE id = $1`,
    [o.orderId, points],
  );
  if (cardCents === 0) {
    await pool.query(`UPDATE public.payment SET provider = 'points', stripe_payment_intent_id = NULL, amount = 0 WHERE order_id = $1`, [o.orderId]);
  } else {
    await pool.query(`UPDATE public.payment SET amount = $2::numeric / 100 WHERE order_id = $1`, [o.orderId, cardCents]);
  }
  return o;
}
const pointsBack = async (orderId: string) =>
  Number((await one<{ n: string }>(`SELECT COALESCE(SUM(points), 0) AS n FROM public.points_entry WHERE order_id = $1 AND kind = 'returned'`, [orderId])).n);
const splitRows = (orderId: string) =>
  pool.query<{ amount: string; card_amount: string | null; points_returned: number; status: string }>(
    `SELECT amount::text, card_amount::text, points_returned, status FROM public.refund WHERE order_id = $1 ORDER BY created_at, id`,
    [orderId],
  ).then((r) => r.rows);

const goodwill = (orderId: string, amount: string, over: Partial<IssueInput> = {}): IssueInput => ({
  orderId, kind: "goodwill", reason: "goodwill", note: "Sorry about the delay", lines: [], amount, actorSub: "staff-1", actorKind: "back_office", ...over,
});
const items = (orderId: string, lines: IssueInput["lines"], over: Partial<IssueInput> = {}): IssueInput => ({
  orderId, kind: "item", reason: "item_not_supplied", note: "", lines, amount: "", actorSub: "staff-1", actorKind: "back_office", ...over,
});
const setPortions = (orderId: string, status: string, shop?: string) =>
  pool.query(`UPDATE public.shop_fulfillment SET status = $2 WHERE order_id = $1 AND ($3::uuid IS NULL OR shop_id = $3::uuid)`, [orderId, status, shop ?? null]);

d("070 - refunds and cancellation against the real schema", () => {
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:16-alpine").start();
    pool = new Pool({ connectionString: container.getConnectionUri(), max: 12 });
    await pool.query(migrationSql());
    transact = transactorFor(pool);

    [shopA, shopB] = (
      await pool.query<{ id: string }>(`INSERT INTO public.shop (code, name, latitude, longitude) VALUES ('RFA', 'Refund A', -37.8136, 144.9631), ('RFB', 'Refund B', -37.8136, 144.9631) RETURNING id::text AS id`)
    ).rows.map((r) => r.id) as [string, string];
    await pool.query(`INSERT INTO public.category (key, name) VALUES ('rf-cat', 'Refund category')`);
    for (const [name, shop, price, tracked] of [["Tracked", shopA, "5.00", true], ["Plain", shopB, "10.00", false]] as const) {
      product[name] = (
        await one<{ id: string }>(
          `WITH p AS (INSERT INTO public.product (shop_id, primary_category_id, storage, gst_status, age_restricted, name, short_description, created_by, status, approved_at) VALUES ($1, (SELECT id FROM public.category WHERE key='rf-cat'), 'ambient', 'gst_free', false, $2, 'd', 'seed', 'active', now()) RETURNING *),
     pv AS (INSERT INTO public.product_variant (product_id, shop_id, shop_price_amount, price_amount, stock_tracked, stock_on_hand) SELECT p.id, p.shop_id, COALESCE($3::numeric, $3::numeric)::numeric, ($3::numeric)::numeric, $4, $5 FROM p RETURNING id)
SELECT id::text AS id FROM p`,
          [shop, name, price, tracked, tracked ? 1000 : null],
        )
      ).id;
    }
  }, 180_000);

  beforeEach(() => {
    provider = fakeProvider();
    svc = createRefundService({ repo: createRefundRepository(pool, transact), gateway: provider.gw, namespace: () => "Test" });
  });

  afterAll(async () => {
    await pool?.end();
    await container?.stop();
  });

  it("an item refund is priced from the receipt, submitted under its stored key, and puts tracked stock back", async () => {
    const o = await paidOrder();
    const before = await stockOf("Tracked");
    const r = await svc.issue(items(o.orderId, [{ orderItemId: o.item.Tracked!, quantity: 1 }]));

    expect(r).toMatchObject({ amount: "5.00", status: "submitted", remainingAmount: "21.00" });
    expect(r).not.toHaveProperty("stalled");
    const [row] = await refunds(o.orderId);
    expect(row).toMatchObject({ kind: "item", amount: "5.00", status: "submitted", actor_kind: "back_office", actor_sub: "staff-1" });
    expect(row!.provider_refund_id).toMatch(/^re_/);
    expect(provider.calls[0]).toMatchObject({ paymentIntentId: o.intent, amountCents: 500, reason: "requested_by_customer", metadata: { effy_refund_id: r.refundId } });
    expect(await stockOf("Tracked")).toBe(before + 1);
    expect(await count(`SELECT 1 FROM public.stock_movement WHERE order_id = $1 AND reason = 'refund'`, [o.orderId])).toBe(1);
  });

  it("stock is not returned once the goods have left the warehouse, nor when a warehouse declines to restock", async () => {
    const o = await paidOrder();
    const before = await stockOf("Tracked");
    await svc.issue(items(o.orderId, [{ orderItemId: o.item.Tracked!, quantity: 1 }], { actorKind: "shop", actorSub: "mgr-1", skipStockReturn: true }));
    expect(await stockOf("Tracked")).toBe(before);

    await setPortions(o.orderId, "with_driver", shopA);
    await svc.issue(items(o.orderId, [{ orderItemId: o.item.Tracked!, quantity: 1 }], { reason: "item_unusable" }));
    expect(await stockOf("Tracked")).toBe(before);
    expect((await refunds(o.orderId)).map((r) => r.actor_kind)).toEqual(["shop", "back_office"]);
  });

  it("the same unit cannot be refunded twice, and the same action twice is one refund", async () => {
    const o = await paidOrder();
    const once = goodwill(o.orderId, "3.00");
    const a = await svc.issue(once);
    const b = await svc.issue(once);
    expect(b.refundId).toBe(a.refundId);
    expect(b).toMatchObject({ status: "submitted", amount: "3.00" });
    expect(await refunds(o.orderId)).toHaveLength(1);
    expect(provider.created()).toBe(1);

    await svc.issue(items(o.orderId, [{ orderItemId: o.item.Plain!, quantity: 1 }]));
    // Whatever the reason given the second time, the unit is already refunded.
    await expect(svc.issue(items(o.orderId, [{ orderItemId: o.item.Plain!, quantity: 1 }]))).rejects.toBeInstanceOf(LineOverRefundedError);
    await expect(svc.issue(items(o.orderId, [{ orderItemId: o.item.Plain!, quantity: 1 }], { reason: "item_unusable" }))).rejects.toBeInstanceOf(LineOverRefundedError);
    expect(await refunds(o.orderId)).toHaveLength(2);
  });

  it("a refund larger than what remains is refused, saying what remains", async () => {
    const o = await paidOrder();
    await svc.issue(goodwill(o.orderId, "20.00"));
    const err = await svc.issue(goodwill(o.orderId, "6.01", { note: "second" })).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CeilingExceededError);
    expect((err as CeilingExceededError).remainingCents).toBe(600);
    expect(await refunds(o.orderId)).toHaveLength(1);
  });

  it("⚠ two staff refunding at the same instant cannot together exceed what was paid", async () => {
    const o = await paidOrder();
    // Released just before the lock, so they genuinely contend.
    let waiting = 0;
    let release!: () => void;
    const gate = new Promise<void>((res) => { release = res; });
    const racing = createRefundService({
      repo: createRefundRepository(pool, transact, async () => { if (++waiting === 2) release(); await gate; }),
      gateway: provider.gw, namespace: () => "Test",
    });

    const results = await Promise.allSettled([
      racing.issue(goodwill(o.orderId, "20.00", { note: "first", actorSub: "staff-1" })),
      racing.issue(goodwill(o.orderId, "15.00", { note: "second", actorSub: "staff-2" })),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const refused = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(refused.reason).toBeInstanceOf(CeilingExceededError);

    const total = (await refunds(o.orderId)).reduce((sum, r) => sum + Number(r.amount), 0);
    expect(total).toBeLessThanOrEqual(26);
    expect(provider.created()).toBe(1);
  });

  it("⚠ a refund still on its way to the provider already holds the ceiling - the window the old backend left open", async () => {
    const o = await paidOrder();
    // The first refund is committed and its provider call held open.
    let letProviderAnswer!: () => void;
    const held = new Promise<void>((res) => { letProviderAnswer = res; });
    const slow = { ...provider.gw, createRefund: async (input: CreateRefundInput) => { await held; return provider.gw.createRefund(input); } } as PaymentGateway;
    const first = createRefundService({ repo: createRefundRepository(pool, transact), gateway: slow, namespace: () => "Test" })
      .issue(goodwill(o.orderId, "20.00", { note: "first" }));
    // Wait until its row exists.
    for (let i = 0; i < 100 && (await refunds(o.orderId)).length === 0; i++) await new Promise((r) => setTimeout(r, 10));
    expect(await refunds(o.orderId)).toMatchObject([{ status: "submitting" }]);

    // A second refund in that window is judged against 26 − 20.
    const second = await svc.issue(goodwill(o.orderId, "15.00", { note: "second" })).catch((e: unknown) => e);
    expect(second).toBeInstanceOf(CeilingExceededError);
    expect((second as CeilingExceededError).remainingCents).toBe(600);

    letProviderAnswer();
    expect(await first).toMatchObject({ status: "submitted", remainingAmount: "6.00" });
    expect(await refunds(o.orderId)).toHaveLength(1);
  });

  it("cancelling while a refund is still on its way returns only what that refund leaves", async () => {
    const o = await paidOrder();
    let letProviderAnswer!: () => void;
    const held = new Promise<void>((res) => { letProviderAnswer = res; });
    const slow = { ...provider.gw, createRefund: async (input: CreateRefundInput) => { await held; return provider.gw.createRefund(input); } } as PaymentGateway;
    const first = createRefundService({ repo: createRefundRepository(pool, transact), gateway: slow, namespace: () => "Test" })
      .issue(goodwill(o.orderId, "6.00"));
    for (let i = 0; i < 100 && (await refunds(o.orderId)).length === 0; i++) await new Promise((r) => setTimeout(r, 10));

    expect(await svc.cancel({ orderId: o.orderId, customerId: null, actorKind: "back_office", actorSub: "staff-1" })).toMatchObject({ amount: "20.00" });
    letProviderAnswer();
    await first;
    expect((await refunds(o.orderId)).reduce((sum, r) => sum + Number(r.amount), 0)).toBe(26);
  });

  it("a provider refusal is terminal and is reported as one", async () => {
    const o = await paidOrder();
    provider.set("refuse");
    await expect(svc.issue(goodwill(o.orderId, "5.00"))).rejects.toBeInstanceOf(ProviderRefusedError);
    expect((await refunds(o.orderId))[0]).toMatchObject({ status: "refused" });
    expect(provider.calls).toHaveLength(1); // a decision is never retried
  });

  it("a refund for an order that does not exist, or was never paid, is not found", async () => {
    await expect(svc.issue(goodwill("00000000-0000-4000-8000-000000000000", "1.00"))).rejects.toBeInstanceOf(RefundOrderNotFoundError);
    await expect(svc.issue(goodwill("nope", "1.00"))).rejects.toBeInstanceOf(RefundOrderNotFoundError);
  });

  it("a shop may name only its own lines, and one foreign line refuses the whole request", async () => {
    const o = await paidOrder();
    const repo = createRefundRepository(pool, transact);
    await repo.assertLinesBelongToShop(o.orderId, shopA, [{ orderItemId: o.item.Tracked!, quantity: 1 }]);
    await expect(
      repo.assertLinesBelongToShop(o.orderId, shopA, [{ orderItemId: o.item.Tracked!, quantity: 1 }, { orderItemId: o.item.Plain!, quantity: 1 }]),
    ).rejects.toBeInstanceOf(LinesNotYoursError);
  });

  it("a submission that gets no answer is left `submitting`, said to be stalled - counted while in flight, and not once it has stalled", async () => {
    const o = await paidOrder();
    provider.set("timeout");
    const r = await svc.issue(goodwill(o.orderId, "20.00"));
    expect(r).toMatchObject({ status: "submitting", stalled: true });
    expect(provider.calls).toHaveLength(2); // retried once, under the same key
    expect(provider.calls[0]!.idempotencyKey).toBe(provider.calls[1]!.idempotencyKey);

    provider.set("ok");
    // Seconds old, it may still be on its way: it holds the ceiling.
    const tooSoon = await svc.issue(goodwill(o.orderId, "26.00", { note: "the whole thing" })).catch((e: unknown) => e);
    expect(tooSoon).toBeInstanceOf(CeilingExceededError);
    expect((tooSoon as CeilingExceededError).remainingCents).toBe(600);

    // Past the in-flight window it went nowhere, and must not block returning money still held.
    await pool.query(`UPDATE public.refund SET created_at = now() - interval '2 minutes' WHERE order_id = $1`, [o.orderId]);
    await svc.issue(goodwill(o.orderId, "26.00", { note: "the whole thing" }));
    expect((await refunds(o.orderId)).map((x) => x.status).sort()).toEqual(["submitted", "submitting"]);

    // Not sent now: the order has nothing left. The reconciler closes it.
    const sent = provider.calls.length;
    expect(await svc.reconcile({ olderThanSeconds: 0, stuckAfterSeconds: 0 })).toMatchObject({ refused: 1, resubmitted: 0, stuck: 0 });
    expect(provider.calls.length).toBe(sent);
    expect((await refunds(o.orderId)).map((x) => x.status).sort()).toEqual(["refused", "submitted"]);
  });

  it("⚠ the reconciler resolves it: recorded when the provider has it, submitted under the stored key when it does not - never twice", async () => {
    // (a) the provider accepted it and the answer was lost.
    const a = await paidOrder();
    provider.set("timeout-after-accepting");
    const first = await svc.issue(goodwill(a.orderId, "5.00"));
    expect(first.status).toBe("submitting");
    // (b) the request never arrived at all.
    const b = await paidOrder();
    provider.set("timeout");
    await svc.issue(goodwill(b.orderId, "7.00"));

    provider.set("ok");
    const callsBefore = provider.calls.length;
    expect(await svc.reconcile({ olderThanSeconds: 0, stuckAfterSeconds: 0 })).toMatchObject({ found: 1, resubmitted: 1, unresolved: 0, stuck: 0 });

    expect((await refunds(a.orderId))[0]).toMatchObject({ status: "submitted" });
    expect((await refunds(b.orderId))[0]).toMatchObject({ status: "submitted" });
    // (a) asked and told; only (b) sent again, with its stored key.
    expect(provider.calls.length - callsBefore).toBe(1);
    const stored = (await one<{ k: string }>(`SELECT idempotency_key AS k FROM public.refund WHERE order_id = $1`, [b.orderId])).k;
    expect(provider.calls.at(-1)!.idempotencyKey).toBe(stored);
    expect(provider.created()).toBe(2); // one refund each at the provider

    // A second run finds nothing to do.
    expect(await svc.reconcile({ olderThanSeconds: 0, stuckAfterSeconds: 0 })).toMatchObject({ found: 0, resubmitted: 0, stuck: 0 });
    expect(provider.created()).toBe(2);
  });

  it("the reconciler leaves a refund it still cannot resolve, and counts it as stuck", async () => {
    const o = await paidOrder();
    provider.set("timeout");
    await svc.issue(goodwill(o.orderId, "5.00"));
    const out = await svc.reconcile({ olderThanSeconds: 0, stuckAfterSeconds: 0 });
    expect(out.unresolved).toBeGreaterThanOrEqual(1);
    expect(out.stuck).toBeGreaterThanOrEqual(1);
    expect((await refunds(o.orderId))[0]).toMatchObject({ status: "submitting" });
    provider.set("ok");
    await svc.reconcile({ olderThanSeconds: 0 }); // leave nothing behind for the other tests
  });

  const refundEvent = (refundId: string, status: WebhookEvent["refundStatus"], over: Partial<WebhookEvent> = {}): WebhookEvent => ({
    id: `evt_${refundId}_${status}`, type: `refund.${status === "failed" ? "failed" : "updated"}`, paymentIntentId: "", refundId, refundStatus: status, ...over,
  });

  it("a refund the bank later rejects becomes `failed`, and nothing reopens a settled refund", async () => {
    const o = await paidOrder();
    await svc.issue(goodwill(o.orderId, "5.00"));
    const providerId = (await refunds(o.orderId))[0]!.provider_refund_id!;

    expect(await svc.handleRefundEvent(pool, refundEvent(providerId, "pending"))).toEqual({ recognised: true, changed: false });
    expect(await svc.handleRefundEvent(pool, refundEvent(providerId, "failed", { failureReason: "insufficient_funds" }))).toEqual({ recognised: true, changed: true });
    // A late `succeeded` for the same refund must not turn a failure into a success.
    expect(await svc.handleRefundEvent(pool, refundEvent(providerId, "succeeded"))).toEqual({ recognised: true, changed: false });
    expect(await one(`SELECT status, failure_reason FROM public.refund WHERE provider_refund_id = $1`, [providerId]))
      .toEqual({ status: "failed", failure_reason: "insufficient_funds" });
    // It still counts against the ceiling: staff resolve it.
    await expect(svc.issue(goodwill(o.orderId, "22.00", { note: "again" }))).rejects.toBeInstanceOf(CeilingExceededError);
  });

  it("a refund made by hand at the provider is recorded as external and unattributed - once - and one on someone else's payment is not", async () => {
    const o = await paidOrder();
    const evt = refundEvent("re_by_hand", "succeeded", { refundAmountCents: 400, refundPaymentIntentId: o.intent });
    expect(await svc.handleRefundEvent(pool, evt)).toEqual({ recognised: false, changed: true });
    await svc.handleRefundEvent(pool, { ...evt, id: "evt_other_id" });
    expect(await refunds(o.orderId)).toEqual([
      { kind: "external", amount: "4.00", status: "succeeded", actor_kind: "system", actor_sub: null, provider_refund_id: "re_by_hand" },
    ]);

    await svc.handleRefundEvent(pool, refundEvent("re_not_ours", "succeeded", { refundAmountCents: 400, refundPaymentIntentId: "pi_somebody_else" }));
    expect(await count(`SELECT 1 FROM public.refund WHERE provider_refund_id = 're_not_ours'`)).toBe(0);
  });

  const asCustomer = (o: { orderId: string; customerId: string }) => ({ orderId: o.orderId, customerId: o.customerId, actorKind: "customer", actorSub: o.customerId });
  const asStaff = (orderId: string) => ({ orderId, customerId: null, actorKind: "back_office", actorSub: "staff-1" });

  it("a customer cancelling before anyone starts gets everything back, including delivery, and the shops are stood down", async () => {
    const o = await paidOrder();
    const r = await svc.cancel(asCustomer(o));
    expect(r).toMatchObject({ amount: "26.00", status: "submitted" });

    expect((await one<{ status: string }>(`SELECT status FROM public."order" WHERE id = $1`, [o.orderId])).status).toBe("canceled");
    expect((await pool.query(`SELECT DISTINCT status FROM public.shop_fulfillment WHERE order_id = $1`, [o.orderId])).rows).toEqual([{ status: "withdrawn" }]);
    expect(
      (await pool.query(
        `SELECT fe.from_status, fe.to_status FROM public.fulfillment_event fe JOIN public.shop_fulfillment sf ON sf.id = fe.shop_fulfillment_id
          WHERE sf.order_id = $1 AND fe.to_status = 'withdrawn'`, [o.orderId],
      )).rows,
    ).toEqual([{ from_status: "pending", to_status: "withdrawn" }, { from_status: "pending", to_status: "withdrawn" }]);
    expect(await refunds(o.orderId)).toMatchObject([{ kind: "cancellation", amount: "26.00", status: "submitted", actor_kind: "customer", actor_sub: o.customerId }]);
  });

  it("cancelling twice - or by a customer and staff at the same moment - refunds once", async () => {
    const o = await paidOrder();
    const [a, b] = await Promise.all([svc.cancel(asCustomer(o)), svc.cancel(asStaff(o.orderId))]);
    expect([a.status, b.status].sort()).toEqual(["submitted", "succeeded"]); // one did it; the other found it done
    expect(await svc.cancel(asCustomer(o))).toEqual({ status: "succeeded" });
    expect(await refunds(o.orderId)).toHaveLength(1);
    expect(provider.created()).toBe(1);
  });

  it("a customer's window closes when any shop starts; staff may still cancel; nobody may once it has left", async () => {
    const o = await paidOrder();
    await setPortions(o.orderId, "picking", shopA);
    await expect(svc.cancel(asCustomer(o))).rejects.toBeInstanceOf(NotCancellableError);
    expect((await one<{ status: string }>(`SELECT status FROM public."order" WHERE id = $1`, [o.orderId])).status).toBe("paid");

    const p = await paidOrder();
    await setPortions(p.orderId, "with_driver", shopB);
    await expect(svc.cancel(asStaff(p.orderId))).rejects.toBeInstanceOf(NotCancellableError);

    expect(await svc.cancel(asStaff(o.orderId))).toMatchObject({ status: "submitted", amount: "26.00" });
  });

  it("another shopper's order is not found - the same answer as one that does not exist", async () => {
    const o = await paidOrder();
    const stranger = await paidOrder();
    await expect(svc.cancel({ ...asCustomer(o), customerId: stranger.customerId })).rejects.toBeInstanceOf(RefundOrderNotFoundError);
    await expect(svc.cancel(asStaff("00000000-0000-4000-8000-000000000000"))).rejects.toBeInstanceOf(RefundOrderNotFoundError);
    expect(await refunds(o.orderId)).toHaveLength(0);
  });

  it("cancelling a partly refunded order returns only what remains", async () => {
    const o = await paidOrder();
    await svc.issue(goodwill(o.orderId, "6.00"));
    expect(await svc.cancel(asStaff(o.orderId))).toMatchObject({ amount: "20.00", status: "submitted" });
    expect((await refunds(o.orderId)).reduce((s, r) => s + Number(r.amount), 0)).toBe(26);
  });

  it("133: a cancelled order no longer counts toward its delivery day", async () => {
    const o = await paidOrder();
    const day = (await one<{ d: string }>(`SELECT delivery_date::text AS d FROM public."order" WHERE id = $1`, [o.orderId])).d;
    const load = async () => Number((await one<{ n: string }>(
      `SELECT count(*) AS n FROM public."order" o WHERE o.id = $1 AND o.delivery_date = $2::date AND ${dayLoadSql("o")}`, [o.orderId, day])).n);
    expect(await load()).toBe(1);
    await svc.cancel(asCustomer(o));
    expect(await load()).toBe(0);
  });

  it("a shopper can ask once per order; it moves no money; a refund answers it", async () => {
    const o = await paidOrder();
    const stranger = await paidOrder();
    const ask = { orderId: o.orderId, customerId: o.customerId, message: "  Two cartons were missing  ", items: [{ orderItemId: o.item.Tracked!, quantity: 1 }, { orderItemId: stranger.item.Plain!, quantity: 1 }] };

    const id = await svc.raiseRequest(ask);
    expect(await one(`SELECT message, status FROM public.refund_request WHERE id = $1`, [id])).toEqual({ message: "Two cartons were missing", status: "open" });
    // The line from someone else's order was not recorded against this request.
    expect(await count(`SELECT 1 FROM public.refund_request_item WHERE request_id = $1`, [id])).toBe(1);
    expect(await refunds(o.orderId)).toHaveLength(0);

    await expect(svc.raiseRequest(ask)).rejects.toBeInstanceOf(RequestAlreadyOpenError);
    await expect(svc.raiseRequest({ ...ask, customerId: stranger.customerId })).rejects.toBeInstanceOf(RefundOrderNotFoundError);

    await svc.issue(items(o.orderId, [{ orderItemId: o.item.Tracked!, quantity: 1 }]));
    expect(await one(`SELECT status, decided_by FROM public.refund_request WHERE id = $1`, [id])).toEqual({ status: "refunded", decided_by: "staff-1" });
  });

  it("a decline closes the request, and a second decision cannot overwrite the first", async () => {
    const o = await paidOrder();
    const id = await svc.raiseRequest({ orderId: o.orderId, customerId: o.customerId, message: "Arrived warm", items: [] });
    await svc.declineRequest(id, "Delivered within the window", "staff-2");
    expect(await one(`SELECT status, outcome_note, decided_by FROM public.refund_request WHERE id = $1`, [id]))
      .toEqual({ status: "declined", outcome_note: "Delivered within the window", decided_by: "staff-2" });
    await expect(svc.declineRequest(id, "changed my mind", "staff-3")).rejects.toBeInstanceOf(RequestNotFoundError);
    await expect(svc.declineRequest("not-a-uuid", "", "staff-3")).rejects.toBeInstanceOf(RequestNotFoundError);
  });

  // Orders paid with points.

  it("a refund recorded in a transaction that rolls back leaves nothing", async () => {
    const o = await paidOrder();
    await expect(transact(async (tx) => {
      await recordRefundIn(tx, {
        orderId: o.orderId, kind: "goodwill", amountCents: 600, currency: "AUD", reason: "goodwill", note: "Sorry for the wait",
        idempotencyKey: `recorded:rolled-back-${o.orderId}`, actorKind: "back_office", actorSub: "staff-1", lines: [],
      });
      throw new Error("the move failed after the refund was recorded");
    })).rejects.toThrow("the move failed");
    expect(await refunds(o.orderId)).toEqual([]);
  });

  it("a recorded refund is submitted after commit, once however often it is asked", async () => {
    const o = await paidOrder();
    const rec = await transact((tx) => recordRefundIn(tx, {
      orderId: o.orderId, kind: "goodwill", amountCents: 600, currency: "AUD", reason: "goodwill", note: "Sorry for the wait",
      idempotencyKey: `recorded:${o.orderId}`, actorKind: "back_office", actorSub: "staff-1", lines: [],
    }));
    expect(rec.issued).toBe(true);
    expect((await refunds(o.orderId))[0]).toMatchObject({ kind: "goodwill", status: "submitting" });

    expect(await svc.submitRecorded(rec.refundId)).toEqual({ status: "submitted" });
    expect(await svc.submitRecorded(rec.refundId)).toEqual({ status: "submitted" });
    expect(provider.calls).toHaveLength(1);
    expect(provider.calls[0]).toMatchObject({ amountCents: 600, idempotencyKey: `recorded:${o.orderId}` });
  });

  it("a refused recorded refund is reported, not thrown", async () => {
    const o = await paidOrder();
    const rec = await transact((tx) => recordRefundIn(tx, {
      orderId: o.orderId, kind: "goodwill", amountCents: 250, currency: "AUD", reason: "goodwill", note: "Sorry for the wait",
      idempotencyKey: `recorded:refused-${o.orderId}`, actorKind: "back_office", actorSub: "staff-1", lines: [],
    }));
    provider.set("refuse");
    expect(await svc.submitRecorded(rec.refundId)).toEqual({ status: "refused" });
    expect((await refunds(o.orderId))[0]).toMatchObject({ status: "refused" });
  });

  it("074 - a mixed order's refund is split in proportion; only the card part reaches the provider; points come back on submission (P10)", async () => {
    const o = await pointsPaidOrder(1600); // 16.00 card + 1,000 points
    const r = await svc.issue(goodwill(o.orderId, "13.00"));
    expect(r).toMatchObject({ status: "submitted", amount: "13.00", cardAmount: "8.00", pointsReturned: 500 });
    expect(provider.calls[0]).toMatchObject({ amountCents: 800 });
    expect(await splitRows(o.orderId)).toEqual([{ amount: "13.00", card_amount: "8.00", points_returned: 500, status: "submitted" }]);
    expect(await pointsBack(o.orderId)).toBe(500);
  });

  it("074 - a refund the provider refuses returns no points", async () => {
    const o = await pointsPaidOrder(1600);
    provider.set("refuse");
    await expect(svc.issue(goodwill(o.orderId, "13.00"))).rejects.toBeInstanceOf(ProviderRefusedError);
    expect(await pointsBack(o.orderId)).toBe(0);
  });

  it("074 - a points-only order's refund never reaches the provider: recorded succeeded, points back at once (P10)", async () => {
    const o = await pointsPaidOrder(0);
    const r = await svc.issue(goodwill(o.orderId, "5.00"));
    expect(r).toMatchObject({ status: "succeeded", cardAmount: "0.00", pointsReturned: 500 });
    expect(provider.calls).toHaveLength(0);
    expect(await pointsBack(o.orderId)).toBe(500);
  });

  it("074 - partial refunds that add up to the order end at exactly the points spent and the card paid", async () => {
    const o = await pointsPaidOrder(1599); // 15.99 card + 1,001 points
    for (const [amount, note] of [["3.33", "a"], ["10.01", "b"], ["12.66", "c"]] as const) {
      await svc.issue(goodwill(o.orderId, amount, { note }));
    }
    const rows = await splitRows(o.orderId);
    expect(rows.reduce((s, r) => s + Math.round(Number(r.card_amount) * 100), 0)).toBe(1599);
    expect(rows.reduce((s, r) => s + r.points_returned, 0)).toBe(1001);
    expect(await pointsBack(o.orderId)).toBe(1001);
    await expect(svc.issue(goodwill(o.orderId, "0.01", { note: "d" }))).rejects.toBeInstanceOf(CeilingExceededError);
  });

  it("074 - cancelling a mixed order splits what remains; cancelling a points-only order returns only points (P11)", async () => {
    const mixed = await pointsPaidOrder(1600);
    const a = await svc.cancel({ orderId: mixed.orderId, customerId: null, actorKind: "back_office", actorSub: "staff-1" });
    expect(a).toMatchObject({ status: "submitted", amount: "26.00", cardAmount: "16.00", pointsReturned: 1000 });
    expect(provider.calls.at(-1)).toMatchObject({ amountCents: 1600 });
    expect(await pointsBack(mixed.orderId)).toBe(1000);

    const callsBefore = provider.calls.length;
    const only = await pointsPaidOrder(0);
    const b = await svc.cancel({ orderId: only.orderId, customerId: null, actorKind: "back_office", actorSub: "staff-1" });
    expect(b).toMatchObject({ status: "succeeded", amount: "26.00", pointsReturned: 2600 });
    expect(provider.calls.length).toBe(callsBefore);
    expect(await pointsBack(only.orderId)).toBe(2600);
  });

  it("074 - a stalled refund the reconciler later finds returns its points exactly once (P10)", async () => {
    const o = await pointsPaidOrder(1600);
    provider.set("timeout-after-accepting");
    const r = await svc.issue(goodwill(o.orderId, "13.00"));
    expect(r).toMatchObject({ status: "submitting", stalled: true });
    expect(await pointsBack(o.orderId)).toBe(0);
    provider.set("ok");
    await pool.query(`UPDATE public.refund SET created_at = now() - interval '10 minutes' WHERE order_id = $1`, [o.orderId]);
    await svc.reconcile({ olderThanSeconds: 60 });
    await svc.reconcile({ olderThanSeconds: 60 });
    expect(await pointsBack(o.orderId)).toBe(500);
  });

  // ── 130: card disputes ──────────────────────────────────────────────────────────────────────────────────────────
  let dispSeq = 0;
  const dispute = (intent: string, over: Partial<DisputeEventData> = {}): DisputeEventData => ({
    id: `dp_${intent}`, paymentIntentId: intent, amountCents: 2600, currency: "AUD", reason: "fraudulent", status: "needs_response",
    dueBy: new Date(Date.now() + 7 * 86_400_000).toISOString(), evidenceSubmitted: false, livemode: false,
    createdAt: new Date(Date.now() - 60_000).toISOString(), eventCreatedAt: new Date(Date.now() - 50_000 + ++dispSeq).toISOString(),
    movements: [], ...over,
  });
  const recordD = (eventId: string, d: DisputeEventData) => transact((tx) => recordDisputeEvent(tx, eventId, d));
  const disputeRow = (pdi: string) =>
    one<{ status: string; order_id: string | null; ended: boolean; opened_emailed: boolean }>(
      `SELECT status, order_id::text, ended_at IS NOT NULL AS ended, opened_emailed_at IS NOT NULL AS opened_emailed
         FROM public.payment_dispute WHERE provider_dispute_id = $1`,
      [pdi],
    );

  it("130: a dispute is recorded once against its order, with its history, its money and one opening email", async () => {
    const o = await paidOrder();
    const d1 = dispute(o.intent, { movements: [{ id: `txn_${o.intent}`, amountCents: -2600, feeCents: 2500, currency: "AUD", createdAt: new Date().toISOString() }] });
    const first = await recordD(`evt_${o.intent}_1`, d1);
    expect(first).toMatchObject({ orderId: o.orderId, firstSight: true, status: "needs_response", released: [] });
    // The same event again (a redelivery that slipped past stripe_event) changes nothing.
    const again = await recordD(`evt_${o.intent}_1`, d1);
    expect(again).toMatchObject({ firstSight: false });
    // One opening email, claimed once however often the sender runs.
    const mine = (xs: { disputeId: string; kind: string }[]) => xs.filter((x) => x.disputeId === first.disputeId).map((x) => x.kind);
    expect(mine(await transact((tx) => claimDueEmails(tx)))).toEqual(["opened"]);
    expect(mine(await transact((tx) => claimDueEmails(tx)))).toEqual([]);
    expect(await count(`SELECT 1 FROM public.payment_dispute WHERE order_id = $1`, [o.orderId])).toBe(1);
    expect(await count(`SELECT 1 FROM public.payment_dispute_event e JOIN public.payment_dispute d ON d.id = e.dispute_id WHERE d.order_id = $1`, [o.orderId])).toBe(1);
    expect(await one<{ direction: string; amount: string; fee: string }>(
      `SELECT m.direction, m.amount::text AS amount, m.fee::text AS fee FROM public.payment_dispute_movement m JOIN public.payment_dispute d ON d.id = m.dispute_id WHERE d.order_id = $1`, [o.orderId],
    )).toEqual({ direction: "taken", amount: "26.00", fee: "25.00" });
  });

  it("130: an older event never moves a dispute back, and an unknown payment is recorded with no order", async () => {
    const o = await paidOrder();
    const newer = dispute(o.intent, { status: "under_review", evidenceSubmitted: true });
    const older = { ...dispute(o.intent), eventCreatedAt: new Date(Date.parse(newer.eventCreatedAt) - 10_000).toISOString() };
    await recordD(`evt_${o.intent}_n`, newer);
    await recordD(`evt_${o.intent}_o`, older);
    expect((await disputeRow(`dp_${o.intent}`)).status).toBe("under_review");

    const ghost = await recordD("evt_ghost", dispute("pi_nobody"));
    expect(ghost.orderId).toBeNull();
    expect((await disputeRow("dp_pi_nobody")).order_id).toBeNull();
  });

  it("130: while a dispute is open staff refunds and cancellations are refused, a customer is told only 'can't cancel'", async () => {
    const o = await paidOrder();
    await recordD(`evt_${o.intent}`, dispute(o.intent));
    await expect(svc.issue(goodwill(o.orderId, "3.00"))).rejects.toBeInstanceOf(PaymentDisputedError);
    await expect(svc.cancel({ orderId: o.orderId, customerId: null, actorKind: "back_office", actorSub: "staff-1" })).rejects.toBeInstanceOf(PaymentDisputedError);
    await expect(svc.cancel({ orderId: o.orderId, customerId: o.customerId, actorKind: "customer", actorSub: "cust" })).rejects.toBeInstanceOf(NotCancellableError);
    expect(await refunds(o.orderId)).toEqual([]);
    expect(provider.calls).toHaveLength(0);
  });

  it("130: an early warning does not block refunds", async () => {
    const o = await paidOrder();
    await recordD(`evt_${o.intent}`, dispute(o.intent, { status: "warning_needs_response" }));
    await expect(svc.issue(goodwill(o.orderId, "3.00"))).resolves.toMatchObject({ status: "submitted" });
  });

  it("130: a shop's refund is held, unsent and counted; a won dispute releases it to be sent", async () => {
    const o = await paidOrder();
    await recordD(`evt_${o.intent}_a`, dispute(o.intent));
    const held = await svc.issue(items(o.orderId, [{ orderItemId: o.item.Tracked!, quantity: 1 }], { actorKind: "shop", actorSub: "mgr-1", onDispute: "hold" }));
    expect(held).toMatchObject({ status: "held", amount: "5.00" });
    expect(provider.calls).toHaveLength(0);
    // Held money counts: the same unit can't be refunded again.
    await expect(svc.issue(items(o.orderId, [{ orderItemId: o.item.Tracked!, quantity: 2 }], { actorKind: "shop", actorSub: "mgr-1", onDispute: "hold" })))
      .rejects.toBeInstanceOf(LineOverRefundedError);

    const won = await recordD(`evt_${o.intent}_b`, dispute(o.intent, { status: "won" }));
    expect((await transact((tx) => claimDueEmails(tx))).filter((x) => x.disputeId === won.disputeId).map((x) => x.kind)).toContain("outcome");
    expect(won.released).toEqual([held.refundId]);
    expect(await svc.submitRecorded(held.refundId, { tell: true })).toMatchObject({ status: "submitted" });
    expect(provider.calls).toHaveLength(1);
  });

  it("130: after a loss, held refunds wait for staff, and no refund returns what the bank took back", async () => {
    const o = await paidOrder();
    await recordD(`evt_${o.intent}_a`, dispute(o.intent, { amountCents: 2000 }));
    const held = await svc.issue(goodwill(o.orderId, "1.00", { actorKind: "shop", actorSub: "mgr-1", onDispute: "hold" }));
    const lost = await recordD(`evt_${o.intent}_b`, dispute(o.intent, { amountCents: 2000, status: "lost" }));
    expect(lost.released).toEqual([]);
    expect((await disputeRow(`dp_${o.intent}`)).ended).toBe(true);

    // 26.00 paid, 20.00 taken back by the bank, 1.00 held: 5.00 is all that can still be refunded.
    await expect(svc.issue(goodwill(o.orderId, "5.01"))).rejects.toBeInstanceOf(CeilingExceededError);
    expect(await cancelHeldRefund(pool, held.refundId)).toBe(true);
    expect(await releaseHeldRefund(pool, held.refundId)).toBe(false);
    expect((await refunds(o.orderId)).map((r) => r.status)).toEqual(["refused"]);
  });

  it("130: reminders - three days and one day before, once each, never once evidence is sent or it has ended", async () => {
    const day = 86_400_000;
    const opened = new Date(Date.now() - 3 * day).toISOString();
    const make = async (due: number, over: Partial<DisputeEventData> = {}) => {
      const o = await paidOrder();
      return (await recordD(`evt_${o.intent}_r`, dispute(o.intent, { dueBy: new Date(Date.now() + due).toISOString(), createdAt: opened, ...over }))).disputeId;
    };
    const threeDays = await make(2.5 * day);
    const oneDay = await make(0.5 * day);
    const answered = await make(0.5 * day, { evidenceSubmitted: true, status: "under_review" });
    const later = await make(6 * day);
    const fresh = await make(2.5 * day, { createdAt: new Date().toISOString() });

    const first = await transact((tx) => claimReminders(tx));
    expect(first).toEqual(expect.arrayContaining([threeDays, oneDay]));
    expect(first).not.toContain(answered);
    expect(first).not.toContain(later);
    // Opened today: its opening email already said when.
    expect(first).not.toContain(fresh);
    expect(await transact((tx) => claimReminders(tx))).toEqual([]);
  });

  // ---- 134: can't supply - the whole order cancelled and refunded in full, by the warehouse, through the one cancellation ----
  const partOf = async (orderId: string, shop: string) =>
    (await one<{ id: string }>(`SELECT id::text FROM public.shop_fulfillment WHERE order_id = $1 AND shop_id = $2`, [orderId, shop])).id;
  const cantSupply = async (orderId: string, shop: string, staffId: string | null = null) => ({
    orderId, customerId: null, actorKind: "shop", actorSub: "sub-staff",
    cantSupply: { fulfillmentId: await partOf(orderId, shop), shopId: shop, staffId, reason: "supplier_out" as const, note: null },
  });

  it("134: a warehouse that cannot supply cancels the whole order, refunds everything, marks its part and withdraws the rest", async () => {
    const o = await paidOrder();
    await setPortions(o.orderId, "picking", shopA);
    await pool.query(
      `INSERT INTO public.shop_staff (cognito_sub, shop_id, status) VALUES ('cs-a-${o.orderId}', $1, 'active'), ('cs-b-${o.orderId}', $2, 'active')`,
      [shopA, shopB],
    );
    const r = await svc.cancel(await cantSupply(o.orderId, shopA));
    expect(r).toMatchObject({ amount: "26.00", status: "submitted" });
    expect((await one<{ status: string }>(`SELECT status FROM public."order" WHERE id = $1`, [o.orderId])).status).toBe("canceled");
    const parts = (await pool.query<{ shop_id: string; status: string; cant_supply_reason: string | null }>(
      `SELECT shop_id::text, status, cant_supply_reason FROM public.shop_fulfillment WHERE order_id = $1`, [o.orderId])).rows;
    expect(parts.find((p) => p.shop_id === shopA)).toMatchObject({ status: "cant_supply", cant_supply_reason: "supplier_out" });
    expect(parts.find((p) => p.shop_id === shopB)).toMatchObject({ status: "withdrawn", cant_supply_reason: null });
    expect(await refunds(o.orderId)).toMatchObject([{ kind: "cancellation", amount: "26.00", actor_kind: "shop", actor_sub: "sub-staff" }]);
    expect(await count(`SELECT 1 FROM public.fulfillment_event fe JOIN public.shop_fulfillment sf ON sf.id = fe.shop_fulfillment_id
                         WHERE sf.order_id = $1 AND fe.event_type = 'cant_supply'`, [o.orderId])).toBe(1);
    // The customer is told in the warehouse's words; only the OTHER warehouse's staff are told to stop packing.
    expect(await count(`SELECT 1 FROM public.notification WHERE type = 'order_not_supplied' AND entity_id = $1`, [o.orderId])).toBe(1);
    expect(await count(`SELECT 1 FROM public.notification WHERE type = 'order_cancelled' AND entity_id = $1`, [o.orderId])).toBe(0);
    expect((await pool.query<{ recipient_sub: string }>(
      `SELECT n.recipient_sub FROM public.notification n JOIN public.shop_fulfillment sf ON sf.id::text = n.entity_id
        WHERE n.type = 'shop_order_cancelled' AND sf.order_id = $1`, [o.orderId])).rows.map((r) => r.recipient_sub)).toEqual([`cs-b-${o.orderId}`]);
  });

  it("134 (SC-003): twenty requests from both warehouses at once refund exactly once", async () => {
    const o = await paidOrder();
    const asks = await Promise.all(Array.from({ length: 20 }, (_, i) => cantSupply(o.orderId, i % 2 ? shopA : shopB)));
    const results = await Promise.allSettled(asks.map((a) => svc.cancel(a)));
    const done = results.filter((r) => r.status === "fulfilled");
    expect(done).toHaveLength(1);
    for (const r of results.filter((x) => x.status === "rejected")) {
      expect((r as PromiseRejectedResult).reason).toBeInstanceOf(AlreadyCancelledError);
    }
    expect(await refunds(o.orderId)).toHaveLength(1);
    expect(provider.created()).toBe(1);
  });

  it("134: once a part has left a warehouse, can't supply is refused and nothing changes", async () => {
    const o = await paidOrder();
    await pool.query(`UPDATE public.shop_fulfillment SET status = 'sent_by_courier', courier_sent_at = now() WHERE order_id = $1 AND shop_id = $2`, [o.orderId, shopB]);
    await expect(svc.cancel(await cantSupply(o.orderId, shopA))).rejects.toBeInstanceOf(NotCancellableError);
    expect((await one<{ status: string }>(`SELECT status FROM public."order" WHERE id = $1`, [o.orderId])).status).toBe("paid");
  });

  it("134: another warehouse's package is not found", async () => {
    const o = await paidOrder();
    const theirs = { ...(await cantSupply(o.orderId, shopA)) };
    theirs.cantSupply = { ...theirs.cantSupply, shopId: shopB };
    await expect(svc.cancel(theirs)).rejects.toBeInstanceOf(RefundOrderNotFoundError);
  });

  it("134: points come back in full with the card", async () => {
    const o = await pointsPaidOrder(1000);
    await svc.cancel(await cantSupply(o.orderId, shopA));
    expect(await pointsBack(o.orderId)).toBe(1600);
  });

  it("134: a disputed payment is still cancelled; its refund waits, held, for the bank", async () => {
    const o = await paidOrder();
    await recordD(`evt_${o.intent}_cs`, dispute(o.intent));
    const r = await svc.cancel(await cantSupply(o.orderId, shopA));
    expect(r.status).toBe("held");
    expect((await one<{ status: string }>(`SELECT status FROM public."order" WHERE id = $1`, [o.orderId])).status).toBe("canceled");
    expect((await refunds(o.orderId))[0]).toMatchObject({ status: "held" });
    expect(provider.created()).toBe(0);
  });

  // ── 135: could not deliver ─────────────────────────────────────────────────────────────────────────────────────
  it("135: an order at its attempts limit has its items refunded once by the system - the fee kept, no stock back (SC-008)", async () => {
    const o = await paidOrder();
    await pool.query(`UPDATE public."order" SET could_not_deliver_at = now() WHERE id = $1`, [o.orderId]);
    const before = await stockOf("Tracked");
    const passes = await Promise.all([svc.refundCouldNotDeliver(), svc.refundCouldNotDeliver(), svc.refundCouldNotDeliver()]);
    expect(passes.reduce((t, p) => t + p.failed, 0)).toBe(0);
    await svc.refundCouldNotDeliver();
    const rows = await refunds(o.orderId);
    expect(rows).toHaveLength(1);
    // 2 x 5.00 + 1 x 10.00: the items, not the 6.00 fee.
    expect(rows[0]).toMatchObject({ kind: "item", amount: "20.00", actor_kind: "system", actor_sub: null, status: "submitted" });
    expect(provider.calls.filter((c) => c.idempotencyKey === `cnd:${o.orderId}`)).toHaveLength(1);
    expect(await stockOf("Tracked")).toBe(before);
    expect(await one<{ reason: string }>(`SELECT reason FROM public.refund WHERE order_id = $1`, [o.orderId])).toEqual({ reason: "could_not_deliver" });
    expect(await count(`SELECT 1 FROM public.notification WHERE type = 'order_not_delivered'`)).toBeGreaterThanOrEqual(1);
    // Nothing more is owed.
    expect(await svc.couldNotDeliver(o.orderId)).toMatchObject({ status: "submitted" });
  });

  it("135: under an open dispute the could-not-deliver refund is held, unsent", async () => {
    const o = await paidOrder();
    await recordD(`evt_${o.intent}_cnd`, dispute(o.intent));
    await pool.query(`UPDATE public."order" SET could_not_deliver_at = now() WHERE id = $1`, [o.orderId]);
    expect(await svc.couldNotDeliver(o.orderId)).toMatchObject({ status: "held", amount: "20.00" });
    expect(provider.calls.filter((c) => c.idempotencyKey === `cnd:${o.orderId}`)).toHaveLength(0);
  });
});
