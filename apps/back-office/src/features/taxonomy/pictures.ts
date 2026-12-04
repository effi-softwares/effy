// 127: which file belongs to which category, and whether a picture can be used. The server checks the same rules
// (`checkCategoryPicture`); this runs first so staff see every reason before anything is uploaded.

import { pathOf, pathText, type Category } from "./model"

/** The server's `MIN_CATEGORY_PICTURE_SIDE`. */
export const MIN_PICTURE_SIDE = 512
export const MAX_PICTURE_FILES = 200
const PICTURE_TYPES = ["image/png", "image/webp"]
export const PICTURE_ACCEPT = PICTURE_TYPES.join(",")

export const PICTURE_PROBLEM_WORDS = {
  type: "Use a PNG or WebP picture.",
  small: `The picture must be at least ${MIN_PICTURE_SIDE} pixels on its longer side.`,
  opaque: "The picture has no clear background.",
  unreadable: "This file can't be read as a picture.",
} as const
export type PictureProblem = keyof typeof PICTURE_PROBLEM_WORDS

/** `Bakery.png`, `bakery.webp` and `bakery` all name `bakery`. */
export function keyOfFileName(name: string): string {
  return name
    .replace(/\.[^.]*$/, "")
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, "-")
}

export interface PictureMatch {
  file: File
  key: string
  category: Category | null
  path: string
  /** A second file for the same category: only the first is uploaded. */
  duplicate: boolean
}

/** Each file against the active categories, by key. */
export function matchPictureFiles(files: readonly File[], categories: readonly Category[]): PictureMatch[] {
  const byId = new Map(categories.map((c) => [c.id, c]))
  const byKey = new Map(categories.filter((c) => c.status === "active").map((c) => [c.key, c]))
  const seen = new Set<string>()
  return files.map((file) => {
    const key = keyOfFileName(file.name)
    const category = byKey.get(key) ?? null
    const duplicate = category !== null && seen.has(category.id)
    if (category) seen.add(category.id)
    return { file, key, category, path: category ? pathText(pathOf(category.id, byId)) : "", duplicate }
  })
}

/**
 * Checks a picture and makes it small for upload: the decoded size, then the corners (a painted ground or checkerboard is
 * not a clear background), then the picture redrawn at most {@link MIN_PICTURE_SIDE} px as WebP - the largest the app and
 * website draw it is 320 px. Answers the file to upload, or what is wrong.
 */
export async function preparePicture(file: File): Promise<File | PictureProblem> {
  if (!PICTURE_TYPES.includes(file.type)) return "type"
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    return "unreadable"
  }
  const scale = Math.min(1, MIN_PICTURE_SIDE / Math.max(bitmap.width, bitmap.height))
  const width = Math.round(bitmap.width * scale)
  const height = Math.round(bitmap.height * scale)
  const small = Math.max(bitmap.width, bitmap.height) < MIN_PICTURE_SIDE
  const canvas = document.createElement("canvas")
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext("2d")
  ctx?.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()
  if (small) return "small"
  if (!ctx) return file
  const corners = [
    [0, 0],
    [width - 1, 0],
    [0, height - 1],
    [width - 1, height - 1],
  ]
  if (!corners.every(([x, y]) => ctx.getImageData(x!, y!, 1, 1).data[3]! <= 24)) return "opaque"
  // A browser that cannot write WebP (older Safari) writes PNG instead.
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/webp", 0.85))
  if (!blob || blob.size >= file.size) return file
  const ext = blob.type === "image/webp" ? "webp" : "png"
  return new File([blob], `${file.name.replace(/\.[^.]*$/, "")}.${ext}`, { type: blob.type })
}
