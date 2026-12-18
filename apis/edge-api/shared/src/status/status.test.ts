import { describe, expect, it } from "vitest";

import { forShop, packageStatus, type PackageFacts } from "./status";

const base: PackageFacts = {
  shopStatus: "ready_for_pickup",
  collectionState: null,
  collectionDriver: null,
  checkedInAtHub: false,
  deliveryState: null,
  deliveryStopStatus: null,
  deliveryDriver: null,
  failedReason: null,
  arrived: false,
};
const at = (p: Partial<PackageFacts>) => packageStatus({ ...base, ...p });

describe("packageStatus — the nine words (073, S1)", () => {
  it.each([
    ["pending", "preparing"],
    ["received", "preparing"],
    ["picking", "preparing"],
    ["ready_for_pickup", "ready"],
  ])("shop status %s → %s", (shopStatus, status) => {
    expect(at({ shopStatus }).status).toBe(status);
  });

  it("collected, not yet checked in → With driver, naming them", () => {
    expect(at({ shopStatus: "collected", collectionState: "picked_up", collectionDriver: "Ada" })).toEqual({
      status: "with_driver",
      word: "With driver",
      detail: null,
      driverName: "Ada",
    });
  });

  it("checked in at the hub → At hub", () => {
    expect(at({ shopStatus: "collected", collectionState: "picked_up", checkedInAtHub: true }).status).toBe("at_hub");
  });

  it("on a delivery round not yet started → still At hub", () => {
    expect(
      at({ shopStatus: "collected", collectionState: "picked_up", checkedInAtHub: true, deliveryState: "assigned", deliveryStopStatus: "pending" }).status,
    ).toBe("at_hub");
  });

  it.each(["out_for_delivery", "en_route", "arrived"])("drop %s → Out for delivery, naming the driver", (stop) => {
    const v = at({ shopStatus: "collected", collectionState: "picked_up", checkedInAtHub: true, deliveryState: "assigned", deliveryStopStatus: stop, deliveryDriver: "Ben" });
    expect(v.status).toBe("out_for_delivery");
    expect(v.driverName).toBe("Ben");
  });

  it("delivered by proof, or an arrival recorded → Delivered", () => {
    expect(at({ shopStatus: "delivered" }).status).toBe("delivered");
    expect(at({ shopStatus: "collected", arrived: true }).status).toBe("delivered");
  });

  it("a failed attempt → Problem, saying why", () => {
    const v = at({ shopStatus: "collected", checkedInAtHub: true, deliveryState: "assigned", deliveryStopStatus: "skipped", failedReason: "nobody_home" });
    expect(v.status).toBe("problem");
    expect(v.detail).toBe("Delivery attempt failed — nobody home");
  });

  // Still in the van after a failed drop: Problem, naming who has it.
  it("088 — failed and not yet returned → Problem, with the driver named", () => {
    const v = at({ shopStatus: "collected", checkedInAtHub: true, deliveryState: "assigned", deliveryStopStatus: "skipped", deliveryDriver: "Ada", failedReason: "nobody_home" });
    expect(v).toMatchObject({ status: "problem", driverName: "Ada" });
  });

  it("088 — returned with its failure open → At hub, needing a next step", () => {
    const v = at({ shopStatus: "collected", checkedInAtHub: true, deliveryState: "returned", deliveryStopStatus: "skipped", deliveryDriver: "Ada", failedReason: "nobody_home" });
    expect(v).toMatchObject({ status: "at_hub", detail: "Returned after a failed delivery — needs a next step", driverName: null });
  });

  it("088 — returned and its failure resolved → plain At hub", () => {
    const v = at({ shopStatus: "collected", checkedInAtHub: true, deliveryState: "returned", deliveryStopStatus: "skipped" });
    expect(v).toMatchObject({ status: "at_hub", detail: null });
  });

  it("not collected at the shop → Problem, not plain Ready", () => {
    expect(at({ collectionState: "not_available" })).toMatchObject({ status: "problem", detail: "Not collected at the shop" });
  });

  it("shop can't supply → Problem; cancelled → Cancelled", () => {
    expect(at({ shopStatus: "unfulfillable" })).toMatchObject({ status: "problem", detail: "Shop can't supply" });
    expect(at({ shopStatus: "withdrawn" }).status).toBe("cancelled");
  });

  // The furthest fact wins.
  it.each<[Partial<PackageFacts>, string]>([
    [{ shopStatus: "collected", collectionState: "picked_up", checkedInAtHub: true }, "at_hub"],
    [{ shopStatus: "collected", arrived: true }, "delivered"],
    [{ shopStatus: "delivered", failedReason: "nobody_home" }, "delivered"],
    [{ shopStatus: "collected", collectionState: "picked_up", deliveryState: "assigned", deliveryStopStatus: "en_route" }, "out_for_delivery"],
  ])("precedence %#", (facts, status) => {
    expect(at(facts).status).toBe(status);
  });

  it("the shop never sees a driver's name", () => {
    expect(forShop(at({ shopStatus: "collected", collectionState: "picked_up", collectionDriver: "Ada" })).driverName).toBeNull();
  });
});


/**
 * A courier order keeps the same nine words, and never borrows an Effy one. `packageStatus` does not
 * know who delivers: the words follow what happened.
 */
describe("packageStatus — a courier order's journey (079)", () => {
  const journey: [string, Partial<PackageFacts>, string][] = [
    ["being prepared", { shopStatus: "picking" }, "preparing"],
    ["ready at the shop", { shopStatus: "ready_for_pickup" }, "ready"],
    ["collected by an Effy driver", { shopStatus: "collected", collectionState: "picked_up", collectionDriver: "Ada" }, "with_driver"],
    ["checked in at the hub", { shopStatus: "collected", collectionState: "picked_up", checkedInAtHub: true }, "at_hub"],
  ];

  it.each(journey)("%s → %s", (_what, facts, status) => {
    expect(at(facts).status).toBe(status);
  });

  it("never reads Out for delivery at any step: it is never on a delivery round", () => {
    expect(journey.map(([, facts]) => at(facts).status)).not.toContain("out_for_delivery");
  });

  it("an Effy later-day package — never handed to a carrier — never reads With carrier", () => {
    const steps: Partial<PackageFacts>[] = [
      { shopStatus: "collected", collectionState: "picked_up" },
      { shopStatus: "collected", collectionState: "picked_up", checkedInAtHub: true },
      { shopStatus: "collected", checkedInAtHub: true, deliveryState: "assigned", deliveryStopStatus: "pending" },
      { shopStatus: "collected", checkedInAtHub: true, deliveryState: "assigned", deliveryStopStatus: "en_route", deliveryDriver: "Bo" },
      { shopStatus: "delivered", arrived: true },
    ];
    expect(steps.map((f) => at(f).status)).toEqual(["with_driver", "at_hub", "at_hub", "out_for_delivery", "delivered"]);
  });
});

/** A bag declared missing is a Problem to staff; delivered still wins. */
describe("packageStatus — a held bag (096)", () => {
  const atHub = { shopStatus: "collected", collectionState: "picked_up", checkedInAtHub: true } as const;

  it("one bag held → Problem, saying how many and where to look", () => {
    expect(at({ ...atHub, bagsHeld: 1 })).toEqual({ status: "problem", word: "Problem", detail: "1 bag missing — see Exceptions", driverName: null });
    expect(at({ ...atHub, bagsHeld: 2 }).detail).toBe("2 bags missing — see Exceptions");
  });

  it("none held → as before; delivered wins over a held bag", () => {
    expect(at({ ...atHub, bagsHeld: 0 }).status).toBe("at_hub");
    expect(at({ ...atHub, bagsHeld: 1, arrived: true }).status).toBe("delivered");
  });
});
