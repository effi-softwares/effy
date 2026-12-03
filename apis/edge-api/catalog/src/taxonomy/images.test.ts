import { describe, expect, it, vi } from "vitest";

vi.mock("@effy/edge-shared", async (actual) => ({ ...(await actual<typeof import("@effy/edge-shared")>()), presignUpload: vi.fn(async () => ({ uploadUrl: "u", storageKey: "categories/x/a.png" })) }));

import { categoryImageUpload, checkCategoryPicture, type PictureStore } from "./images";

const ID = "9be3a764-f71f-42bc-9ea7-a37443d0463a";
const KEY = `categories/${ID}/abc.png`;

/** A PNG's first bytes: the signature and an IHDR (CRC not checked by the header reader). Colour type 6 = RGBA, 2 = RGB. */
function png(width: number, height: number, colourType: number): Buffer {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write("IHDR", 12, "ascii");
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  b[24] = 8;
  b[25] = colourType;
  return b;
}

function store(bytes: Buffer | Error): PictureStore & { removed: string[] } {
  const removed: string[] = [];
  return {
    removed,
    read: async () => {
      if (bytes instanceof Error) throw bytes;
      return bytes;
    },
    remove: async (k) => void removed.push(k),
  };
}

describe("127 - a category picture has a clear background", () => {
  it("keeps a transparent PNG at least 512 px on its longer side", async () => {
    const s = store(png(1024, 1024, 6));
    await expect(checkCategoryPicture(ID, KEY, s)).resolves.toBeUndefined();
    await expect(checkCategoryPicture(ID, KEY, store(png(512, 300, 6)))).resolves.toBeUndefined();
    expect(s.removed).toEqual([]);
  });

  it("refuses an opaque picture and deletes it with its copies", async () => {
    const s = store(png(1024, 1024, 2));
    await expect(checkCategoryPicture(ID, KEY, s)).rejects.toMatchObject({ code: "picture_not_clear", kind: "validation" });
    expect(s.removed).toEqual([
      KEY,
      `renditions/categories/${ID}/abc/w160.webp`,
      `renditions/categories/${ID}/abc/w320.webp`,
      `renditions/categories/${ID}/abc/w640.webp`,
      `renditions/categories/${ID}/abc/w1280.webp`,
    ]);
  });

  it("refuses a small picture", async () => {
    const s = store(png(400, 400, 6));
    await expect(checkCategoryPicture(ID, KEY, s)).rejects.toMatchObject({ code: "picture_too_small" });
    expect(s.removed[0]).toBe(KEY);
  });

  it("refuses a file that is not a picture", async () => {
    await expect(checkCategoryPicture(ID, KEY, store(Buffer.from("hello, this is not a picture at all")))).rejects.toMatchObject({ code: "picture_unreadable" });
  });

  it("says a missing file has not been uploaded (S3 answers 403 without list access)", async () => {
    const missing = Object.assign(new Error("denied"), { name: "AccessDenied", $metadata: { httpStatusCode: 403 } });
    await expect(checkCategoryPicture(ID, KEY, store(missing))).rejects.toMatchObject({ code: "not_uploaded" });
  });

  it("only from the category's own folder", async () => {
    await expect(checkCategoryPicture(ID, "categories/other/a.png", store(png(1024, 1024, 6)))).rejects.toMatchObject({ code: "invalid_image" });
    await expect(checkCategoryPicture(ID, `categories/${ID}/../x.png`, store(png(1024, 1024, 6)))).rejects.toMatchObject({ code: "invalid_image" });
  });

  it("the upload is PNG or WebP only", async () => {
    await expect(categoryImageUpload(ID, "image/jpeg", 1000)).rejects.toMatchObject({ code: "unsupported_media_type" });
    await expect(categoryImageUpload(ID, "image/png", 1000)).resolves.toEqual({ uploadUrl: "u", imageKey: "categories/x/a.png" });
  });
});
