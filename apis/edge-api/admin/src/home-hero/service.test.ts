import { beforeEach, describe, expect, it, vi } from "vitest";

const repo = vi.hoisted(() => ({
  listSlides: vi.fn(async () => []),
  readSlide: vi.fn(),
  destinationExists: vi.fn(async () => true),
  insertSlide: vi.fn(async () => ID),
  updateSlide: vi.fn(async () => "done"),
  setHidden: vi.fn(async () => "done"),
  setPicture: vi.fn(),
  deleteSlide: vi.fn(),
  reorder: vi.fn(async () => "done"),
}));
const files = vi.hoisted(() => ({ deleted: [] as string[] }));
vi.mock("./repository", () => repo);
vi.mock("@effy/edge-shared/live", () => ({ announce: vi.fn() }));
vi.mock("@effy/edge-shared", () => ({
  emitMetric: vi.fn(),
  metricNamespace: () => "test",
  readObjectPrefix: vi.fn(),
  presignUpload: vi.fn(),
  isMediaValidationError: () => false,
  deleteMediaVersions: vi.fn(async (k: string) => void files.deleted.push(k)),
  query: vi.fn(async () => ({ rows: [{ widths: [160, 320] }] })),
  renditionWidthsSql: (k: string) => `widths(${k})`,
  MAX_VECTOR_FILE_SIZE: 1024 * 1024,
  hasImageAlpha: vi.fn(),
  readImageDimensions: vi.fn(),
  isUnsupportedImage: () => false,
  isDimensionsBeyondBuffer: () => false,
}));

const ID = "11111111-1111-4111-8111-111111111111";
const CAT = "22222222-2222-4222-8222-222222222222";
const { createSlide, deleteSlide, parseSlide, picture, reorder, updateSlide } = await import("./service");
const { checkSvg, inspect } = await import("./picture");
const shared = await import("@effy/edge-shared");

const base = { headline: "Fresh fruit, picked this morning", ground: "#047857" };

beforeEach(() => {
  vi.clearAllMocks();
  files.deleted.length = 0;
  repo.readSlide.mockResolvedValue({ id: ID, version: 2 });
});

describe("126 - a slide is saved only when it can be shown", () => {
  it("trims the words and upper-cases the colour", async () => {
    const w = await parseSlide({ ...base, eyebrow: "  This   week ", ground: "#04785a" });
    expect(w).toMatchObject({ eyebrow: "This week", headline: base.headline, ground: "#04785A", linkKind: null, button: null });
  });

  it("holds every limit, naming each field at once", async () => {
    await expect(parseSlide({ eyebrow: "x".repeat(25), headline: "x".repeat(41), supporting: "x".repeat(81), ground: "#047857" })).rejects.toMatchObject({
      status: 422,
      code: "validation_failed",
      fields: [
        { field: "eyebrow", message: "at most 24 characters" },
        { field: "headline", message: "at most 40 characters" },
        { field: "supporting", message: "at most 80 characters" },
      ],
    });
    await expect(parseSlide({ ground: "#047857" })).rejects.toMatchObject({ fields: [{ field: "headline", message: "required" }] });
  });

  it("⚠ refuses a colour neither white nor dark words read on, saying the best ratio", async () => {
    await expect(parseSlide({ ...base, ground: "#777777" })).rejects.toMatchObject({ status: 422, code: "colour_unreadable", fields: [{ field: "ground" }] });
    expect(repo.insertSlide).not.toHaveBeenCalled();
  });

  it("a destination needs a button, and a button needs a destination", async () => {
    await expect(parseSlide({ ...base, link: { kind: "sale" } })).rejects.toMatchObject({ fields: [{ field: "button" }] });
    await expect(parseSlide({ ...base, button: "Shop now" })).rejects.toMatchObject({ fields: [{ field: "button" }] });
    expect(await parseSlide({ ...base, button: "Shop now", link: { kind: "sale" } })).toMatchObject({ linkKind: "sale", button: "Shop now" });
  });

  it("search words are optional; an aisle, product or promotion must exist", async () => {
    expect(await parseSlide({ ...base, button: "Search", link: { kind: "search", query: " mango " } })).toMatchObject({ linkQuery: "mango" });
    expect(await parseSlide({ ...base, button: "Search", link: { kind: "search" } })).toMatchObject({ linkKind: "search", linkQuery: null });
    repo.destinationExists.mockResolvedValueOnce(false);
    await expect(parseSlide({ ...base, button: "Shop", link: { kind: "category", categoryId: CAT } })).rejects.toMatchObject({ fields: [{ field: "link.categoryId", message: "not found" }] });
    await expect(parseSlide({ ...base, button: "Shop", link: { kind: "product" } })).rejects.toMatchObject({ fields: [{ field: "link.productId" }] });
    expect(await parseSlide({ ...base, button: "Shop", link: { kind: "category", categoryId: CAT } })).toMatchObject({ linkCategoryId: CAT, linkProductId: null });
  });

  it("an end must follow the start", async () => {
    await expect(parseSlide({ ...base, startsAt: "2026-12-10T00:00:00Z", endsAt: "2026-12-09T00:00:00Z" })).rejects.toMatchObject({ fields: [{ field: "endsAt" }] });
  });

  it("creates and announces", async () => {
    await createSlide(base, "staff");
    expect(repo.insertSlide).toHaveBeenCalledWith(expect.objectContaining({ headline: base.headline }), "staff");
  });

  it("⚠ an edit from an older version is refused (slide_changed)", async () => {
    repo.updateSlide.mockResolvedValueOnce("stale");
    await expect(updateSlide(ID, { ...base, version: 1 }, "s")).rejects.toMatchObject({ status: 409, code: "slide_changed" });
    await expect(updateSlide(ID, base, "s")).rejects.toMatchObject({ fields: [{ field: "version" }] });
  });

  it("a reorder must name every slide (order_changed otherwise)", async () => {
    repo.reorder.mockResolvedValueOnce("order_changed");
    await expect(reorder({ ids: [ID] }, "s")).rejects.toMatchObject({ status: 409, code: "order_changed" });
    await expect(reorder({ ids: ["x"] }, "s")).rejects.toMatchObject({ status: 422 });
  });

  it("deleting a slide deletes its picture and every copy", async () => {
    repo.deleteSlide.mockResolvedValueOnce({ outcome: "done", picture: `promotions/home-hero-${ID}/a.png` });
    await deleteSlide(ID, 2, "s");
    expect(files.deleted).toEqual([`promotions/home-hero-${ID}/a.png`, `renditions/promotions/home-hero-${ID}/a/w160.webp`, `renditions/promotions/home-hero-${ID}/a/w320.webp`]);
  });
});

describe("126 - a picture has a clear background", () => {
  const key = `promotions/home-hero-${ID}/p.png`;
  const read = async () => Buffer.alloc(10);

  it("keeps a transparent PNG at least 800 px on its longer side", async () => {
    vi.mocked(shared.readImageDimensions).mockReturnValue({ width: 1000, height: 600, format: "png" });
    vi.mocked(shared.hasImageAlpha).mockReturnValue(true);
    expect(await inspect(ID, key, read)).toEqual({ key, kind: "raster", width: 1000, height: 600 });
  });

  it("refuses (and deletes) an opaque, small or JPEG picture", async () => {
    vi.mocked(shared.readImageDimensions).mockReturnValue({ width: 1000, height: 600, format: "png" });
    vi.mocked(shared.hasImageAlpha).mockReturnValue(false);
    await expect(inspect(ID, key, read)).rejects.toMatchObject({ code: "picture_refused", message: expect.stringContaining("clear background") });
    vi.mocked(shared.hasImageAlpha).mockReturnValue(true);
    vi.mocked(shared.readImageDimensions).mockReturnValue({ width: 700, height: 400, format: "webp" });
    await expect(inspect(ID, key, read)).rejects.toMatchObject({ code: "picture_refused", message: expect.stringContaining("800") });
    vi.mocked(shared.readImageDimensions).mockReturnValue({ width: 1600, height: 900, format: "jpeg" });
    await expect(inspect(ID, key, read)).rejects.toMatchObject({ code: "picture_refused" });
    expect(files.deleted).toEqual([key, key, key]);
  });

  it("only from the slide's own folder", async () => {
    await expect(inspect(ID, "promotions/other/p.png", read)).rejects.toMatchObject({ code: "validation_failed" });
    await expect(inspect(ID, `promotions/home-hero-${ID}/../x.png`, read)).rejects.toMatchObject({ code: "validation_failed" });
  });

  it("a stale confirm deletes the new upload and keeps the old picture", async () => {
    vi.mocked(shared.readImageDimensions).mockReturnValue({ width: 1000, height: 1000, format: "png" });
    vi.mocked(shared.hasImageAlpha).mockReturnValue(true);
    vi.mocked(shared.readObjectPrefix).mockResolvedValue(Buffer.alloc(10));
    repo.setPicture.mockResolvedValueOnce({ outcome: "stale" });
    await expect(picture(ID, { step: "confirm", storageKey: key, version: 1 }, "s")).rejects.toMatchObject({ code: "slide_changed" });
    expect(files.deleted[0]).toBe(key);
  });
});

describe("126 - an SVG is kept only when it is a plain drawing", () => {
  const svg = (inner: string, attrs = 'viewBox="0 0 400 300"') => `<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" ${attrs}>${inner}</svg>`;

  it("takes its size from the viewBox, else width and height", () => {
    expect(checkSvg(svg('<circle r="4" fill="url(#g)"/><use href="#a"/>'))).toEqual({ width: 400, height: 300 });
    expect(checkSvg(svg("<rect/>", 'width="120px" height="80"'))).toEqual({ width: 120, height: 80 });
    expect(checkSvg(svg("<rect/>", ""))).toMatchObject({ refused: expect.stringContaining("no size") });
  });

  it.each([
    ["a script", "<script>alert(1)</script>"],
    ["foreign HTML", "<foreignObject><div/></foreignObject>"],
    ["an event handler", '<rect onload="x()"/>'],
    ["a link to another file", '<image href="https://example.com/a.png"/>'],
    ["an xlink to another file", '<image xlink:href="data:image/png;base64,AAAA"/>'],
    ["a url() to another file", '<rect style="fill:url(https://x/y)"/>'],
    ["an import", "<style>@import 'x.css';</style>"],
  ])("refuses %s", (_name, inner) => {
    expect(checkSvg(svg(inner))).toMatchObject({ refused: expect.stringContaining("scripts or links") });
  });

  it("refuses a DOCTYPE and anything that isn't an SVG", () => {
    expect(checkSvg('<!DOCTYPE svg [<!ENTITY x "y">]><svg viewBox="0 0 1 1"></svg>')).toMatchObject({ refused: expect.any(String) });
    expect(checkSvg("<html></html>")).toMatchObject({ refused: "That file isn't an SVG drawing." });
  });
});
