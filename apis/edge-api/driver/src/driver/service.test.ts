import { describe, expect, it, vi, beforeEach } from "vitest";

import { chooseAvatar, requireDriver, toMeDTO } from "./service";
import { type DriverRecord } from "./types";
import * as repo from "./repository";

const ACTIVE: DriverRecord = {
  id: "d1",
  subject: "sub-1",
  name: "Jomo Ondiek",
  workEmail: "jomo@effyshopping.com",
  coverageLabel: "Inner North",
  vehicleType: "Van",
  vehiclePlate: "1QZ 4KP",
  status: "active",
  dutyStatus: "off_duty",
  onDutySince: null,
  expectedEndAt: null,
  avatar: null,
};

describe("requireDriver — the access decision is the record, not the token (Principle IV)", () => {
  beforeEach(() => vi.restoreAllMocks());

  it("returns the record for an active provisioned driver", async () => {
    vi.spyOn(repo, "findBySubject").mockResolvedValue(ACTIVE);
    await expect(requireDriver("sub-1", 1_796_025_600)).resolves.toEqual(ACTIVE);
  });

  it("refuses a token with no provisioned record (no JIT create — research I2)", async () => {
    vi.spyOn(repo, "findBySubject").mockResolvedValue(null);
    await expect(requireDriver("ghost", 1_796_025_600)).rejects.toMatchObject({
      name: "DriverAccessError",
      kind: "not_provisioned",
    });
  });

  // Every non-active state, so a new employment status must be decided here rather than inherit "permitted".
  it.each(["suspended", "offboarded"] as const)(
    "refuses a %s driver even with a valid token",
    async (status) => {
      vi.spyOn(repo, "findBySubject").mockResolvedValue({ ...ACTIVE, status });
      await expect(requireDriver("sub-1", 1_796_025_600)).rejects.toMatchObject({
        name: "DriverAccessError",
        kind: "not_active",
      });
    },
  );
});

describe("requireDriver - a sign-in back-office ended (124)", () => {
  beforeEach(() => vi.restoreAllMocks());
  const ended = new Date("2026-12-03T02:00:00Z");
  const at = ended.getTime() / 1000;
  it.each([
    ["issued before it", at - 1],
    ["issued in the same second", at],
    ["that does not say when it began", null],
  ])("refuses a token %s", async (_what, authTime) => {
    vi.spyOn(repo, "findBySubject").mockResolvedValue({ ...ACTIVE, signedOutBefore: ended });
    await expect(requireDriver("sub-1", authTime)).rejects.toMatchObject({ kind: "signed_out" });
  });
  it("accepts the next sign-in", async () => {
    vi.spyOn(repo, "findBySubject").mockResolvedValue({ ...ACTIVE, signedOutBefore: ended });
    await expect(requireDriver("sub-1", at + 1)).resolves.toBeTruthy();
  });
});

describe("toMeDTO — the identity read shows no currency and a hub label", () => {
  it("maps the record and never exposes an internal id path or money", () => {
    const dto = toMeDTO(ACTIVE, { point: { lat: -37.8, lng: 144.9 }, address: "4 Depot Rd, Example VIC 3000" });
    expect(dto).toEqual({
      id: "d1",
      name: "Jomo Ondiek",
      workEmail: "jomo@effyshopping.com",
      zone: "Inner North",
      hub: "Effy Hub",
      // Pilot fix 12: where the hub is, so the app can show it and send the driver there.
      hubAddress: "4 Depot Rd, Example VIC 3000",
      hubPoint: { lat: -37.8, lng: 144.9 },
      vehicle: { type: "Van", plate: "1QZ 4KP" },
      dutyStatus: "off_duty",
      // No check state on this record: nothing to check.
      vehicleCheck: { state: "none", vehicleLabel: null },
      avatar: null,
    });
    expect(JSON.stringify(dto)).not.toMatch(/\$|amount|price|fee/i);
  });

  it("pilot fix 12 - a hub not yet set is said as null, never a guess", () => {
    expect(toMeDTO(ACTIVE, { point: null, address: null })).toMatchObject({ hubAddress: null, hubPoint: null });
  });
});

describe("chooseAvatar (125)", () => {
  beforeEach(() => vi.restoreAllMocks());

  it("keeps one that is offered and answers the driver with it", async () => {
    const write = vi.spyOn(repo, "setAvatar").mockResolvedValue();
    const chosen = await chooseAvatar(ACTIVE, "w07");
    expect(write).toHaveBeenCalledWith("d1", "w07");
    expect(toMeDTO(chosen!, { point: null, address: null }).avatar).toBe("w07");
  });

  it.each([["one not on the list", "m99"], ["a link", "https://example.com/x.png"], ["nothing", undefined], ["not text", 7]])("writes nothing for %s", async (_what, avatar) => {
    const write = vi.spyOn(repo, "setAvatar").mockResolvedValue();
    expect(await chooseAvatar(ACTIVE, avatar)).toBeNull();
    expect(write).not.toHaveBeenCalled();
  });
});

describe("requireDriver - a store review driver (129)", () => {
  beforeEach(() => vi.restoreAllMocks());

  it("while review access is off, is signed out: 401, the app returns to sign-in", async () => {
    vi.spyOn(repo, "findBySubject").mockResolvedValue({ ...ACTIVE, reviewClosed: true });
    await expect(requireDriver("sub-1", 1_796_025_600)).rejects.toMatchObject({ name: "DriverAccessError", kind: "signed_out" });
  });

  it("while it is on, works like any driver", async () => {
    vi.spyOn(repo, "findBySubject").mockResolvedValue({ ...ACTIVE, reviewClosed: false });
    await expect(requireDriver("sub-1", 1_796_025_600)).resolves.toMatchObject({ id: "d1" });
  });
});
