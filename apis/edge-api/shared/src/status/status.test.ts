import { describe, expect, it } from "vitest";

import { STATUS_WORD } from "@effy/shared-types";

import { forShop, packageStatus, type PackageFacts } from "./status";

const f = (shopStatus: string, cancelCause: string | null = null, driverName: string | null = null): PackageFacts => ({
  shopStatus, cancelCause, driverName,
});

describe("packageStatus - one of eight words from the stored state (134, SC-005)", () => {
  it.each([
    ["pending", null, "preparing", null],
    ["received", null, "preparing", null],
    ["picking", null, "preparing", null],
    ["ready_for_pickup", null, "ready", null],
    ["returned", null, "ready", "Back from a failed delivery"],
    ["with_driver", null, "with_driver", null],
    ["delivered", null, "delivered", null],
    ["returning", null, "returning", "Coming back to the warehouse"],
    ["could_not_deliver", null, "could_not_deliver", null],
    ["sent_by_courier", null, "sent_by_courier", null],
    ["cant_supply", null, "cancelled", "Couldn't supply"],
    ["withdrawn", "cant_supply", "cancelled", "Another part couldn't be supplied"],
    ["withdrawn", "customer", "cancelled", "Cancelled by the customer"],
    ["withdrawn", "back_office", "cancelled", "Cancelled by Effy"],
    ["withdrawn", "system", "cancelled", "Cancelled by Effy"],
    ["withdrawn", null, "cancelled", "Cancelled by Effy"],
  ] as const)("%s (%s) → %s", (stored, cause, status, detail) => {
    const v = packageStatus(f(stored, cause));
    expect(v.status).toBe(status);
    expect(v.word).toBe(STATUS_WORD[status]);
    expect(v.detail).toBe(detail);
  });

  it("an unknown stored state reads Preparing, never a wrong Ready", () => {
    expect(packageStatus(f("collected")).status).toBe("preparing");
  });

  it("names the driver only for staff", () => {
    const v = packageStatus(f("with_driver", null, "Sam"));
    expect(v.driverName).toBe("Sam");
    expect(forShop(v).driverName).toBeNull();
  });
});
