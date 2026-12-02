// 126 Home hero: how a slide's picture is addressed - written once for back-office and the storefront.
import { renditionUrl, type HomeHeroPictureDTO } from "@effy/shared-types";

import { publicImageUrl } from "./media-public";

export interface HeroPictureRow {
  picture_key: string | null;
  picture_kind: "raster" | "vector" | null;
  picture_width: number | null;
  picture_height: number | null;
  /** `renditionWidthsSql(picture_key)`: the WebP copies made so far. */
  widths: number[] | null;
}

/**
 * A raster as its original plus its copies. ⚠ A drawing (SVG) only as its largest WebP copy, with no widths - so no client can
 * derive, or fall back to, the SVG itself - and nothing at all until its copies exist (the slide shows its glyph meanwhile).
 */
export function heroPicture(r: HeroPictureRow): (HomeHeroPictureDTO & { kind: "raster" | "vector" }) | null {
  if (!r.picture_key || !r.picture_kind || !r.picture_width || !r.picture_height) return null;
  const original = publicImageUrl(r.picture_key);
  if (!original) return null;
  const widths = [...(r.widths ?? [])].sort((a, b) => a - b);
  const size = { width: r.picture_width, height: r.picture_height };
  if (r.picture_kind === "vector") {
    const largest = widths.at(-1);
    return largest ? { kind: "vector", url: renditionUrl(original, largest), widths: [], ...size } : null;
  }
  return { kind: "raster", url: original, widths, ...size };
}
