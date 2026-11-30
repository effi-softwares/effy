import { describe, expect, it } from "vitest";

import { customerStageOf, orderStageOf } from "./customer-stage";
import type { PackageFacts } from "./status";

/** Pilot fix 16: the customer's word from where each package really is. */
const pkg = (p: Partial<PackageFacts>): PackageFacts => ({
  shopStatus: "picking", collectionState: null, collectionDriver: null, checkedInAtHub: false, deliveryState: null,
  deliveryStopStatus: null, deliveryDriver: null, failedReason: null, handedToCarrier: false, arrived: false, courierProblem: null,
  bagsHeld: 0, ...p,
});

describe("customerStageOf - one package", () => {
  it.each<[string, Partial<PackageFacts>, string | null]>([
    ["paid, the shop not started", { shopStatus: "pending" }, "confirmed"],
    ["being picked", { shopStatus: "picking" }, "packing"],
    ["packed at the shop", { shopStatus: "ready_for_pickup" }, "packing"],
    ["with the driver to the hub", { shopStatus: "collected", collectionState: "picked_up" }, "scheduled"],
    ["waiting at the hub - it used to say On the way", { shopStatus: "collected", checkedInAtHub: true }, "scheduled"],
    ["on the van", { shopStatus: "collected", checkedInAtHub: true, deliveryState: "assigned", deliveryStopStatus: "out_for_delivery" }, "on_the_way"],
    ["with the courier", { shopStatus: "collected", handedToCarrier: true }, "on_the_way"],
    ["a failed attempt - it used to say On the way", { shopStatus: "collected", failedReason: "nobody_home", deliveryState: "failed" }, "attempt_failed"],
    ["back at the hub after a failed attempt", { shopStatus: "collected", failedReason: "nobody_home", deliveryState: "returned" }, "attempt_failed"],
    ["the courier could not deliver", { shopStatus: "collected", handedToCarrier: true, courierProblem: "failed" }, "attempt_failed"],
    ["the courier lost it (staff act; no guess)", { shopStatus: "collected", handedToCarrier: true, courierProblem: "lost" }, "on_the_way"],
    ["delivered", { shopStatus: "delivered" }, "delivered"],
    ["arrived, recorded by staff", { shopStatus: "collected", arrived: true }, "delivered"],
    ["the shop could not supply it", { shopStatus: "unfulfillable" }, null],
    ["withdrawn", { shopStatus: "withdrawn" }, null],
  ])("%s", (_name, facts, want) => {
    expect(customerStageOf(pkg(facts))).toBe(want);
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

  it("leaves out what is not coming; nothing coming is Confirmed", () => {
    expect(orderStageOf(["delivered", null])).toBe("delivered");
    expect(orderStageOf([null, null])).toBe("confirmed");
    expect(orderStageOf([])).toBe("confirmed");
  });
});
