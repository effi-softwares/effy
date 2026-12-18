import { OPERATING_TZ } from "@effy/shared-types"

/** Today's date on Effy's clock (YYYY-MM-DD), never the tablet's own zone. */
export function todayIso(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: OPERATING_TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(now)
}

/** A calendar day moved by `n` days (YYYY-MM-DD in, YYYY-MM-DD out). */
export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** "Today", "Tomorrow" or "Fri 19 Dec": a batch day as the warehouse reads it. */
export function dayWords(day: string, now: Date = new Date()): string {
  const today = todayIso(now)
  if (day === today) return "Today"
  if (day === addDays(today, 1)) return "Tomorrow"
  if (day === addDays(today, -1)) return "Yesterday"
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })
}

/** "11:00 am" on Effy's clock: a cut-off or a fixed-at time. */
export function clockIn(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit", timeZone: OPERATING_TZ })
}
