import { GetObjectCommand, NoSuchKey, PutObjectCommand } from "@aws-sdk/client-s3";
import sharp from "sharp";
import { describe, expect, it } from "vitest";

import type { RenditionFailure, RenditionRepository } from "./repository";
import { render } from "./service";

/** An in-memory bucket and a recording repository. */
function harness(objects: Record<string, Buffer>) {
  const written = new Map<string, { body: Buffer; type?: string }>();
  const rows: { key: string; status: "ready" | "failed"; widths?: readonly number[]; failure?: RenditionFailure; w?: number | null; h?: number | null; emailCopy?: boolean }[] = [];
  const s3 = {
    send: async (cmd: unknown) => {
      if (cmd instanceof GetObjectCommand) {
        const body = objects[cmd.input.Key!];
        if (!body) throw new NoSuchKey({ message: "gone", $metadata: {} });
        return { Body: { transformToByteArray: async () => new Uint8Array(body) } };
      }
      if (cmd instanceof PutObjectCommand) {
        written.set(cmd.input.Key!, { body: cmd.input.Body as Buffer, type: cmd.input.ContentType });
        return {};
      }
      throw new Error("unexpected command");
    },
  };
  const repo: RenditionRepository = {
    recordReady: async (key, widths, w, h, emailCopy) => void rows.push({ key, status: "ready", widths, w, h, ...(emailCopy ? { emailCopy } : {}) }),
    recordFailed: async (key, failure, w, h) => void rows.push({ key, status: "failed", failure, w, h }),
  };
  return { deps: { s3: s3 as never, bucket: "b", repo }, written, rows };
}

const image = (width: number, height: number, channels: 3 | 4 = 3) =>
  sharp({ create: { width, height, channels, background: channels === 4 ? { r: 0, g: 0, b: 0, alpha: 0.5 } : "#3366cc" } });

describe("render (086 contracts/rendition-worker.md)", () => {
  it("a 2000 px photo gets the four standard copies, as WebP, under renditions/", async () => {
    const h = harness({ "products/o/a.jpg": await image(2000, 1500).jpeg().toBuffer() });
    expect(await render("products/o/a.jpg", h.deps)).toEqual({ kind: "ready", widths: [160, 320, 640, 1280] });
    expect([...h.written.keys()].filter((k) => k.endsWith(".webp"))).toEqual([160, 320, 640, 1280].map((w) => `renditions/products/o/a/w${w}.webp`));
    const w320 = await sharp(h.written.get("renditions/products/o/a/w320.webp")!.body).metadata();
    expect([w320.format, w320.width, w320.height]).toEqual(["webp", 320, 240]);
    expect(h.written.get("renditions/products/o/a/w320.webp")!.type).toBe("image/webp");
    expect(h.rows).toEqual([{ key: "products/o/a.jpg", status: "ready", widths: [160, 320, 640, 1280], w: 2000, h: 1500, emailCopy: true }]);
  });

  it("writes the two email JPEGs: a 160 x 160 thumb on white and a wide copy never enlarged", async () => {
    const h = harness({ "promotions/messages-1/p.png": await image(500, 250, 4).png().toBuffer() });
    await render("promotions/messages-1/p.png", h.deps);
    const thumb = h.written.get("renditions/promotions/messages-1/p/email-thumb.jpg")!;
    const wide = h.written.get("renditions/promotions/messages-1/p/email-wide.jpg")!;
    expect([thumb.type, wide.type]).toEqual(["image/jpeg", "image/jpeg"]);
    const t = await sharp(thumb.body).metadata();
    expect([t.format, t.width, t.height, t.hasAlpha]).toEqual(["jpeg", 160, 160, false]);
    const w = await sharp(wide.body).metadata();
    expect([w.format, w.width, w.height]).toEqual(["jpeg", 500, 250]);
    expect(h.rows[0]).toMatchObject({ status: "ready", emailCopy: true });
  });

  it("a 1000 px photo's largest copy is the photo's own width - never an enlarged 640", async () => {
    const h = harness({ "products/o/b.jpg": await image(1000, 1000).jpeg().toBuffer() });
    expect(await render("products/o/b.jpg", h.deps)).toEqual({ kind: "ready", widths: [160, 320, 640, 1000] });
  });

  it("a 500 px PNG with transparency keeps its alpha", async () => {
    const h = harness({ "promotions/p/c.png": await image(500, 250, 4).png().toBuffer() });
    expect(await render("promotions/p/c.png", h.deps)).toEqual({ kind: "ready", widths: [160, 320, 500] });
    expect((await sharp(h.written.get("renditions/promotions/p/c/w160.webp")!.body).metadata()).hasAlpha).toBe(true);
  });

  it("a 100 px picture gets one copy, at its own width", async () => {
    const h = harness({ "products/o/d.jpg": await image(100, 100).jpeg().toBuffer() });
    expect(await render("products/o/d.jpg", h.deps)).toEqual({ kind: "ready", widths: [100] });
  });

  it("an animated picture gets no copies - the original is served, uncut", async () => {
    const frames = await Promise.all([image(400, 400).png().toBuffer(), image(400, 400, 4).png().toBuffer()]);
    const animated = await sharp(frames, { join: { animated: true } }).webp().toBuffer();
    expect((await sharp(animated).metadata()).pages).toBe(2);
    const h = harness({ "products/o/e.webp": animated });
    expect(await render("products/o/e.webp", h.deps)).toEqual({ kind: "ready", widths: [] });
    expect(h.written.size).toBe(0);
  });

  it("garbage bytes are recorded as corrupt, not thrown", async () => {
    const h = harness({ "products/o/f.jpg": Buffer.from("not a picture at all") });
    expect(await render("products/o/f.jpg", h.deps)).toEqual({ kind: "failed", failure: "corrupt" });
    expect(h.rows[0]).toMatchObject({ status: "failed", failure: "corrupt" });
  });

  it("a Home hero drawing (SVG) gets every standard copy, drawn at each width, transparent (126)", async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 32" width="64" height="32"><circle cx="16" cy="16" r="14" fill="#f59e0b"/></svg>');
    const h = harness({ "promotions/home-hero-s1/a.svg": svg });
    expect(await render("promotions/home-hero-s1/a.svg", h.deps)).toEqual({ kind: "ready", widths: [160, 320, 640, 1280] });
    const big = await sharp(h.written.get("renditions/promotions/home-hero-s1/a/w1280.webp")!.body).metadata();
    expect([big.format, big.width, big.height, big.hasAlpha]).toEqual(["webp", 1280, 640, true]);
    expect(h.rows).toEqual([{ key: "promotions/home-hero-s1/a.svg", status: "ready", widths: [160, 320, 640, 1280], w: 1280, h: 640 }]);
  });

  it("an SVG anywhere but a Home hero slide is unsupported", async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64"/></svg>');
    const h = harness({ "promotions/p/a.svg": svg });
    expect(await render("promotions/p/a.svg", h.deps)).toEqual({ kind: "failed", failure: "unsupported" });
    expect(h.written.size).toBe(0);
  });

  it("a format outside JPEG/PNG/WebP is unsupported", async () => {
    const h = harness({ "products/o/g.jpg": await image(300, 300).gif().toBuffer() });
    expect(await render("products/o/g.jpg", h.deps)).toEqual({ kind: "failed", failure: "unsupported" });
  });

  it.each(["courier-label/p/x.pdf", "proof/d/x.jpg", "renditions/products/o/a/w160.webp"])(
    "refuses %s - no read, no write, no row",
    async (key) => {
      const h = harness({ [key]: await image(400, 400).jpeg().toBuffer() });
      expect(await render(key, h.deps)).toEqual({ kind: "refused" });
      expect(h.written.size + h.rows.length).toBe(0);
    },
  );

  it("a picture deleted since its upload leaves no row", async () => {
    const h = harness({});
    expect(await render("products/o/gone.jpg", h.deps)).toEqual({ kind: "gone" });
    expect(h.rows).toEqual([]);
  });

  it("measures a sideways phone photo as it is seen (EXIF orientation)", async () => {
    const sideways = await image(800, 400).jpeg().withMetadata({ orientation: 6 }).toBuffer();
    const h = harness({ "products/o/h.jpg": sideways });
    expect(await render("products/o/h.jpg", h.deps)).toEqual({ kind: "ready", widths: [160, 320, 400] });
    const w160 = await sharp(h.written.get("renditions/products/o/h/w160.webp")!.body).metadata();
    expect([w160.width, w160.height]).toEqual([160, 320]);
    expect(h.rows[0]).toMatchObject({ w: 400, h: 800 });
  });

  it("a platform fault is thrown so the queue retries it", async () => {
    const h = harness({});
    const failing = { ...h.deps, s3: { send: async () => { throw Object.assign(new Error("throttled"), { name: "SlowDown" }); } } as never };
    await expect(render("products/o/a.jpg", failing)).rejects.toThrow("throttled");
  });
});
