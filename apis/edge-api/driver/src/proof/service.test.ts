import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./repository", () => ({
  DropNotFoundError: class DropNotFoundError extends Error {},
  recordProof: vi.fn(async () => ({ proof: {}, orderComplete: false, replayed: false })),
  recordFailure: vi.fn(async () => ({ failureId: "f1", failedAt: "", replayed: false })),
}));
vi.mock("@effy/edge-shared", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("@effy/edge-shared");
  return {
    ...actual,
    presignUpload: vi.fn(async () => ({ uploadUrl: "u", storageKey: "proof/d/1.jpg" })),
    // Pilot fix 11: the photo is stored unless a test says otherwise.
    storedObject: vi.fn(async () => ({ bytes: 1234, contentType: "image/jpeg" })),
    // The round-opening read; empty by default (an open round).
    query: vi.fn(async () => ({ rows: [], rowCount: 0 })),
  };
});

import { PROOF_MEDIA_PREFIX, presignUpload, query, storedObject } from "@effy/edge-shared";

import { recordFailure, recordProof } from "./repository";
import { ProofValidationError, presignProof, submitFailure, submitProof } from "./service";

const change = "11111111-1111-1111-1111-111111111111";
const TOKEN = "0123456789abcdef0123456789abcdef";
const key = (drop = "d1", ext = "jpg") => `proof/${drop}/${TOKEN}.${ext}`;
const ok = { method: "photo", mediaKey: key(), changeId: change } as never;

beforeEach(() => vi.clearAllMocks());

describe("submitProof — what a proof MAY be", () => {
  it("accepts a photo with media", async () => {
    await submitProof("d1", "drv1", "sub1", ok);
    expect(recordProof).toHaveBeenCalledOnce();
  });

  /** `code` is refused by name: no delivery code exists. */
  it("REFUSES `code`, names the field, and does not reach the database", async () => {
    await expect(
      submitProof("d1", "drv1", "sub1", { method: "code", code: "123456", changeId: change } as never),
    ).rejects.toMatchObject({ field: "method" });
    expect(recordProof).not.toHaveBeenCalled();
  });

  it("refuses a method that does not exist at all", async () => {
    await expect(
      submitProof("d1", "drv1", "sub1", { method: "telepathy", changeId: change } as never),
    ).rejects.toBeInstanceOf(ProofValidationError);
  });

  describe("⚠ FR-006 — never delivered against proof that failed to upload", () => {
    it("refuses a photo with no mediaKey", async () => {
      await expect(
        submitProof("d1", "drv1", "sub1", { method: "photo", changeId: change } as never),
      ).rejects.toMatchObject({ field: "mediaKey" });
      expect(recordProof).not.toHaveBeenCalled();
    });

    it("refuses a signature with no mediaKey", async () => {
      await expect(
        submitProof("d1", "drv1", "sub1", { method: "signature", changeId: change } as never),
      ).rejects.toMatchObject({ field: "mediaKey" });
    });

    it("treats a whitespace-only mediaKey as absent", async () => {
      // A required field satisfied by a space is not satisfied.
      await expect(
        submitProof("d1", "drv1", "sub1", { method: "photo", mediaKey: "   ", changeId: change } as never),
      ).rejects.toMatchObject({ field: "mediaKey" });
    });
  });

  describe("pilot fix 11 - the photo must be this drop's, and really stored", () => {
    const photo = (mediaKey: string) => submitProof("d1", "drv1", "sub1", { method: "photo", mediaKey, changeId: change } as never);

    it.each([
      ["another drop's slot", key("d2")],
      ["no drop at all", `proof/${TOKEN}.jpg`],
      ["another prefix", `catalog/d1/${TOKEN}.jpg`],
      ["a path trick", `proof/d1/../d2/${TOKEN}.jpg`],
      ["a name presign never makes", "proof/d1/1.jpg"],
      ["a file type presign never makes", key("d1", "gif")],
      ["any string", "k"],
    ])("refuses %s, before asking storage", async (_, mediaKey) => {
      await expect(photo(mediaKey)).rejects.toMatchObject({ field: "mediaKey" });
      expect(storedObject).not.toHaveBeenCalled();
      expect(recordProof).not.toHaveBeenCalled();
    });

    it("refuses a slot whose upload never landed", async () => {
      vi.mocked(storedObject).mockResolvedValueOnce(null);
      await expect(photo(key())).rejects.toMatchObject({ field: "mediaKey", detail: expect.stringContaining("Take it again") });
      expect(recordProof).not.toHaveBeenCalled();
    });

    it("refuses an empty file", async () => {
      vi.mocked(storedObject).mockResolvedValueOnce({ bytes: 0, contentType: "image/jpeg" });
      await expect(photo(key())).rejects.toMatchObject({ field: "mediaKey" });
      expect(recordProof).not.toHaveBeenCalled();
    });

    it("asks storage about exactly the key it was given, then records", async () => {
      await photo(key());
      expect(storedObject).toHaveBeenCalledWith(key(), { forbiddenMeansMissing: true });
      expect(recordProof).toHaveBeenCalledWith(expect.objectContaining({ mediaKey: key() }));
    });

    it("a storage outage is not 'no photo': it propagates, nothing recorded", async () => {
      vi.mocked(storedObject).mockRejectedValueOnce(Object.assign(new Error("slow down"), { name: "SlowDown" }));
      await expect(photo(key())).rejects.toThrow("slow down");
      expect(recordProof).not.toHaveBeenCalled();
    });
  });

  /** An unattended drop must carry a photograph. */
  it("REQUIRES a photo for a contactless delivery", async () => {
    await expect(
      submitProof("d1", "drv1", "sub1", { method: "contactless", changeId: change } as never),
    ).rejects.toMatchObject({ field: "mediaKey" });
  });

  it("accepts contactless WITH a photo", async () => {
    await submitProof("d1", "drv1", "sub1", {
      method: "contactless",
      mediaKey: key("d1", "png"),
      changeId: change,
    } as never);
    expect(recordProof).toHaveBeenCalledOnce();
  });

  it("requires a changeId, or a retry could apply twice", async () => {
    await expect(
      submitProof("d1", "drv1", "sub1", { method: "photo", mediaKey: "k" } as never),
    ).rejects.toMatchObject({ field: "changeId" });
  });

  it("passes the driver's own subject through for attribution (FR-029)", async () => {
    await submitProof("d1", "drv1", "sub-abc", ok);
    expect(recordProof).toHaveBeenCalledWith(expect.objectContaining({ driverSub: "sub-abc" }));
  });
});

describe("presignProof", () => {
  /** The Terraform lifecycle rule archives this exact prefix. */
  it("writes under the shared proof prefix, not a local literal", async () => {
    await presignProof("d1", "drv1", { contentType: "image/jpeg", fileSize: 1000, changeId: change });
    expect(presignUpload).toHaveBeenCalledWith(PROOF_MEDIA_PREFIX, "d1", "image/jpeg", 1000);
  });

  // No upload slot for a delivery that cannot have happened yet.
  it("refuses, and mints nothing, while the drop's round has not opened", async () => {
    const opensAt = new Date("2026-10-08T05:15:00Z");
    vi.mocked(query).mockResolvedValueOnce({ rows: [{ opens_at: opensAt, closed: true }], rowCount: 1 } as never);

    await expect(
      presignProof("d1", "drv1", { contentType: "image/jpeg", fileSize: 1000, changeId: change }),
    ).rejects.toMatchObject({ name: "RoundNotOpenError", opensAt: opensAt.toISOString() });
    expect(presignUpload).not.toHaveBeenCalled();
  });

  // Scoped to the caller, so another driver's drop reveals nothing.
  it("asks about the round only as this driver", async () => {
    await presignProof("d1", "drv1", { contentType: "image/jpeg", fileSize: 1000, changeId: change });
    expect(vi.mocked(query).mock.calls[0]![1]).toEqual(["d1", "drv1"]);
  });

  it("requires a changeId", async () => {
    await expect(
      presignProof("d1", "drv1", { contentType: "image/jpeg", fileSize: 1 } as never),
    ).rejects.toMatchObject({ field: "changeId" });
  });
});

describe("submitFailure — US2", () => {
  it("accepts every reason in the closed set", async () => {
    for (const reason of ["nobody_home", "wrong_address", "customer_refused", "access_blocked"]) {
      await submitFailure("d1", "drv1", { reason, changeId: change } as never);
    }
    expect(recordFailure).toHaveBeenCalledTimes(4);
  });

  it("refuses a reason outside the set", async () => {
    await expect(
      submitFailure("d1", "drv1", { reason: "raining", changeId: change } as never),
    ).rejects.toMatchObject({ field: "reason" });
  });

  it("⚠ FR-010 — refuses `other` with no note", async () => {
    await expect(
      submitFailure("d1", "drv1", { reason: "other", changeId: change } as never),
    ).rejects.toMatchObject({ field: "note" });
    expect(recordFailure).not.toHaveBeenCalled();
  });

  it("⚠ refuses `other` with a whitespace-only note", async () => {
    await expect(
      submitFailure("d1", "drv1", { reason: "other", note: "  ", changeId: change } as never),
    ).rejects.toMatchObject({ field: "note" });
  });

  it("accepts `other` with a real note", async () => {
    await submitFailure("d1", "drv1", {
      reason: "other",
      note: "gate locked",
      changeId: change,
    } as never);
    expect(recordFailure).toHaveBeenCalledOnce();
  });
});

describe("pilot fix 26 - evidence on a failed drop", () => {
  const fail = (extra: Record<string, unknown>) =>
    submitFailure("d1", "drv1", { reason: "nobody_home", changeId: change, ...extra } as never);

  it("records that the driver called, and a photo held to the proof rule", async () => {
    await fail({ calledCustomer: true, mediaKey: key() });
    expect(storedObject).toHaveBeenCalledWith(key(), { forbiddenMeansMissing: true });
    expect(recordFailure).toHaveBeenCalledWith(expect.objectContaining({ calledCustomer: true, mediaKey: key() }));
  });

  it("no evidence is fine: not called, no photo", async () => {
    await fail({});
    expect(recordFailure).toHaveBeenCalledWith(expect.objectContaining({ calledCustomer: false, mediaKey: null }));
    expect(storedObject).not.toHaveBeenCalled();
  });

  it("refuses another drop's photo, or one that never landed, and records nothing", async () => {
    await expect(fail({ mediaKey: key("d2") })).rejects.toMatchObject({ field: "mediaKey" });
    vi.mocked(storedObject).mockResolvedValueOnce(null);
    await expect(fail({ mediaKey: key() })).rejects.toMatchObject({ field: "mediaKey" });
    expect(recordFailure).not.toHaveBeenCalled();
  });
});
