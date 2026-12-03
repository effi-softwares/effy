// A category's picture (101, 127): a presigned upload under `categories/<id>/` and its public address, the same
// one shoppers are sent (the `categories/` prefix is public: media.tf, media-public.ts).
// 127: a picture is kept only if it is a PNG or WebP with a clear background, at least 512 px on its longer side - the app and
// the website draw it whole inside a well, so a photograph's square ground would show. Checked from the stored file's own
// bytes when staff save the key (the upload itself is a presigned PUT this service never sees); a refused file is deleted.
import {
  deleteMediaVersions,
  hasImageAlpha,
  isDimensionsBeyondBuffer,
  isMediaValidationError,
  isUnsupportedImage,
  presignUpload,
  publicImageUrl,
  readImageDimensions,
  readObjectPrefix,
} from "@effy/edge-shared";
import { RENDITION_WIDTHS } from "@effy/shared-types";
import { TaxonomyRefusal } from "@effy/edge-shared/catalog";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The smallest a category picture may be on its longer side: the browse tile's 640 px copy needs most of it. */
export const MIN_CATEGORY_PICTURE_SIDE = 512;

/** Enough of the file for its header: the size, and a PNG's `tRNS` chunk before the first `IDAT`. */
const HEADER_BYTES = 64 * 1024;

const PICTURE_TYPES = new Set(["image/png", "image/webp"]);

export function categoryImageUrl(imageKey: string | null): string | null {
  return imageKey ? publicImageUrl(imageKey) : null;
}

export async function categoryImageUpload(categoryId: string, contentType: unknown, fileSize: unknown): Promise<{ uploadUrl: string; imageKey: string }> {
  if (!UUID.test(categoryId)) throw new TaxonomyRefusal("not_found", "not_found", "category not found");
  const refused = () =>
    new TaxonomyRefusal("validation", "unsupported_media_type", "a PNG or WebP picture with a clear background, up to 10 MB", [
      { field: "contentType", message: "must be image/png or image/webp" },
    ]);
  if (typeof contentType !== "string" || !PICTURE_TYPES.has(contentType)) throw refused();
  try {
    const { uploadUrl, storageKey } = await presignUpload("categories", categoryId, contentType, fileSize);
    return { uploadUrl, imageKey: storageKey };
  } catch (e) {
    if (isMediaValidationError(e)) throw refused();
    throw e;
  }
}

/** What the check needs from storage; the service passes the real ones, tests their own. */
export interface PictureStore {
  read: (key: string, bytes: number) => Promise<Buffer>;
  remove: (key: string) => Promise<void>;
}

export const mediaStore: PictureStore = { read: readObjectPrefix, remove: deleteMediaVersions };

/**
 * Keeps an uploaded category picture or refuses it (and deletes the file, with any copy the media worker may already have
 * made at a standard width). `imageKey` must already be under the category's own folder (`updateCategory` holds that too).
 */
export async function checkCategoryPicture(categoryId: string, imageKey: string, store: PictureStore = mediaStore): Promise<void> {
  if (!imageKey.startsWith(`categories/${categoryId}/`) || imageKey.includes("..")) {
    throw new TaxonomyRefusal("validation", "invalid_image", "upload the picture for this category first", [
      { field: "imageKey", message: "upload the picture for this category first" },
    ]);
  }
  let bytes: Buffer;
  try {
    bytes = await store.read(imageKey, HEADER_BYTES);
  } catch (e) {
    const err = e as { name?: string; $metadata?: { httpStatusCode?: number } };
    // Without s3:ListBucket (this service has none) S3 answers a missing key with 403, not 404 (see `storedObject`).
    const status = err.$metadata?.httpStatusCode;
    if (err.name === "NoSuchKey" || err.name === "AccessDenied" || status === 404 || status === 403) {
      throw new TaxonomyRefusal("validation", "not_uploaded", "the picture hasn't finished uploading", [{ field: "imageKey", message: "not uploaded" }]);
    }
    throw e;
  }

  const refuse = async (code: string, message: string): Promise<never> => {
    const stem = imageKey.replace(/\.[^./]+$/, "");
    await Promise.all(
      [imageKey, ...RENDITION_WIDTHS.map((w) => `renditions/${stem}/w${w}.webp`)].map((k) => store.remove(k).catch(() => undefined)),
    );
    throw new TaxonomyRefusal("validation", code, message, [{ field: "imageKey", message }]);
  };

  try {
    const { width, height, format } = readImageDimensions(bytes);
    if (format === "jpeg" || !hasImageAlpha(bytes)) return refuse("picture_not_clear", "the picture has no clear background");
    if (Math.max(width, height) < MIN_CATEGORY_PICTURE_SIDE) {
      return refuse("picture_too_small", `the picture must be at least ${MIN_CATEGORY_PICTURE_SIDE} px on its longer side`);
    }
  } catch (e) {
    if (e instanceof TaxonomyRefusal) throw e;
    if (isUnsupportedImage(e) || isDimensionsBeyondBuffer(e)) return refuse("picture_unreadable", "the file isn't a picture that can be shown");
    throw e;
  }
}
