// 127 Category pictures: which uploaded file belongs to which category, and whether a picture can be used. A category
// picture is drawn whole inside a round or square well on the app and the website, so it must have a clear background.
// The server checks the same rules from the stored file (`checkCategoryPicture` in the catalog service); this check runs
// first so staff see every reason before anything is uploaded - including a "transparent" picture whose corners are painted.

import { pathOf, pathText, type Category } from "./model"

/** The smallest a picture may be on its longer side (the server's `MIN_CATEGORY_PICTURE_SIDE`). */
export const MIN_PICTURE_SIDE = 512
export const MAX_PICTURE_BYTES = 10 * 1024 * 1024
/** At most this many files in one go: a capped set (`StaticTable`). */
export const MAX_PICTURE_FILES = 200
export const PICTURE_TYPES = ["image/png", "image/webp"] as const
export const PICTURE_ACCEPT = PICTURE_TYPES.join(",")

/** Why a picture can't be used, in the console's words. */
export const PICTURE_PROBLEM_WORDS = {
  type: "Use a PNG or WebP picture.",
  large: "The picture is larger than 10 MB.",
  small: `The picture must be at least ${MIN_PICTURE_SIDE} pixels on its longer side.`,
  opaque: "The picture has no clear background.",
  unreadable: "This file can't be read as a picture.",
} as const
export type PictureProblem = keyof typeof PICTURE_PROBLEM_WORDS

/** The key a file name stands for: `Bakery.png`, `bakery.webp` and `bakery` all name `bakery`. */
export function keyOfFileName(name: string): string {
  return name
    .replace(/\.[^.]*$/, "")
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, "-")
}

export interface PictureMatch {
  file: File
  /** The key the file's name stands for. */
  key: string
  category: Category | null
  /** Department › … › the category, for the table. */
  path: string
  /** A second file for the same category: only the first is uploaded. */
  duplicate: boolean
}

/** Each file against the active categories, by key. Retired categories are never matched. */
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

/** The problem the file's type and size show, before it is read. */
export function fileProblem(file: Pick<File, "type" | "size">): PictureProblem | null {
  if (!(PICTURE_TYPES as readonly string[]).includes(file.type)) return "type"
  if (file.size > MAX_PICTURE_BYTES) return "large"
  return null
}

/** What the browser can tell from the decoded pixels. */
export interface PictureFacts {
  width: number
  height: number
  /** Every corner is see-through: a real cut-out, not a painted ground or checkerboard. */
  clearCorners: boolean
}

export function pixelProblem(facts: PictureFacts): PictureProblem | null {
  if (Math.max(facts.width, facts.height) < MIN_PICTURE_SIDE) return "small"
  if (!facts.clearCorners) return "opaque"
  return null
}

/** Alpha at or below this counts as clear: a cut-out's corners are 0, a painted ground is 255. */
const CLEAR_ALPHA = 24
/** Each corner is sampled over this many pixels square. */
const CORNER = 4

/** Whether every alpha value sampled from the corners is (nearly) clear. */
export function cornersClear(alphas: Iterable<number>): boolean {
  for (const a of alphas) if (a > CLEAR_ALPHA) return false
  return true
}

/** The alpha of every pixel in the four `CORNER`-square corners. */
function cornerAlphas(ctx: CanvasRenderingContext2D, width: number, height: number): number[] {
  const n = Math.min(CORNER, width, height)
  const out: number[] = []
  for (const [x, y] of [
    [0, 0],
    [width - n, 0],
    [0, height - n],
    [width - n, height - n],
  ] as const) {
    const data = ctx.getImageData(x, y, n, n).data
    for (let i = 3; i < data.length; i += 4) out.push(data[i]!)
  }
  return out
}

/** Decodes the picture in the browser and reads its size and corners. Null when the file can't be decoded. */
export async function readPicture(file: Blob): Promise<PictureFacts | null> {
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    return null
  }
  try {
    const { width, height } = bitmap
    const canvas = document.createElement("canvas")
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext("2d", { willReadFrequently: true })
    if (!ctx) return { width, height, clearCorners: true }
    ctx.drawImage(bitmap, 0, 0)
    return { width, height, clearCorners: cornersClear(cornerAlphas(ctx, width, height)) }
  } finally {
    bitmap.close()
  }
}

/** The file's problem, if any: type and size first, then the decoded pixels. */
export async function checkPicture(file: File): Promise<PictureProblem | null> {
  const early = fileProblem(file)
  if (early) return early
  const facts = await readPicture(file)
  return facts ? pixelProblem(facts) : "unreadable"
}
