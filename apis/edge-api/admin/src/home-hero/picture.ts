// 126 Home hero: a slide's picture. Staff upload straight to the media bucket (presigned, under the public promotions/ prefix as
// promotions/home-hero-<id>/); on confirm this reads the file itself and keeps it only if it is a picture with a clear
// background: a PNG or WebP with transparency, at least 800 px on its longer side, or a safe SVG (research R4). Anything refused is
// deleted. A drawing reaches clients only as the media worker's WebP copies.
import {
  deleteMediaVersions,
  hasImageAlpha,
  isDimensionsBeyondBuffer,
  isMediaValidationError,
  isUnsupportedImage,
  MAX_VECTOR_FILE_SIZE,
  presignUpload,
  query,
  readImageDimensions,
  renditionWidthsSql,
} from "@effy/edge-shared";

import { PromoError } from "../promotions/types";
import type { PictureWrite } from "./repository";

export const MIN_PICTURE_SIDE = 800;
const HEADER_BYTES = 64 * 1024;

export const pictureRefused = (message: string) =>
  new PromoError(422, "picture_refused", message, [{ field: "picture", message }]);

/** Where a slide's uploads live; nothing outside it is ever confirmed. */
export const pictureFolder = (slideId: string) => `promotions/home-hero-${slideId}/`;

export async function uploadUrl(slideId: string, body: Record<string, unknown>): Promise<{ uploadUrl: string; storageKey: string }> {
  try {
    return await presignUpload("promotions", `home-hero-${slideId}`, body.contentType, body.fileSize, { allowVector: true });
  } catch (e) {
    if (isMediaValidationError(e)) {
      throw new PromoError(422, "picture_refused", "Use a PNG or WebP with a clear background (up to 10 MB), or an SVG (up to 1 MB).", e.fields);
    }
    throw e;
  }
}

/**
 * An SVG staff may use: one `<svg>` root, nothing that runs or loads - no script, foreignObject, event handlers, DOCTYPE or
 * entities, and no link or `url()` to anything but a fragment of the same file. Answers its size (the viewBox, else width/height).
 */
export function checkSvg(text: string): { width: number; height: number } | { refused: string } {
  const unsafe = "That SVG can't be used: it carries scripts or links to other files. Export it again as a plain drawing.";
  const body = text.replace(/^﻿/, "").replace(/<\?xml[^>]*\?>/, "").replace(/<!--[\s\S]*?-->/g, "").trim();
  if (!/^<svg[\s>]/i.test(body) || !/<\/svg>\s*$/i.test(body)) return { refused: "That file isn't an SVG drawing." };
  if (/<!DOCTYPE|<!ENTITY/i.test(body)) return { refused: unsafe };
  if (/<\s*(script|foreignObject|iframe|embed|object)\b/i.test(body)) return { refused: unsafe };
  if (/\son[a-z]+\s*=/i.test(body)) return { refused: unsafe };
  for (const m of body.matchAll(/\b(?:xlink:)?href\s*=\s*(["'])(.*?)\1/gi)) if (!m[2]!.trim().startsWith("#")) return { refused: unsafe };
  for (const m of body.matchAll(/url\(\s*(["']?)(.*?)\1\s*\)/gi)) if (!m[2]!.trim().startsWith("#")) return { refused: unsafe };
  if (/@import/i.test(body)) return { refused: unsafe };

  const root = body.match(/^<svg\b[^>]*>/i)![0];
  const attr = (name: string) => root.match(new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`, "i"))?.[1];
  const box = attr("viewBox")?.trim().split(/[\s,]+/).map(Number);
  let width = box?.length === 4 ? box[2]! : Number.parseFloat(attr("width") ?? "");
  let height = box?.length === 4 ? box[3]! : Number.parseFloat(attr("height") ?? "");
  if (!(width > 0) || !(height > 0)) return { refused: "That SVG has no size. Give it a viewBox and export it again." };
  // Kept as whole numbers, at least 1, in the drawing's own proportions.
  width = Math.max(1, Math.round(width));
  height = Math.max(1, Math.round(height));
  return { width, height };
}

/** Reads what was uploaded and answers the picture to store, or refuses (and deletes the file). */
export async function inspect(slideId: string, storageKey: string, read: (key: string, bytes: number) => Promise<Buffer>): Promise<PictureWrite> {
  if (!storageKey.startsWith(pictureFolder(slideId)) || storageKey.includes("..")) {
    throw new PromoError(422, "validation_failed", "storageKey: upload the picture first", [{ field: "storageKey", message: "upload the picture first" }]);
  }
  let bytes: Buffer;
  try {
    bytes = await read(storageKey, storageKey.endsWith(".svg") ? MAX_VECTOR_FILE_SIZE + 1 : HEADER_BYTES);
  } catch (e) {
    if ((e as { name?: string }).name === "NoSuchKey") throw new PromoError(422, "not_uploaded", "The picture hasn't finished uploading.", [{ field: "storageKey", message: "not uploaded" }]);
    throw e;
  }
  const refuse = async (message: string): Promise<never> => {
    await deleteMediaVersions(storageKey).catch(() => undefined);
    throw pictureRefused(message);
  };

  if (storageKey.endsWith(".svg")) {
    if (bytes.length > MAX_VECTOR_FILE_SIZE) return refuse("That SVG is larger than 1 MB.");
    const svg = checkSvg(bytes.toString("utf8"));
    if ("refused" in svg) return refuse(svg.refused);
    return { key: storageKey, kind: "vector", ...svg };
  }

  try {
    const { width, height, format } = readImageDimensions(bytes);
    if (format === "jpeg" || !hasImageAlpha(bytes)) return refuse("That picture has no clear background. Use a PNG or WebP with transparency, or an SVG.");
    if (Math.max(width, height) < MIN_PICTURE_SIDE) return refuse(`That picture is too small: at least ${MIN_PICTURE_SIDE} pixels on its longer side.`);
    return { key: storageKey, kind: "raster", width, height };
  } catch (e) {
    if (e instanceof PromoError) throw e;
    if (isUnsupportedImage(e) || isDimensionsBeyondBuffer(e)) return refuse("That file isn't a picture we can show.");
    throw e;
  }
}

/**
 * Removes a picture for good: the file (every version - the bucket is versioned) and each WebP copy the worker made of it. A
 * failure is logged by the caller and never undoes the change that let the picture go.
 */
export async function deletePictureFiles(storageKey: string): Promise<void> {
  const widths = (await query<{ widths: number[] | null }>(`SELECT ${renditionWidthsSql("$1")} AS widths`, [storageKey])).rows[0]?.widths ?? [];
  const stem = storageKey.replace(/\.[^./]+$/, "");
  await Promise.all([storageKey, ...widths.map((w) => `renditions/${stem}/w${w}.webp`)].map((k) => deleteMediaVersions(k)));
}
