// 126 Home hero: the top of the customer Home - staff-written slides drawn always as the poster (specs/126-home-hero).
//
// One file for every rule both ends share: the words' limits, where a slide may lead, the wire shapes, which words go on a
// colour (`heroInk`, the AA rule the admin service enforces and the clients are told), and which glyph stands in for a picture
// (`heroGlyph`). Clients never work either out themselves.

import type { CategoryIcon } from "./category-icons"
import { contrastRatio } from "./promotion-skins"

/** The most each field may hold, in characters. The database checks the same numbers (home_hero_slide_*_ck). */
export const HOME_HERO_LIMITS = {
  eyebrow: 24,
  headline: 40,
  supporting: 80,
  button: 18,
  query: 60,
} as const

export type HomeHeroField = keyof typeof HOME_HERO_LIMITS

/** Where a slide may lead: 108's banner destinations, with search words and a promotion. */
export type HomeHeroLinkKind = "search" | "sale" | "category" | "product" | "promotion"

export const HOME_HERO_LINK_KINDS: readonly HomeHeroLinkKind[] = ["search", "sale", "category", "product", "promotion"]

/** Where a tap on a slide goes, as shoppers receive it - a closed vocabulary each client maps exhaustively. */
export type HomeHeroTarget =
  | { kind: "search"; query: string | null }
  | { kind: "sale" }
  | { kind: "category"; categoryKey: string }
  | { kind: "product"; productId: string }
  | { kind: "promotion"; promotionId: string }

/** The words on a slide's colour: white ("light") or near-black ("dark"). */
export type HomeHeroInk = "light" | "dark"

/** A slide's picture as shoppers receive it: always raster (a vector picture arrives only as its WebP copies). */
export interface HomeHeroPictureDTO {
  /** The largest copy (or, for a raster, the original). */
  url: string
  /** Widths of the WebP copies available (`renditionUrl`); may be empty for a raster before its copies exist. */
  widths: number[]
  width: number
  height: number
}

/** One slide as both customer clients show it (`GET /storefront/v1/home` → `hero`), only while it is showing. */
export interface HomeHeroSlideDTO {
  id: string
  eyebrow: string | null
  headline: string
  supporting: string | null
  /** The button's words; null when the slide leads nowhere and so has no button. */
  button: string | null
  target: HomeHeroTarget | null
  /** `#RRGGBB`. Content, not a token: used only inside the poster (constitution v4.3.0). */
  ground: string
  ink: HomeHeroInk
  /** A `CATEGORY_ICONS` key drawn where a picture would be, when there is none. */
  glyph: CategoryIcon
  picture: HomeHeroPictureDTO | null
}

/** A slide's state, worked out by `public.home_hero_slide_state` and never stored. */
export type HomeHeroSlideState = "showing" | "scheduled" | "ended" | "hidden" | "leads_nowhere"

/** What staff write; the same shape for create and update. Omitted optional fields are cleared. */
export interface HomeHeroSlideInput {
  eyebrow?: string | null
  headline: string
  supporting?: string | null
  button?: string | null
  link?: HomeHeroLinkInput | null
  /** `#RRGGBB`, any case; stored upper-case. */
  ground: string
  /** ISO 8601; both absent = always. */
  startsAt?: string | null
  endsAt?: string | null
}

export interface HomeHeroLinkInput {
  kind: HomeHeroLinkKind
  query?: string | null
  categoryId?: string | null
  productId?: string | null
  promotionId?: string | null
}

/** One slide as back-office sees it: everything shoppers see, plus how it is set. */
export interface AdminHomeHeroSlideDTO {
  id: string
  state: HomeHeroSlideState
  position: number
  hidden: boolean
  eyebrow: string | null
  headline: string
  supporting: string | null
  button: string | null
  link: AdminHomeHeroLinkDTO | null
  ground: string
  /** Null only for a colour saved before a rule change made it unreadable; the editor then asks for a new one. */
  ink: HomeHeroInk | null
  glyph: CategoryIcon
  picture: (HomeHeroPictureDTO & { kind: "raster" | "vector" }) | null
  startsAt: string | null
  endsAt: string | null
  version: number
  updatedAt: string
  updatedBy: string
}

/** Where a slide leads, with the names back-office shows (an aisle's, a product's, a promotion's). */
export interface AdminHomeHeroLinkDTO {
  kind: HomeHeroLinkKind
  query: string | null
  categoryId: string | null
  productId: string | null
  promotionId: string | null
  /** The destination's name as staff know it; null when it has gone. */
  name: string | null
}

export interface AdminHomeHeroListDTO {
  slides: AdminHomeHeroSlideDTO[]
  /** How many are showing now. */
  showing: number
}

// Which words on which colour

/** White, and the near-black ink of the light palette (zinc-950) - the two words a slide's colour may carry. */
export const HERO_INK_COLOURS = { light: "#FFFFFF", dark: "#09090B" } as const

/** The bar every slide's words must reach on its colour: WCAG AA for normal text (the supporting line is the smallest). */
export const HERO_MIN_CONTRAST = 4.5

const HEX = /^#[0-9a-fA-F]{6}$/

/** `#rrggbb` in any case → `#RRGGBB`; anything else → null. */
export function normaliseGround(colour: string): string | null {
  const c = colour.trim()
  return HEX.test(c) ? c.toUpperCase() : null
}

/** The better of white and dark words on [ground], with its ratio (two places, rounded down). */
export function heroInkRatio(ground: string): { ink: HomeHeroInk; ratio: number } {
  const light = contrastRatio(HERO_INK_COLOURS.light, ground)
  const dark = contrastRatio(HERO_INK_COLOURS.dark, ground)
  return dark > light ? { ink: "dark", ratio: dark } : { ink: "light", ratio: light }
}

/** The words for [ground]: whichever reads better, or null when neither reaches `HERO_MIN_CONTRAST` - such a colour is refused. */
export function heroInk(ground: string): HomeHeroInk | null {
  const best = heroInkRatio(ground)
  return best.ratio >= HERO_MIN_CONTRAST ? best.ink : null
}

// The glyph for a slide without a picture

/** First match wins; the app's `offerIcon` rules (2026-12-02), moved here so the website draws the same glyph. */
const GLYPH_RULES: ReadonlyArray<readonly [RegExp, CategoryIcon]> = [
  [/fruit|veg|produce|fresh/i, "apple"],
  [/dairy|milk|egg|chilled|cheese/i, "milk"],
  [/bak|bread/i, "croissant"],
  [/seafood|fish/i, "fish"],
  [/meat|poultry|butcher/i, "beef"],
  [/pantry|grain|rice|pasta/i, "wheat"],
  [/snack|confection|chocolate|biscuit/i, "cookie"],
  [/drink|beverage|juice|water|coffee|tea/i, "cup-soda"],
  [/clean|household|laundry/i, "spray-can"],
  [/paper|tissue/i, "scroll-text"],
  [/baby|kid/i, "baby"],
  [/frozen|ice/i, "snowflake"],
  [/meal|ready|deli|soup/i, "soup"],
  [/pet/i, "paw-print"],
]

/** The glyph a slide shows in place of a picture, from its words; a gift when nothing matches. */
export function heroGlyph(words: string): CategoryIcon {
  return GLYPH_RULES.find(([re]) => re.test(words))?.[1] ?? "gift"
}
