import { GetObjectCommand, NoSuchKey, PutObjectCommand, type S3Client } from "@aws-sdk/client-s3";
import sharp from "sharp";

import type { RenditionFailure, RenditionRepository } from "./repository";
import { emailCopyKey, isOriginalKey, renditionKey, widthsFor } from "./widths";

/** Larger pictures are refused, not decoded (decompression bombs). */
export const MAX_INPUT_PIXELS = 50_000_000;
const ACCEPTED_FORMATS = new Set(["jpeg", "png", "webp"]);
/** A vector drawing is taken only for a Home hero slide (126): its upload is the only one allowed to be one, and clients receive
 * only these copies of it, never the drawing. */
const VECTOR_KEY = /^promotions\/home-hero-[^/]+\//;
/** The density a drawing is rendered at is chosen per copy; this caps it (a tiny viewBox asked for 1280 px wide). */
const MAX_VECTOR_DENSITY = 2400;
const WEBP = { quality: 78, effort: 4 } as const;
/** The email copies: JPEG, every transparent pixel on white (a mail program shows the page behind as black or white). */
const JPEG = { quality: 82, mozjpeg: true } as const;
const EMAIL_THUMB = 160;
const EMAIL_WIDE = 1072;

export type RenderOutcome =
  | { kind: "ready"; widths: number[] }
  | { kind: "failed"; failure: RenditionFailure }
  | { kind: "refused" }
  | { kind: "gone" };

export interface RenderDeps {
  s3: Pick<S3Client, "send">;
  bucket: string;
  repo: RenditionRepository;
}

/**
 * A picture that cannot be resized is recorded and returned, not thrown: retrying a corrupt file
 * changes nothing, and `RenditionFailed` alarms. Platform faults are thrown so the queue retries.
 */
export async function render(key: string, deps: RenderDeps): Promise<RenderOutcome> {
  if (!isOriginalKey(key)) return { kind: "refused" };

  let original: Buffer;
  try {
    const res = await deps.s3.send(new GetObjectCommand({ Bucket: deps.bucket, Key: key }));
    original = Buffer.from((await res.Body?.transformToByteArray()) ?? []);
  } catch (err) {
    if (err instanceof NoSuchKey || (err as { name?: string }).name === "NoSuchKey") return { kind: "gone" };
    throw err;
  }

  let meta: sharp.Metadata;
  try {
    meta = await sharp(original, { limitInputPixels: MAX_INPUT_PIXELS }).metadata();
  } catch (err) {
    const failure: RenditionFailure = /pixel limit/i.test(String((err as Error).message)) ? "too_large" : "corrupt";
    await deps.repo.recordFailed(key, failure);
    return { kind: "failed", failure };
  }

  if (meta.format === "svg") {
    if (!VECTOR_KEY.test(key)) {
      await deps.repo.recordFailed(key, "unsupported", meta.width ?? null, meta.height ?? null);
      return { kind: "failed", failure: "unsupported" };
    }
    return renderVector(key, original, meta, deps);
  }

  if (!meta.format || !ACCEPTED_FORMATS.has(meta.format)) {
    await deps.repo.recordFailed(key, "unsupported", meta.width ?? null, meta.height ?? null);
    return { kind: "failed", failure: "unsupported" };
  }
  if ((meta.width ?? 0) * (meta.height ?? 0) > MAX_INPUT_PIXELS) {
    await deps.repo.recordFailed(key, "too_large", meta.width ?? null, meta.height ?? null);
    return { kind: "failed", failure: "too_large" };
  }

  // Exif orientation 5–8 swaps the axes: the width a viewer sees is the stored height.
  const rotated = (meta.orientation ?? 1) >= 5;
  const width = (rotated ? meta.height : meta.width) ?? 0;
  const height = (rotated ? meta.width : meta.height) ?? 0;

  // An animation would be cut to its first frame, so the original is served instead.
  if ((meta.pages ?? 1) > 1) {
    await deps.repo.recordReady(key, [], width, height);
    return { kind: "ready", widths: [] };
  }

  const widths = widthsFor(width);
  try {
    await writeEmailCopies(key, original, width, deps);
    for (const w of widths) {
      const body = await sharp(original, { limitInputPixels: MAX_INPUT_PIXELS })
        .rotate()
        .resize({ width: w, withoutEnlargement: true })
        .webp(WEBP)
        .toBuffer();
      await deps.s3.send(
        new PutObjectCommand({ Bucket: deps.bucket, Key: renditionKey(key, w), Body: body, ContentType: "image/webp" }),
      );
    }
  } catch (err) {
    // A decode failure part-way through is the picture's fault; an S3 failure is ours.
    if ((err as { $metadata?: unknown }).$metadata) throw err;
    await deps.repo.recordFailed(key, "corrupt", width, height);
    return { kind: "failed", failure: "corrupt" };
  }

  await deps.repo.recordReady(key, widths, width, height, true);
  return { kind: "ready", widths };
}

/**
 * The two JPEGs an email may name (`emailPictureUrl`): `email-thumb.jpg`, the whole picture inside 160 x 160 on white, and
 * `email-wide.jpg`, up to 1072 px wide (never enlarged).
 */
async function writeEmailCopies(key: string, original: Buffer, width: number, deps: RenderDeps): Promise<void> {
  const base = () => sharp(original, { limitInputPixels: MAX_INPUT_PIXELS }).rotate().flatten({ background: "#ffffff" });
  const thumb = await base()
    .resize({ width: EMAIL_THUMB, height: EMAIL_THUMB, fit: "contain", background: "#ffffff" })
    .jpeg(JPEG)
    .toBuffer();
  const wide = await base()
    .resize({ width: Math.min(EMAIL_WIDE, width), withoutEnlargement: true })
    .jpeg(JPEG)
    .toBuffer();
  for (const [kind, body] of [["thumb", thumb], ["wide", wide]] as const) {
    await deps.s3.send(new PutObjectCommand({ Bucket: deps.bucket, Key: emailCopyKey(key, kind), Body: body, ContentType: "image/jpeg" }));
  }
}

/**
 * A vector drawing: every standard width (a drawing has no pixel width to stay under), each rendered at the density that draws it
 * sharp at that width rather than scaled up from a small bitmap, transparency kept. The size recorded is the largest copy's.
 */
async function renderVector(key: string, original: Buffer, meta: sharp.Metadata, deps: RenderDeps): Promise<RenderOutcome> {
  const intrinsic = meta.width ?? 0;
  const intrinsicHeight = meta.height ?? 0;
  if (intrinsic < 1 || intrinsicHeight < 1) {
    await deps.repo.recordFailed(key, "corrupt", null, null);
    return { kind: "failed", failure: "corrupt" };
  }
  const widths = widthsFor(Number.MAX_SAFE_INTEGER);
  let largest = { width: 0, height: 0 };
  try {
    for (const w of widths) {
      const density = Math.min(MAX_VECTOR_DENSITY, Math.max(72, Math.ceil((72 * w) / intrinsic)));
      const { data, info } = await sharp(original, { density, limitInputPixels: MAX_INPUT_PIXELS })
        .resize({ width: w })
        .webp(WEBP)
        .toBuffer({ resolveWithObject: true });
      await deps.s3.send(
        new PutObjectCommand({ Bucket: deps.bucket, Key: renditionKey(key, w), Body: data, ContentType: "image/webp" }),
      );
      if (info.width > largest.width) largest = { width: info.width, height: info.height };
    }
  } catch (err) {
    if ((err as { $metadata?: unknown }).$metadata) throw err;
    await deps.repo.recordFailed(key, "corrupt", intrinsic, intrinsicHeight);
    return { kind: "failed", failure: "corrupt" };
  }
  await deps.repo.recordReady(key, widths, largest.width, largest.height);
  return { kind: "ready", widths };
}

