// 126 Home hero in back-office: the editor's draft, what it sends, and the words for each refusal.
import { isDomainError } from "@effy/api-client"
import {
  HOME_HERO_LIMITS,
  heroGlyph,
  heroInk,
  heroInkRatio,
  normaliseGround,
  type AdminHomeHeroSlideDTO,
  type HomeHeroLinkKind,
  type HomeHeroSlideInput,
  type HomeHeroSlideState,
} from "@effy/shared-types"
import type { HomeHeroPosterSlide } from "@effy/web-kit/home-hero"

/** Where a slide leads, as the editor holds it: the chosen thing's name travels with its id for the screen. */
export interface HeroLinkDraft {
  kind: HomeHeroLinkKind | "none"
  query: string
  category: { id: string; name: string } | null
  product: { id: string; name: string } | null
  promotion: { id: string; name: string } | null
}

export interface HeroDraft {
  eyebrow: string
  headline: string
  supporting: string
  button: string
  link: HeroLinkDraft
  ground: string
  /** "always" or "between" two local date-times (`datetime-local` values). */
  when: "always" | "between"
  startsAt: string
  endsAt: string
}

/** The swatches offered first: the store's own grounds, then a few that read well. Any colour may be typed. */
export const GROUND_SWATCHES = ["#047857", "#2563EB", "#18181B", "#BE123C", "#7C3AED", "#F59E0B", "#FDE68A", "#FFFFFF"] as const

export const EMPTY_LINK: HeroLinkDraft = { kind: "none", query: "", category: null, product: null, promotion: null }

export const EMPTY_DRAFT: HeroDraft = {
  eyebrow: "",
  headline: "",
  supporting: "",
  button: "",
  link: EMPTY_LINK,
  ground: "#047857",
  when: "always",
  startsAt: "",
  endsAt: "",
}

/** An ISO instant as the `datetime-local` value in this browser's clock, and back. */
export function toLocalInput(iso: string | null): string {
  if (!iso) return ""
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
const fromLocalInput = (v: string): string | null => (v ? new Date(v).toISOString() : null)

export function draftOf(s: AdminHomeHeroSlideDTO): HeroDraft {
  const named = (id: string | null) => (id ? { id, name: s.link?.name ?? "No longer available" } : null)
  return {
    eyebrow: s.eyebrow ?? "",
    headline: s.headline,
    supporting: s.supporting ?? "",
    button: s.button ?? "",
    link: s.link
      ? {
          kind: s.link.kind,
          query: s.link.query ?? "",
          category: s.link.kind === "category" ? named(s.link.categoryId) : null,
          product: s.link.kind === "product" ? named(s.link.productId) : null,
          promotion: s.link.kind === "promotion" ? named(s.link.promotionId) : null,
        }
      : EMPTY_LINK,
    ground: s.ground,
    when: s.startsAt || s.endsAt ? "between" : "always",
    startsAt: toLocalInput(s.startsAt),
    endsAt: toLocalInput(s.endsAt),
  }
}

export function inputOf(d: HeroDraft): HomeHeroSlideInput {
  const l = d.link
  return {
    eyebrow: d.eyebrow.trim() || null,
    headline: d.headline.trim(),
    supporting: d.supporting.trim() || null,
    button: l.kind === "none" ? null : d.button.trim() || null,
    link:
      l.kind === "none"
        ? null
        : {
            kind: l.kind,
            query: l.kind === "search" ? l.query.trim() || null : null,
            categoryId: l.kind === "category" ? (l.category?.id ?? null) : null,
            productId: l.kind === "product" ? (l.product?.id ?? null) : null,
            promotionId: l.kind === "promotion" ? (l.promotion?.id ?? null) : null,
          },
    ground: d.ground,
    startsAt: d.when === "between" ? fromLocalInput(d.startsAt) : null,
    endsAt: d.when === "between" ? fromLocalInput(d.endsAt) : null,
  }
}

/** Characters used of a field's limit, counted as the server counts them. */
export const used = (v: string) => [...v.trim()].length
export const LIMITS = HOME_HERO_LIMITS

/** The colour as typed → its readability: the words it would carry and the ratio, or why it can't be used. */
export function colourCheck(ground: string): { ok: true; ink: "light" | "dark"; ratio: number } | { ok: false; reason: string } {
  const c = normaliseGround(ground)
  if (!c) return { ok: false, reason: "Type a colour as # and six letters or digits, like #047857." }
  const best = heroInkRatio(c)
  const ratio = Math.floor(best.ratio * 10) / 10
  if (!heroInk(c)) return { ok: false, reason: `Words would be hard to read: ${ratio} : 1 at best, needs 4.5 : 1. Choose a darker or lighter colour.` }
  return { ok: true, ink: best.ink, ratio }
}

/** What the preview draws for the draft; the picture is the stored one (a new picture is saved before it is shown). */
export function posterOf(d: HeroDraft, picture: AdminHomeHeroSlideDTO["picture"] | null): HomeHeroPosterSlide {
  const c = normaliseGround(d.ground) ?? "#047857"
  const check = colourCheck(c)
  return {
    eyebrow: d.eyebrow.trim() || null,
    headline: d.headline.trim() || "Your headline",
    supporting: d.supporting.trim() || null,
    button: d.link.kind === "none" ? null : d.button.trim() || "Button",
    ground: c,
    ink: check.ok ? check.ink : "light",
    glyph: heroGlyph([d.eyebrow, d.headline, d.supporting].join(" ")),
    picture: picture && picture.url ? picture : null,
  }
}

export const STATE_WORD: Record<HomeHeroSlideState, string> = {
  showing: "Showing",
  scheduled: "Scheduled",
  ended: "Ended",
  hidden: "Hidden",
  leads_nowhere: "Leads nowhere",
}

export const STATE_TONE: Record<HomeHeroSlideState, "done" | "waiting" | "muted" | "quiet" | "problem"> = {
  showing: "done",
  scheduled: "waiting",
  ended: "muted",
  hidden: "quiet",
  leads_nowhere: "problem",
}

/** Why a slide that leads nowhere is off Home, in words. */
export function nowhereReason(s: AdminHomeHeroSlideDTO): string {
  const what = s.link?.kind === "category" ? "aisle" : s.link?.kind === "product" ? "product" : "promotion"
  return `Its ${what} is no longer available. Choose another destination to show it again.`
}

const ERROR_WORDS: Record<string, string> = {
  "slide-changed": "Someone else changed this slide while you were editing. Here is the newer version - make your change again.",
  "order-changed": "The slides changed while you were ordering them. Here is the list as it is now.",
  "picture-refused": "That picture can't be used.",
  "not-uploaded": "The picture hasn't finished uploading. Try again.",
  "colour-unreadable": "Words would be hard to read on that colour.",
}

/** The words for a refusal; the server's own sentence where it explains the file or colour. */
export function heroError(err: unknown): string {
  if (isDomainError(err)) {
    const slug = err.type?.split("/").pop() ?? ""
    if ((slug === "picture-refused" || slug === "colour-unreadable") && err.detail) return err.detail
    if (ERROR_WORDS[slug]) return ERROR_WORDS[slug]
    if (err.kind === "forbidden") return "Changing the Home hero needs a manager or an administrator."
    if (err.kind === "not-found") return "That slide no longer exists."
    if (err.kind === "unavailable") return "The service is waking up or unreachable. Try again in a moment."
    if (err.status === 422) {
      const fields = (err.fields ?? []).map((f) => FIELD_WORDS[f.field] ?? f.field)
      return fields.length ? `Check ${[...new Set(fields)].join(", ")} and try again.` : "Please check the fields and try again."
    }
  }
  return "Something went wrong. Please try again."
}

export const isStale = (err: unknown) => isDomainError(err) && /slide-changed|order-changed$/.test(err.type ?? "")

const FIELD_WORDS: Record<string, string> = {
  eyebrow: "the short line",
  headline: "the headline",
  supporting: "the supporting line",
  button: "the button",
  "link.kind": "where it leads",
  "link.query": "the search words",
  "link.categoryId": "the aisle",
  "link.productId": "the product",
  "link.promotionId": "the promotion",
  ground: "the colour",
  startsAt: "the start",
  endsAt: "the end",
}

export function refusedFields(err: unknown): Set<string> {
  return new Set(isDomainError(err) ? (err.fields ?? []).map((f) => f.field) : [])
}
