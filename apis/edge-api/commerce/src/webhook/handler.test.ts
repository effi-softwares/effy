import { beforeEach, describe, expect, it, vi } from "vitest";

import type { DisputeRecorded, PaymentGateway, WebhookEvent } from "@effy/edge-shared/payments";

const recordDisputeEvent = vi.fn<(...a: unknown[]) => Promise<DisputeRecorded>>();
const announce = vi.fn(async () => undefined);
const emitMetric = vi.fn();

vi.mock("@effy/edge-shared/payments", async (orig) => ({
  ...(await orig<typeof import("@effy/edge-shared/payments")>()),
  recordDisputeEvent: (...a: unknown[]) => recordDisputeEvent(...a),
}));
vi.mock("@effy/edge-shared/live", async (orig) => ({
  ...(await orig<typeof import("@effy/edge-shared/live")>()),
  announce: (...a: unknown[]) => announce(...(a as [])),
}));
vi.mock("@effy/edge-shared", async (orig) => ({
  ...(await orig<typeof import("@effy/edge-shared")>()),
  emitMetric: (...a: unknown[]) => emitMetric(...a),
}));

const { createWebhookHandler } = await import("./handler");

const scope = { log: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } } as never;

/** A transaction whose `stripe_event` insert reports new (1) or seen (0). */
function transactor(firstTime: boolean) {
  const tx = { query: vi.fn(async (sql: string) => ({ rowCount: sql.includes("stripe_event") ? (firstTime ? 1 : 0) : 0, rows: [] })) };
  return { tx, transact: async <T>(fn: (t: never) => Promise<T>) => fn(tx as never) };
}

const disputeEvent = (livemode = false): WebhookEvent => ({
  id: "evt_d1", type: "charge.dispute.created", paymentIntentId: "",
  dispute: {
    id: "dp_1", paymentIntentId: "pi_1", amountCents: 8460, currency: "AUD", reason: "fraudulent", status: "needs_response",
    dueBy: "2027-01-03T12:59:00.000Z", evidenceSubmitted: false, livemode, createdAt: "2026-12-16T00:00:00.000Z",
    eventCreatedAt: "2026-12-16T00:00:01.000Z", movements: [],
  },
});

function handlerFor(evt: WebhookEvent, firstTime = true, extra: Record<string, unknown> = {}) {
  const gateway = { constructWebhookEvent: vi.fn(async () => evt) } as unknown as PaymentGateway;
  const { tx, transact } = transactor(firstTime);
  const submitReleasedRefund = vi.fn(async () => undefined);
  const handle = createWebhookHandler({
    gateway, refunds: vi.fn(), afterPaid: vi.fn(), transact: transact as never, submitReleasedRefund, livemode: false, ...extra,
  });
  return { handle, tx, submitReleasedRefund };
}

const recorded = (over: Partial<DisputeRecorded> = {}): DisputeRecorded => ({
  disputeId: "d-1", orderId: "o-1", status: "needs_response", firstSight: true, released: [], ...over,
});

describe("130: dispute events at the webhook", () => {
  beforeEach(() => {
    recordDisputeEvent.mockReset();
    announce.mockClear();
    emitMetric.mockClear();
  });

  it("records the dispute in the event's transaction, then meters (the alarm) and announces to back-office only", async () => {
    recordDisputeEvent.mockResolvedValue(recorded());
    const { handle, tx } = handlerFor(disputeEvent());

    expect(await handle(scope, "{}", "sig")).toBe("handled");
    expect(recordDisputeEvent).toHaveBeenCalledWith(tx, "evt_d1", disputeEvent().dispute);
    expect(emitMetric).toHaveBeenCalledWith(expect.any(String), "DisputesOpened");
    expect(announce).toHaveBeenCalledExactlyOnceWith([{ scope: "ops", kind: "disputes" }, { scope: "ops", kind: "orders" }]);
  });

  it("a redelivery is a duplicate: nothing recorded, nothing announced", async () => {
    const { handle } = handlerFor(disputeEvent(), false);
    expect(await handle(scope, "{}", "sig")).toBe("duplicate");
    expect(recordDisputeEvent).not.toHaveBeenCalled();
    expect(announce).not.toHaveBeenCalled();
  });

  it("a dispute from the other provider mode is ignored", async () => {
    const { handle } = handlerFor(disputeEvent(true));
    expect(await handle(scope, "{}", "sig")).toBe("ignored");
    expect(recordDisputeEvent).not.toHaveBeenCalled();
  });

  it("an update to a known dispute meters nothing, but still announces", async () => {
    recordDisputeEvent.mockResolvedValue(recorded({ firstSight: false, status: "under_review" }));
    const { handle } = handlerFor(disputeEvent());
    await handle(scope, "{}", "sig");
    expect(emitMetric).not.toHaveBeenCalledWith(expect.any(String), "DisputesOpened");
    expect(announce).toHaveBeenCalledOnce();
  });

  it("refunds released by a won dispute are submitted after the commit; a failure leaves them for the reconciler", async () => {
    recordDisputeEvent.mockResolvedValue(recorded({ status: "won", released: ["r-1", "r-2"] }));
    const { handle, submitReleasedRefund } = handlerFor(disputeEvent());
    submitReleasedRefund.mockRejectedValueOnce(new Error("timeout"));
    expect(await handle(scope, "{}", "sig")).toBe("handled");
    expect(submitReleasedRefund).toHaveBeenCalledTimes(2);
  });

  it("nothing happens after a transaction that failed", async () => {
    recordDisputeEvent.mockRejectedValue(new Error("db down"));
    const { handle } = handlerFor(disputeEvent());
    await expect(handle(scope, "{}", "sig")).rejects.toThrow("db down");
    expect(announce).not.toHaveBeenCalled();
  });
});
