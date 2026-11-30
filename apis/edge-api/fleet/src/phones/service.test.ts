import { beforeEach, describe, expect, it, vi } from "vitest";

const announce = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("@effy/edge-shared/live", () => ({ announce }));
vi.mock("../drivers/cognito", () => ({ globalSignOutDriver: vi.fn() }));

import { globalSignOutDriver } from "../drivers/cognito";
import { finishSignOut } from "./service";

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(globalSignOutDriver).mockResolvedValue(undefined);
});

describe("finishSignOut (124 R5)", () => {
  it("ends each person's refresh tokens and nudges each app - their own channel, never another's", async () => {
    await finishSignOut([{ driverId: "d1", sub: "s1" }, { driverId: "d2", sub: "s2" }]);
    expect(vi.mocked(globalSignOutDriver).mock.calls.map((c) => c[0])).toEqual(["s1", "s2"]);
    expect(announce).toHaveBeenCalledWith([{ scope: "driver", driverId: "d1", kind: "phone" }, { scope: "driver", driverId: "d2", kind: "phone" }]);
  });

  it("a pool that does not answer stops nothing: the record already refuses them", async () => {
    vi.mocked(globalSignOutDriver).mockRejectedValueOnce(new Error("down"));
    await expect(finishSignOut([{ driverId: "d1", sub: "s1" }, { driverId: "d2", sub: "s2" }])).resolves.toBeUndefined();
    expect(globalSignOutDriver).toHaveBeenCalledTimes(2);
    expect(announce).toHaveBeenCalledTimes(1);
  });
});
