import { DeleteObjectsCommand, ListObjectVersionsCommand } from "@aws-sdk/client-s3";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { deleteMediaVersions } from "./media";

const KEY = "proof/d1/abc.jpg";
const run = (pages: object[], del: object = {}) => {
  const sent: object[] = [];
  let i = 0;
  const s3 = {
    send: vi.fn(async (cmd: object) => {
      sent.push(cmd);
      if (cmd instanceof ListObjectVersionsCommand) return pages[i++] ?? {};
      return del;
    }),
  };
  return { s3: s3 as never, sent };
};
const deleted = (sent: object[]) =>
  sent.filter((c): c is DeleteObjectsCommand => c instanceof DeleteObjectsCommand).flatMap((c) => c.input.Delete!.Objects!.map((o) => o.VersionId));

describe("122: deleting a stored file for good", () => {
  beforeEach(() => vi.stubEnv("S3_MEDIA_BUCKET", "media"));

  it("removes every version and delete marker of exactly that key, across pages", async () => {
    const { s3, sent } = run([
      {
        Versions: [{ Key: KEY, VersionId: "v1" }, { Key: `${KEY}.copy`, VersionId: "other" }],
        DeleteMarkers: [{ Key: KEY, VersionId: "m1" }],
        IsTruncated: true, NextKeyMarker: KEY, NextVersionIdMarker: "v1",
      },
      { Versions: [{ Key: KEY, VersionId: "v2" }], IsTruncated: false },
    ]);
    await deleteMediaVersions(KEY, s3);
    expect(deleted(sent)).toEqual(["v1", "m1", "v2"]);
  });

  it("a key already gone is done", async () => {
    const { s3, sent } = run([{}]);
    await deleteMediaVersions(KEY, s3);
    expect(deleted(sent)).toEqual([]);
  });

  it("a version that could not be deleted is a failure, so the next run tries again", async () => {
    const { s3 } = run([{ Versions: [{ Key: KEY, VersionId: "v1" }] }], { Errors: [{ Key: KEY, Code: "AccessDenied" }] });
    await expect(deleteMediaVersions(KEY, s3)).rejects.toThrow("1 version(s)");
  });

  it("never deletes on an empty key (it would match the whole bucket)", async () => {
    const { s3, sent } = run([]);
    await expect(deleteMediaVersions("", s3)).rejects.toThrow();
    expect(sent).toEqual([]);
  });
});
