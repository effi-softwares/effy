import { describe, expect, it } from "vitest";

import { customerStageOf, orderStageOf } from "./customer-stage";

const f = (shopStatus: string) => ({ shopStatus, cancelCause: null });

describe("customerStageOf - one package (134: from its stored state)", () => {
  it.each([
    ["pending", "confirmed"],
    ["received", "packing"],
    ["picking", "packing"],
    ["ready_for_pickup", "scheduled"],
    ["returned", "scheduled"],
    ["with_driver", "on_the_way"],
    ["delivered", "delivered"],
    ["sent_by_courier", "sent_by_courier"],
    ["returning", "attempt_failed"],
    ["could_not_deliver", "could_not_deliver"],
    ["cant_supply", null],
    ["withdrawn", null],
  ] as const)("%s → %s", (stored, stage) => {
    expect(customerStageOf(f(stored))).toBe(stage);
  });
});

describe("orderStageOf - the order", () => {
  it("is the least advanced package's", () => {
    expect(orderStageOf(["delivered", "scheduled"])).toBe("scheduled");
    expect(orderStageOf(["on_the_way", "packing"])).toBe("packing");
  });

  it("a failed attempt on any package is what the customer hears", () => {
    expect(orderStageOf(["delivered", "attempt_failed"])).toBe("attempt_failed");
    expect(orderStageOf(["packing", "attempt_failed"])).toBe("attempt_failed");
  });

  it("says Sent by courier only once every courier part is sent (Clarification 1)", () => {
    expect(orderStageOf(["sent_by_courier", "sent_by_courier"])).toBe("sent_by_courier");
    expect(orderStageOf(["sent_by_courier", "scheduled"])).toBe("scheduled");
    expect(orderStageOf(["sent_by_courier", "packing"])).toBe("packing");
  });

  it("leaves out what is not coming; nothing coming is Confirmed", () => {
    expect(orderStageOf(["delivered", null])).toBe("delivered");
    expect(orderStageOf([null, null])).toBe("confirmed");
    expect(orderStageOf([])).toBe("confirmed");
  });
});
