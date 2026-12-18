import { beforeEach, describe, expect, it, vi } from "vitest";

const repo = vi.hoisted(() => ({
  shopExistsByCode: vi.fn(),
  shopIdForEmail: vi.fn(),
  createShopWithManager: vi.fn(),
  addShopUser: vi.fn(),
  getShopUserForUpdate: vi.fn(),
  setShopUserRole: vi.fn(),
  setShopUserStatus: vi.fn(),
  deleteShop: vi.fn(),
  shopStatus: vi.fn(),
  changeShopStatus: vi.fn(),
  getShopDetail: vi.fn(),
  shopNameOf: vi.fn(),
  teamIsFull: vi.fn(),
  shopHasLocation: vi.fn(),
}));
const cognito = vi.hoisted(() => ({
  ensureShopUser: vi.fn(),
  setUserGroups: vi.fn(),
  disableUser: vi.fn(),
  enableUser: vi.fn(),
}));
vi.mock("./repository", () => repo);
vi.mock("./cognito", () => cognito);
const welcome = vi.hoisted(() => ({ sendShopWelcome: vi.fn() }));
vi.mock("./welcome", () => welcome);

import { addShopUser, changeShopStatus, createShop, locationPatch, updateShopUser } from "./service";
import { isShopError } from "./types";

async function codeOf(p: Promise<unknown>): Promise<string | undefined> {
  try {
    await p;
    return "no-throw";
  } catch (e) {
    return isShopError(e) ? e.code : "other";
  }
}

async function kindOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "no-throw";
  } catch (e) {
    return isShopError(e) ? e.kind : "other";
  }
}

const validCreate = {
  code: "CMB-01",
  name: "Colombo 01",
  primaryContact: { name: "Sam", email: "sam@effy.test" },
};

describe("createShop", () => {
  beforeEach(() => vi.clearAllMocks());

  it("refuses a duplicate code before any write (no Cognito call)", async () => {
    repo.shopExistsByCode.mockResolvedValue(true);
    expect(await kindOf(createShop(validCreate, "actor"))).toBe("conflict");
    expect(cognito.ensureShopUser).not.toHaveBeenCalled();
    expect(repo.createShopWithManager).not.toHaveBeenCalled();
  });

  it("refuses an email already bound to a shop (one-user-one-shop, FR-009)", async () => {
    repo.shopExistsByCode.mockResolvedValue(false);
    repo.shopIdForEmail.mockResolvedValue("shop-x");
    expect(await kindOf(createShop(validCreate, "actor"))).toBe("conflict");
    expect(cognito.ensureShopUser).not.toHaveBeenCalled();
  });

  it("rejects invalid input with a validation error and no side effects", async () => {
    expect(await kindOf(createShop({ code: "", name: "" }, "actor"))).toBe("validation");
    expect(repo.shopExistsByCode).not.toHaveBeenCalled();
  });

  it("provisions Cognito FIRST, then writes the DB record (R4 ordering)", async () => {
    repo.shopExistsByCode.mockResolvedValue(false);
    repo.shopIdForEmail.mockResolvedValue(null);
    cognito.ensureShopUser.mockResolvedValue("sub-1");
    repo.createShopWithManager.mockResolvedValue({ id: "shop-1" });

    await createShop(validCreate, "actor");

    expect(cognito.ensureShopUser).toHaveBeenCalledWith("sam@effy.test", "Sam", "shop_manager");
    expect(repo.createShopWithManager).toHaveBeenCalledWith(
      expect.objectContaining({ code: "CMB-01", primary: { sub: "sub-1", email: "sam@effy.test", name: "Sam" } }),
      "actor",
    );
    expect(cognito.ensureShopUser.mock.invocationCallOrder[0]!).toBeLessThan(
      repo.createShopWithManager.mock.invocationCallOrder[0]!,
    );
    // The manager is welcomed once the shop exists.
    expect(welcome.sendShopWelcome).toHaveBeenCalledWith("sam@effy.test", { name: "Sam", shopName: validCreate.name, role: "shop_manager" });
  });
});

describe("addShopUser", () => {
  beforeEach(() => vi.clearAllMocks());

  it("refuses an email already bound to a shop", async () => {
    repo.shopIdForEmail.mockResolvedValue("shop-y");
    const p = addShopUser("shop-1", { name: "Al", email: "al@effy.test", role: "shop_staff" }, "actor");
    expect(await kindOf(p)).toBe("conflict");
    expect(cognito.ensureShopUser).not.toHaveBeenCalled();
    expect(welcome.sendShopWelcome).not.toHaveBeenCalled();
  });

  it("welcomes a person added to the team, by the shop's name and their role", async () => {
    repo.shopIdForEmail.mockResolvedValue(null);
    repo.teamIsFull.mockResolvedValue(false);
    cognito.ensureShopUser.mockResolvedValue("sub-2");
    repo.addShopUser.mockResolvedValue({ id: "u2" });
    repo.shopNameOf.mockResolvedValue("Fitzroy Fresh");
    await addShopUser("shop-1", { name: "Al Jones", email: "al@effy.test", role: "shop_staff" }, "actor");
    expect(welcome.sendShopWelcome).toHaveBeenCalledWith("al@effy.test", { name: "Al Jones", shopName: "Fitzroy Fresh", role: "shop_staff" });
  });
});

describe("updateShopUser (identity ↔ record consistency, R5)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    repo.getShopUserForUpdate.mockResolvedValue({
      id: "u1",
      email: "al@effy.test",
      shopId: "shop-1",
      roles: ["shop_staff"],
    });
    repo.setShopUserRole.mockResolvedValue({ id: "u1" });
    repo.setShopUserStatus.mockResolvedValue({ id: "u1" });
  });

  it("role change touches BOTH Cognito groups and the DB record", async () => {
    await updateShopUser("shop-1", "u1", { role: "shop_manager" }, "actor");
    expect(cognito.setUserGroups).toHaveBeenCalledWith("al@effy.test", ["shop_manager"]);
    expect(repo.setShopUserRole).toHaveBeenCalledWith("u1", "shop_manager", "actor");
  });

  it("disabling a user disables the Cognito account AND sets platform status (Q1)", async () => {
    await updateShopUser("shop-1", "u1", { status: "disabled" }, "actor");
    expect(cognito.disableUser).toHaveBeenCalledWith("al@effy.test");
    expect(repo.setShopUserStatus).toHaveBeenCalledWith("u1", "disabled", "actor");
  });

  it("re-enabling enables the account", async () => {
    await updateShopUser("shop-1", "u1", { status: "active" }, "actor");
    expect(cognito.enableUser).toHaveBeenCalledWith("al@effy.test");
  });
});

describe("changeShopStatus (transition validity)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("refuses a no-op transition (same status) with conflict", async () => {
    repo.shopStatus.mockResolvedValue("active");
    expect(await kindOf(changeShopStatus("shop-1", "active", "actor"))).toBe("conflict");
  });

  it("404s an unknown shop", async () => {
    repo.shopStatus.mockResolvedValue(null);
    expect(await kindOf(changeShopStatus("shop-1", "suspended", "actor"))).toBe("not_found");
  });

  it("rejects an invalid status value", async () => {
    expect(await kindOf(changeShopStatus("shop-1", "banished", "actor"))).toBe("validation");
  });

  it("applies a valid transition with from/to", async () => {
    repo.shopStatus.mockResolvedValue("active");
    repo.changeShopStatus.mockResolvedValue({ id: "shop-1" });
    await changeShopStatus("shop-1", "suspended", "actor");
    expect(repo.changeShopStatus).toHaveBeenCalledWith("shop-1", "active", "suspended", "actor");
  });
});

describe("a warehouse's location (134 B-02)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("is both or neither, kept to six places", () => {
    expect(locationPatch({})).toBeUndefined();
    expect(locationPatch({ latitude: null, longitude: null })).toBeNull();
    expect(locationPatch({ latitude: "-37.81361234", longitude: 144.9631 })).toEqual({ latitude: "-37.813612", longitude: "144.963100" });
    expect(() => locationPatch({ latitude: "-37.8136" })).toThrow(/both latitude and longitude/);
  });

  it("refuses a point outside Australia - most often the two swapped", () => {
    try {
      locationPatch({ latitude: "144.9631", longitude: "-37.8136" });
      expect.unreachable();
    } catch (e) {
      expect(isShopError(e) && e.code).toBe("location_out_of_range");
    }
  });

  it("refuses to activate a warehouse with no location", async () => {
    repo.shopStatus.mockResolvedValue("suspended");
    repo.shopHasLocation.mockResolvedValue(false);
    expect(await codeOf(changeShopStatus("shop-1", "active", "actor"))).toBe("location_required");
    expect(repo.changeShopStatus).not.toHaveBeenCalled();
  });

  it("activates one that has a location", async () => {
    repo.shopStatus.mockResolvedValue("suspended");
    repo.shopHasLocation.mockResolvedValue(true);
    repo.changeShopStatus.mockResolvedValue({ id: "shop-1" });
    await changeShopStatus("shop-1", "active", "actor");
    expect(repo.changeShopStatus).toHaveBeenCalledWith("shop-1", "suspended", "active", "actor");
  });
});
