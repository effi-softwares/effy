import { GetObjectCommand, NoSuchKey, PutObjectCommand } from "@aws-sdk/client-s3";
import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";

vi.mock("@effy/edge-shared", async (orig) => ({ ...(await orig<typeof import("@effy/edge-shared")>()), logger: { info: vi.fn(), warn: vi.fn() } }));

import { backfill } from "./email-copies";

describe("the email-copy backfill", () => {
  it("renders what exists, removes the row of a deleted picture, and carries on past one that throws", async () => {
    const photo = await sharp({ create: { width: 400, height: 400, channels: 3, background: "#3366cc" } }).jpeg().toBuffer();
    const s3 = {
      send: async (cmd: unknown) => {
        if (cmd instanceof GetObjectCommand) {
          if (cmd.input.Key === "products/o/ok.jpg") return { Body: { transformToByteArray: async () => new Uint8Array(photo) } };
          if (cmd.input.Key === "products/o/gone.jpg") throw new NoSuchKey({ message: "gone", $metadata: {} });
          throw Object.assign(new Error("denied"), { name: "AccessDenied", $metadata: {} });
        }
        if (cmd instanceof PutObjectCommand) return {};
        throw new Error("unexpected");
      },
    };
    const repo = { recordReady: vi.fn(), recordFailed: vi.fn() };
    const forget = vi.fn();
    const keys = ["products/o/gone.jpg", "products/o/denied.jpg", "products/o/ok.jpg"];
    const out = await backfill(100, { s3: s3 as never, bucket: "b", repo }, { pending: async () => keys, forget });
    expect(out).toEqual({ rendered: 1, gone: 1, failed: 0, errors: ["products/o/denied.jpg"], done: false });
    expect(forget).toHaveBeenCalledWith("products/o/gone.jpg");
    expect(repo.recordReady).toHaveBeenCalledWith("products/o/ok.jpg", expect.any(Array), 400, 400, true);
  });

  it("is done when it saw fewer than it asked for and nothing threw", async () => {
    const out = await backfill(100, { s3: { send: vi.fn() } as never, bucket: "b", repo: { recordReady: vi.fn(), recordFailed: vi.fn() } }, { pending: async () => [], forget: vi.fn() });
    expect(out.done).toBe(true);
  });
});
