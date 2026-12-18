import { describe, expect, it } from "vitest";

import {
  COUNTED_REFUND_STATUSES, countsAsRefundedToCustomer, customerCancellable, customerRefundState, customerViewChanged, stageFor,
} from "./order-completion";

/** What a customer is told about their order: the one implementation. */
describe("stageFor", () => {
  it.each([
    ["no packages yet is confirmed", [], "confirmed"],
    ["a single pending package is confirmed", ["pending"], "confirmed"],
    ["received is packing", ["received"], "packing"],
    ["picking is packing", ["picking"], "packing"],
    ["ready_for_pickup is scheduled", ["ready_for_pickup"], "scheduled"],
    ["with a driver is on the way", ["with_driver"], "on_the_way"],
    ["delivered is delivered", ["delivered"], "delivered"],
    ["every package delivered is delivered", ["delivered", "delivered"], "delivered"],
    ["a packed package holds the order at scheduled", ["ready_for_pickup", "with_driver"], "scheduled"],
    ["every courier part sent is sent by courier", ["sent_by_courier", "sent_by_courier"], "sent_by_courier"],
  ] as const)("%s", (_name, statuses, want) => {
    expect(stageFor(statuses)).toBe(want);
  });

  it("is a rollup, not a max", () => {
    // A max would say it is on the doorstep while half of it is being picked.
    expect(stageFor(["delivered", "picking"])).toBe("packing");
    expect(stageFor(["delivered", "pending"])).toBe("confirmed");
  });

  it("holds 053's correction: packed and waiting at the warehouse has not left", () => {
    expect(stageFor(["ready_for_pickup"])).toBe("scheduled");
    expect(stageFor(["with_driver"])).toBe("on_the_way");
  });

  it("never lets an unknown status advance the order", () => {
    expect(stageFor(["teleported"])).toBe("confirmed");
    expect(stageFor(["delivered", "teleported"])).toBe("confirmed");
  });

  it("pilot fix 15 - a package that is not coming no longer pins the order at Confirmed", () => {
    expect(stageFor(["delivered", "withdrawn"])).toBe("delivered");
    expect(stageFor(["with_driver", "cant_supply"])).toBe("on_the_way");
    expect(stageFor(["picking", "withdrawn"])).toBe("packing");
    // Still a rollup over what IS coming.
    expect(stageFor(["delivered", "picking", "withdrawn"])).toBe("packing");
    // Nothing coming at all says nothing more than Confirmed.
    expect(stageFor(["cant_supply"])).toBe("confirmed");
    expect(stageFor(["withdrawn", "cant_supply"])).toBe("confirmed");
  });
});

describe("customerViewChanged", () => {
  it("a change of word is a change", () => {
    expect(customerViewChanged(["picking"], ["received"])).toBe(false);
    expect(customerViewChanged(["ready_for_pickup"], ["with_driver"])).toBe(true);
  });

  it("a split order is told no more often than a one-shop order for ordinary progress", () => {
    expect(customerViewChanged(["picking", "picking"], ["received", "picking"])).toBe(false);
  });
});

describe("customerCancellable", () => {
  it("is offered only on a paid order no shop has started", () => {
    expect(customerCancellable("paid", [])).toBe(true);
    expect(customerCancellable("paid", ["pending", "pending"])).toBe(true);
    expect(customerCancellable("paid", ["pending", "picking"])).toBe(false);
    expect(customerCancellable("paid", ["received"])).toBe(false);
  });

  it("is never offered on an order that is not paid", () => {
    for (const status of ["pending_payment", "failed", "canceled", "cancelled"]) {
      expect(customerCancellable(status, [])).toBe(false);
    }
  });
});

describe("refund states", () => {
  it("collapses five internal states to three, and an unknown one is never 'completed'", () => {
    expect(customerRefundState("submitting")).toBe("on_its_way");
    expect(customerRefundState("submitted")).toBe("on_its_way");
    expect(customerRefundState("succeeded")).toBe("completed");
    expect(customerRefundState("failed")).toBe("there_was_a_problem");
    expect(customerRefundState("refused")).toBe("there_was_a_problem");
    expect(customerRefundState("something_new")).toBe("on_its_way");
  });

  it("the ceiling never counts an unsettled or refused attempt, and does count a failed one", () => {
    expect([...COUNTED_REFUND_STATUSES].sort()).toEqual(["failed", "submitted", "succeeded"]);
  });

  it("the shopper's refunded total counts only money that left or is leaving", () => {
    expect(countsAsRefundedToCustomer("submitted")).toBe(true);
    expect(countsAsRefundedToCustomer("succeeded")).toBe(true);
    expect(countsAsRefundedToCustomer("submitting")).toBe(false);
    // Unlike the ceiling: a failed refund did not reach the shopper.
    expect(countsAsRefundedToCustomer("failed")).toBe(false);
    expect(countsAsRefundedToCustomer("refused")).toBe(false);
  });
});
