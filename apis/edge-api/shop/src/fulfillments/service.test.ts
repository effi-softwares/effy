import { afterEach, describe, expect, it, vi } from "vitest";

const readStatus = vi.hoisted(() => vi.fn());
const transitionRepo = vi.hoisted(() => vi.fn());
const readDetail = vi.hoisted(() => vi.fn());
const listQueueRepo = vi.hoisted(() => vi.fn());

vi.mock("./repository", () => ({
  readStatus,
  transition: transitionRepo,
  readDetail,
  listQueue: listQueueRepo,
}));

import { isLegalTransition, transition } from "./service";
import { isFulfillmentError } from "./types";
import type { FulfillmentStatus } from "./types";

const ACTOR = { sub: "sub-1", shopId: "shop-1", staffId: "staff-1" };
const DETAIL = { id: "f-1", status: "picking" };

// Reset after each test: clearing a mock whose last call rejected surfaces as an unhandled error.
afterEach(() => {
  for (const m of [
    readStatus,
    transitionRepo,
    readDetail,
    listQueueRepo,
  ]) {
    m.mockReset();
  }
});

describe("state machine legality (FR-011, FR-011d, FR-011f)", () => {
  const ALL: FulfillmentStatus[] = ["pending", "received", "picking", "ready_for_pickup"];

  it("admits exactly three warehouse edges between the packing states and no others", () => {
    const legal = ALL.flatMap((from) =>
      ALL.filter((to) => isLegalTransition(from, to)).map((to) => `${from}->${to}`),
    );
    expect(legal.sort()).toEqual(
      ["received->picking", "picking->ready_for_pickup", "ready_for_pickup->picking"].sort(),
    );
  });

  // 134: terminal states are never a source.
  it.each(["cant_supply", "withdrawn", "delivered", "could_not_deliver", "sent_by_courier"] as const)("refuses every transition out of %s", (from) => {
    for (const to of [...ALL, "with_driver", "returned"] as FulfillmentStatus[]) expect(isLegalTransition(from, to)).toBe(false);
  });

  it("a courier package leaves Ready by Sent; a returned one is ready again or goes out again", () => {
    expect(isLegalTransition("ready_for_pickup", "sent_by_courier")).toBe(true);
    expect(isLegalTransition("returned", "ready_for_pickup")).toBe(true);
    expect(isLegalTransition("returning", "returned")).toBe(true);
  });

  // The one reversal; anything else backward is refused.
  it("permits ready_for_pickup -> picking but no other reversal", () => {
    expect(isLegalTransition("ready_for_pickup", "picking")).toBe(true);
    expect(isLegalTransition("picking", "received")).toBe(false);
    expect(isLegalTransition("received", "pending")).toBe(false);
  });

  // pending → received happens on first open, never on request.
  it("does not admit pending -> received as a requestable edge", () => {
    expect(isLegalTransition("pending", "received")).toBe(false);
  });
});

describe("transition()", () => {
  it("applies a legal transition", async () => {
    readStatus.mockResolvedValue("received");
    transitionRepo.mockResolvedValue(true);
    readDetail.mockResolvedValue(DETAIL);

    await expect(transition(ACTOR, "f-1", "picking")).resolves.toEqual(DETAIL);
    expect(transitionRepo).toHaveBeenCalledWith("f-1", "shop-1", "received", "picking", "staff-1");
  });

  // Two operators at once: one transition applies, and the loser sees success.
  it("treats an already-applied transition as a benign no-op, not a conflict", async () => {
    readStatus.mockResolvedValue("picking");
    readDetail.mockResolvedValue(DETAIL);

    await expect(transition(ACTOR, "f-1", "picking")).resolves.toEqual(DETAIL);
    expect(transitionRepo).not.toHaveBeenCalled();
  });

  // Our read and write raced: the guarded UPDATE matched zero rows.
  it("re-reads when the guarded update loses the race and succeeds if it landed on the target", async () => {
    readStatus.mockResolvedValueOnce("received").mockResolvedValueOnce("picking");
    transitionRepo.mockResolvedValue(false);
    readDetail.mockResolvedValue(DETAIL);

    await expect(transition(ACTOR, "f-1", "picking")).resolves.toEqual(DETAIL);
  });

  it("conflicts when the race left the portion in some other state", async () => {
    readStatus.mockResolvedValueOnce("received").mockResolvedValueOnce("ready_for_pickup");
    transitionRepo.mockResolvedValue(false);

    const err = await transition(ACTOR, "f-1", "picking").catch((e) => e);
    expect(isFulfillmentError(err) && err.kind).toBe("conflict");
  });

  it.each([
    ["received", "ready_for_pickup"],
    ["pending", "picking"],
    ["collected", "picking"],
    ["collected", "ready_for_pickup"],
  ] as const)("refuses the illegal transition %s -> %s with a conflict", async (from, to) => {
    readStatus.mockResolvedValue(from);

    const err = await transition(ACTOR, "f-1", to).catch((e) => e);
    expect(isFulfillmentError(err) && err.kind).toBe("conflict");
    expect(transitionRepo).not.toHaveBeenCalled();
  });

  // Missing and another shop's are one error; the handler answers 403.
  it("raises not_found for a portion outside the actor's shop", async () => {
    readStatus.mockResolvedValue(null);

    const err = await transition(ACTOR, "f-1", "picking").catch((e) => e);
    expect(isFulfillmentError(err) && err.kind).toBe("not_found");
  });

  // Shortfalls never block completion.
  it("completes a portion regardless of shortfalls", async () => {
    readStatus.mockResolvedValue("picking");
    transitionRepo.mockResolvedValue(true);
    readDetail.mockResolvedValue({ ...DETAIL, status: "ready_for_pickup" });

    await expect(transition(ACTOR, "f-1", "ready_for_pickup")).resolves.toMatchObject({
      status: "ready_for_pickup",
    });
  });
});

// 134: can't supply is the whole-order cancellation (its own route, payments' one cancellation) - never a status request.
describe("the status route", () => {
  it.each(["unfulfillable", "cant_supply", "withdrawn", "sent_by_courier"])("cannot ask for %s", async (to) => {
    readStatus.mockResolvedValue("picking");
    await expect(transition(ACTOR, "f-1", to as never)).rejects.toMatchObject({ kind: "conflict" });
    expect(transitionRepo).not.toHaveBeenCalled();
  });
});
