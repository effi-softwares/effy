// The Overview's arithmetic, kept pure so it can be tested: Effy's clock, what the status sentence says,
// what is coming up and how Needs attention is tiered. Every judgement it
// makes is about time and counting; the words for a package come from `packageStatus` on the server.

import { OPERATING_TZ, type PackageStatus } from "@effy/shared-types"

// ── Effy's clock ────────────────────────────────────────────────────────────────────────────────

const hm = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: OPERATING_TZ,
})

/** Hours since local midnight, as a fraction (14:30 → 14.5). */
export function localHours(at: Date | string | number): number {
  const [h = 0, m = 0] = hm.format(new Date(at)).split(":").map(Number)
  return h + m / 60
}

/** "14:30" or "14:30:00" → 14.5. */
export const clockHours = (time: string): number => {
  const [h = 0, m = 0] = time.split(":").map(Number)
  return h + m / 60
}

/** 14.5 → "2:30 pm", 14 → "2 pm" (the customer's own style). */
export function clockWords(hours: number): string {
  const total = Math.round(hours * 60)
  const h = Math.floor(total / 60) % 24
  const m = total % 60
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${h12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "am" : "pm"}`
}


/** Minutes as "34 min", "1 h 12 min", "3 h", "2 days". */
export function ageWords(minutes: number): string {
  const m = Math.max(0, Math.round(minutes))
  if (m < 60) return `${m} min`
  if (m < 24 * 60) {
    const h = Math.floor(m / 60)
    const r = m % 60
    return r ? `${h} h ${r} min` : `${h} h`
  }
  const d = Math.floor(m / (24 * 60))
  return `${d} ${d === 1 ? "day" : "days"}`
}

export const minutesSince = (iso: string, now: number) => (now - new Date(iso).getTime()) / 60_000

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

const NUMBER_WORDS = ["None", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"]
export const numberWord = (n: number) => NUMBER_WORDS[n] ?? String(n)

// ── Needs attention ─────────────────────────────────────────────────────────────────────────────

export type Tier = "stop" | "soon" | "later"
export const TIER_WORDS: Record<Tier, string> = {
  stop: "Stops work now",
  soon: "Customers are waiting",
  later: "When you have time",
}

export interface AttentionItem {
  primary: string
  secondary: string
  age: string | null
}

/** `n` undefined while loading; `failed` when its read did not answer. */
export interface AttentionRow {
  id: string
  tier: Tier
  n: number | undefined
  failed: boolean
  title: string
  desc: string
  /** "Oldest 1 h 12 min", "Next run 2:30 pm". */
  age: string | null
  /** Older than half an hour, or past a deadline. */
  old: boolean
  items: AttentionItem[]
}

export interface TierGroup {
  tier: Tier
  live: AttentionRow[]
  clear: AttentionRow[]
  loading: AttentionRow[]
}

/** Rows with something in them, the all-clear ones named in one line, and the ones still reading. */
export function tiersOf(rows: readonly AttentionRow[]): TierGroup[] {
  return (Object.keys(TIER_WORDS) as Tier[]).map((tier) => {
    const mine = rows.filter((r) => r.tier === tier)
    return {
      tier,
      live: mine.filter((r) => r.failed || (r.n !== undefined && r.n > 0)),
      clear: mine.filter((r) => !r.failed && r.n === 0),
      loading: mine.filter((r) => !r.failed && r.n === undefined),
    }
  })
}

// ── The status sentence ─────────────────────────────────────────────────────────────────────────

export type BriefTone = "good" | "bad" | "warn" | "quiet"
/** A piece of the sentence; `to` makes it a link to that list. */
export interface BriefPart {
  text: string
  to?: "/orders" | "/drivers"
}
export interface Brief {
  tone: BriefTone
  label: string
  /** Shown on a rose ground: nothing will move until someone acts. */
  stopped: boolean
  lead: BriefPart[]
  rest: BriefPart[]
}

/** Today's Effy packages, in the nine words (`packages.effy` of the orders summary). */
export type DayPackages = Record<PackageStatus, number>

export interface BriefInput {
  /** Undefined when the read failed or is still reading: the sentence never guesses. */
  onDuty: number | undefined
  /** Today's Effy delivery day, package by package; undefined when it could not be read. */
  today: DayPackages | undefined
  /** Today's cut-off in local hours; null when today is not a delivery day; undefined when unread. */
  cutoffH: number | null | undefined
  nowH: number
  /** Names of the reads that failed ("refunds", "who is on duty"). */
  failed: readonly string[]
}

/** How many of today's packages are still to deliver (not delivered, sent by courier or cancelled). */
export function stillToGo(p: DayPackages): number {
  return Object.entries(p).reduce(
    (n, [s, c]) => (s === "delivered" || s === "sent_by_courier" || s === "cancelled" ? n : n + Number(c)),
    0,
  )
}

/** Packages whose delivery went wrong (Returning, Could not deliver): a person decides what happens next. */
export function problemsIn(p: Partial<DayPackages>): number {
  return Number(p.returning ?? 0) + Number(p.could_not_deliver ?? 0)
}

export function briefOf(b: BriefInput): Brief {
  const tail: BriefPart[] = b.failed.length
    ? [{ text: ` ${capitalise(listWords(b.failed))} couldn’t be checked just now.` }]
    : []
  const withTail = (x: Brief): Brief =>
    b.failed.length
      ? {
          ...x,
          tone: x.tone === "bad" ? "bad" : "warn",
          label: x.tone === "bad" ? x.label : "Part of this page couldn’t load",
          rest: [...x.rest, ...tail],
        }
      : x

  const p = b.today
  const booked = p ? stillToGo(p) + Number(p.delivered) : 0
  const delivered = p ? Number(p.delivered) : 0
  const toGo = p ? stillToGo(p) : 0
  const problems = p ? problemsIn(p) : 0
  const cutoff = b.cutoffH ?? null

  // Nothing moves: packages are due today and nobody is on duty after the cut-off.
  if (b.onDuty === 0 && toGo > 0 && (cutoff === null || b.nowH >= cutoff)) {
    return withTail({
      tone: "bad",
      label: "Nothing is moving",
      stopped: true,
      lead: [
        { text: "Nobody is on duty, and " },
        { text: plural(toGo, "package"), to: "/orders" },
        { text: ` ${toGo === 1 ? "is" : "are"} due today.` },
      ],
      rest: [
        {
          text: "Nothing will move until someone goes on duty in the driver app. Back-office can’t put a driver on duty.",
        },
      ],
    })
  }

  if (problems > 0) {
    return withTail({
      tone: "bad",
      label: "Needs attention",
      stopped: false,
      lead: [
        { text: plural(problems, "package"), to: "/orders" },
        { text: ` for today ${problems === 1 ? "has" : "have"} a problem.` },
      ],
      rest: [{ text: `${delivered} of ${plural(booked, "package")} delivered so far.` }],
    })
  }

  // Before the cut-off, with nobody on duty yet.
  if (b.onDuty === 0 && cutoff !== null && b.nowH < cutoff) {
    return withTail({
      tone: "quiet",
      label: "Before the day starts",
      stopped: false,
      lead: [{ text: "A quiet start." }],
      rest: [
        { text: plural(booked, "package"), to: "/orders" },
        { text: ` ${booked === 1 ? "is" : "are"} booked for today so far; orders close at ${clockWords(cutoff)}.` },
        { text: " Nobody is on duty yet." },
      ],
    })
  }

  return withTail({
    tone: "good",
    label: "On track",
    stopped: false,
    lead: [{ text: "Nothing needs you right now." }],
    rest:
      booked > 0
        ? [{ text: `${delivered} of ${plural(booked, "package")}`, to: "/orders" }, { text: " for today delivered." }]
        : [{ text: cutoff === null ? "Effy does not deliver today." : "Nothing is booked for today yet." }],
  })
}

const capitalise = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s)
const listWords = (xs: readonly string[]) =>
  xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`

// ── Coming up ───────────────────────────────────────────────────────────────────────────────────

export interface ComingItem {
  title: string
  detail: string
  /** Local hours. */
  at: number
}

/** What is next on today's clock: the cut-off, while it is still ahead (133: one cut-off a day, no windows or runs). */
export function comingUp(input: { cutoffH: number | null; booked: number; nowH: number }): ComingItem[] {
  if (input.cutoffH === null || input.cutoffH <= input.nowH) return []
  return [
    {
      title: "Orders close for today",
      detail: `${plural(input.booked, "package")} booked so far`,
      at: input.cutoffH,
    },
  ]
}

/** Today's cut-off in local hours, or null when Effy does not deliver today (a closed weekday or a closed date). */
export function cutoffToday(
  settings: { cutoffTime: string; closedWeekdays: readonly number[]; closedDates: readonly { day: string }[] },
  today: string,
): number | null {
  const iso = ((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7) + 1
  if (settings.closedWeekdays.includes(iso)) return null
  if (settings.closedDates.some((d) => d.day === today)) return null
  return clockHours(settings.cutoffTime)
}

/** "in 18 min", "in 1 h 20 min". */
export const untilWords = (hours: number, nowH: number) => `in ${ageWords((hours - nowH) * 60)}`
