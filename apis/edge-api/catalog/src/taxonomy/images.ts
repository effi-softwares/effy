// A category's picture (101): a presigned upload under `categories/<id>/` and its public address, the same
// one shoppers are sent (the `categories/` prefix is public: media.tf, media-public.ts).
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
import { TaxonomyRefusal } from "@effy/edge-shared/catalog";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const MIN_CATEGORY_PICTURE_SIDE = 512;

/** Enough of the file for its size and a PNG's `tRNS` chunk. */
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

export interface PictureStore {
  read: (key: string, bytes: number) => Promise<Buffer>;
  remove: (key: string) => Promise<void>;
}

/**
 * 127: keeps an uploaded picture only if it is a PNG or WebP with transparency, at least 512 px on its longer side (the app and
 * the website draw it whole in a well); otherwise deletes the file and refuses. Read from the stored file: the upload is a
 * presigned PUT this service never sees.
 */
export async function checkCategoryPicture(
  categoryId: string,
  imageKey: string,
  store: PictureStore = { read: readObjectPrefix, remove: deleteMediaVersions },
): Promise<void> {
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
    await store.remove(imageKey).catch(() => undefined);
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
