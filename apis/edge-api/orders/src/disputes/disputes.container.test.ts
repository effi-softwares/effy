import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { activityEntries, migrationSql } from "@effy/edge-shared/testing";
import { parseListQuery } from "@effy/edge-shared";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const holder = vi.hoisted(() => ({ pool: null as Pool | null }));

vi.mock("../../../shared/src/lib/db", async (orig) => ({
  ...(await orig<object>()),
  query: (text: string, params?: unknown[]) => holder.pool!.query(text, params as never[]),
  withTransaction: async (fn: (c: unknown) => unknown) => fn(holder.pool),
  pingDatabase: async () => undefined,
}));

import { orderActivitySource } from "../activity/order";
import { DISPUTE_LIST_SPEC } from "./list";
import { DisputeNotFoundError, disputesForOrder, getDispute, listDisputes } from "./service";

/** 130: back-office's dispute reads against the real schema. */
const RUN = process.env.CONTAINER_TESTS === "1";

const list = (raw: Record<string, string> = {}) => listDisputes(parseListQuery(raw, DISPUTE_LIST_SPEC));

describe.skipIf(!RUN)("130 - card disputes in back-office", () => {
  let container: StartedPostgreSqlContainer;
  let pool: Pool;
  let orderId: string;
  let openId: string;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:16-alpine").start();
    pool = new Pool({ connectionString: container.getConnectionUri() });
    holder.pool = pool;
    await pool.query(migrationSql());
    const c = (await pool.query<{ id: string }>(
      `INSERT INTO public.customer (cognito_sub, email, given_name, family_name) VALUES ('dc', 'dc@example.com', 'Priya', 'Shah') RETURNING id`,
    )).rows[0]!.id;
    orderId = (await pool.query<{ id: string }>(
      `INSERT INTO public."order" (customer_id, order_number, status, item_subtotal_amount, grand_total_amount, delivery_address, placed_at, delivery_type, delivery_date, delivery_choice)
       VALUES ($1, 'EFY-DSP1', 'paid', 30, 30, '{}'::jsonb, now(), 'effy', current_date + 1, 'next') RETURNING id`, [c],
    )).rows[0]!.id;
    const dispute = async (pdi: string, status: string, due: string | null, ended: boolean) => (await pool.query<{ id: string }>(
      `INSERT INTO public.payment_dispute (provider_dispute_id, payment_intent_id, order_id, amount, currency, reason, status,
                                           evidence_due_by, livemode, opened_at, last_event_at, ended_at)
       VALUES ($1, 'pi_d', $2, 30, 'AUD', 'product_not_received', $3, $4, false, now() - interval '2 days', now(), CASE WHEN $5 THEN now() END)
       RETURNING id`, [pdi, orderId, status, due, ended])).rows[0]!.id;
    openId = await dispute("dp_open", "needs_response", new Date(Date.now() + 3 * 86_400_000).toISOString(), false);
    await dispute("dp_soon", "under_review", new Date(Date.now() + 86_400_000).toISOString(), false);
    await dispute("dp_won", "won", null, true);
    await dispute("dp_ghost_like", "warning_needs_response", null, false);
    await pool.query(`UPDATE public.payment_dispute SET order_id = NULL WHERE provider_dispute_id = 'dp_ghost_like'`);
    await pool.query(
      `INSERT INTO public.payment_dispute_event (dispute_id, provider_event_id, occurred_at, from_status, to_status, evidence_submitted)
       VALUES ($1, 'evt_1', now() - interval '2 days', NULL, 'needs_response', false)`, [openId],
    );
  }, 180_000);

  afterAll(async () => {
    await pool?.end();
    await container?.stop();
  });

  it("lists the open ones by default, nearest deadline first and no deadline last", async () => {
    const page = await list();
    expect(page.items.map((d) => d.status)).toEqual(["under_review", "needs_response", "warning_needs_response"]);
    expect(page.items[1]).toMatchObject({ orderNumber: "EFY-DSP1", customerName: "Priya Shah", amount: "30.00", reason: "product_not_received" });
    expect(page.items[2]!.orderId).toBeNull();
  });

  it("filters by status and finds an order number", async () => {
    expect((await list({ status: "won" })).items.map((d) => d.status)).toEqual(["won"]);
    expect((await list({ status: "warnings" })).items).toHaveLength(1);
    expect((await list({ status: "all", q: "EFY-DSP1" })).items).toHaveLength(3);
    expect((await list({ status: "all", q: "priya" })).items).toHaveLength(3);
  });

  it("one dispute: its history, the provider's dashboard and the customer's record", async () => {
    const d = await getDispute(openId);
    expect(d.providerUrl).toBe("https://dashboard.stripe.com/test/disputes/dp_open");
    expect(d.history).toEqual([expect.objectContaining({ from: null, to: "needs_response", evidenceSubmitted: false })]);
    expect(d.customer).toEqual({ paidOrders: 1, disputes: 3 });
    expect(d.heldRefunds).toEqual([]);
    await expect(getDispute("not-an-id")).rejects.toBeInstanceOf(DisputeNotFoundError);
    await expect(getDispute("00000000-0000-4000-8000-000000000000")).rejects.toBeInstanceOf(DisputeNotFoundError);
  });

  it("the order page lists its disputes, and its activity log says what the bank did", async () => {
    expect((await disputesForOrder(orderId)).map((d) => d.status).sort()).toEqual(["needs_response", "under_review", "won"]);
    const entries = await activityEntries(pool, orderActivitySource(orderId));
    expect(entries.map((e) => e.title)).toContain("Card dispute opened - Needs an answer, $30.00");
  });
});
