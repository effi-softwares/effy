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
  large: "The picture is larger than 10 MB.",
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

export function fileProblem(file: Pick<File, "type" | "size">): PictureProblem | null {
  if (!PICTURE_TYPES.includes(file.type)) return "type"
  if (file.size > 10 * 1024 * 1024) return "large"
  return null
}

/** Type and size, then the decoded size and corners: a painted ground or checkerboard is not a clear background. */
export async function checkPicture(file: File): Promise<PictureProblem | null> {
  const early = fileProblem(file)
  if (early) return early
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    return "unreadable"
  }
  const { width, height } = bitmap
  const canvas = document.createElement("canvas")
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext("2d")
  ctx?.drawImage(bitmap, 0, 0)
  bitmap.close()
  if (Math.max(width, height) < MIN_PICTURE_SIDE) return "small"
  if (!ctx) return null
  const corners = [
    [0, 0],
    [width - 1, 0],
    [0, height - 1],
    [width - 1, height - 1],
  ]
  return corners.every(([x, y]) => ctx.getImageData(x!, y!, 1, 1).data[3]! <= 24) ? null : "opaque"
}
