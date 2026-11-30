import { HeadObjectCommand } from "@aws-sdk/client-s3";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { storedObject } from "./media";
import { isProofKeyFor } from "./proof-prefix";

const KEY = "proof/d1/0123456789abcdef0123456789abcdef.jpg";
const s3Error = (name: string, status: number) => Object.assign(new Error(name), { name, $metadata: { httpStatusCode: status } });
const fake = (answer: () => unknown) => ({ send: vi.fn(async () => answer()) }) as never;

describe("storedObject - did a presigned PUT really land? (pilot fix 11)", () => {
  beforeEach(() => vi.stubEnv("S3_MEDIA_BUCKET", "media"));

  it("answers the size and type of what is there, asking about exactly that key", async () => {
    const s3 = { send: vi.fn(async (_cmd: unknown) => ({ ContentLength: 2048, ContentType: "image/jpeg" })) };
    expect(await storedObject(KEY, {}, s3 as never)).toEqual({ bytes: 2048, contentType: "image/jpeg" });
    const cmd = s3.send.mock.calls[0]![0] as HeadObjectCommand;
    expect(cmd).toBeInstanceOf(HeadObjectCommand);
    expect(cmd.input).toEqual({ Bucket: "media", Key: KEY });
  });

  it("a 404 is no file", async () => {
    expect(await storedObject(KEY, {}, fake(() => { throw s3Error("NotFound", 404); }))).toBeNull();
  });

  it("a 403 is thrown - unless the caller says it cannot list the bucket", async () => {
    const denied = () => { throw s3Error("Forbidden", 403); };
    await expect(storedObject(KEY, {}, fake(denied))).rejects.toThrow("Forbidden");
    expect(await storedObject(KEY, { forbiddenMeansMissing: true }, fake(denied))).toBeNull();
  });

  it("any other fault is thrown, whatever the caller says", async () => {
    await expect(storedObject(KEY, { forbiddenMeansMissing: true }, fake(() => { throw s3Error("SlowDown", 503); }))).rejects.toThrow("SlowDown");
  });
});

describe("isProofKeyFor - only the slot presign made for this drop", () => {
  it("accepts each type presign makes", () => {
    for (const ext of ["jpg", "png", "webp"]) expect(isProofKeyFor("d1", KEY.replace(".jpg", `.${ext}`))).toBe(true);
  });

  it.each([
    ["another drop", "proof/d2/0123456789abcdef0123456789abcdef.jpg"],
    ["a drop whose id starts the same", "proof/d10/0123456789abcdef0123456789abcdef.jpg"],
    ["a deeper path", "proof/d1/x/0123456789abcdef0123456789abcdef.jpg"],
    ["a climb out", "proof/d1/../d2/0123456789abcdef0123456789abcdef.jpg"],
    ["a short token", "proof/d1/abc.jpg"],
    ["capitals", "proof/d1/0123456789ABCDEF0123456789ABCDEF.jpg"],
    ["another type", "proof/d1/0123456789abcdef0123456789abcdef.pdf"],
    ["another prefix", "catalog/d1/0123456789abcdef0123456789abcdef.jpg"],
  ])("refuses %s", (_, key) => {
    expect(isProofKeyFor("d1", key)).toBe(false);
  });
});
