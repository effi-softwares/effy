// 135: Dispatch's own words (shared ones are `@effy/shared-types` runs.ts), and its refusals.
import { isDomainError } from "@effy/api-client"
import { OPERATING_TZ } from "@effy/shared-types"

export const DISPATCH_ERROR: Record<string, string> = {
  route_started: "That route has started - its drops can't move.",
  different_run: "Drops move only between routes of the same run.",
  move_breaks_van: "That van can't take it.",
  not_a_drop: "Only a drop can move.",
  run_not_today: "Only today's runs can be re-planned.",
  run_scheduled: "That run's time hasn't come yet.",
  quarters_not_set: "Drivers' quarters are not set - add them in Settings › Routing.",
  route_settled: "That route is already over.",
}

const FIELD_WORDS: Record<string, string> = {
  payload: "it is over the van's payload",
  chilled: "the van can't carry chilled goods",
  frozen: "the van can't carry frozen goods",
  stops: "the route would have too many drops",
}

export function dispatchError(err: unknown): string {
  if (isDomainError(err)) {
    if (err.code === "move_breaks_van" && err.fields?.length) {
      return `That van can't take it: ${err.fields.map((f) => FIELD_WORDS[f.field] ?? f.field).join(", ")}.`
    }
    if (err.code && DISPATCH_ERROR[err.code]) return DISPATCH_ERROR[err.code]!
    if (err.kind === "forbidden") return "Changing routes needs an admin or manager."
    if (err.kind === "unavailable") return "The service is waking up or unreachable. Try again in a moment."
  }
  return "Something went wrong. Please try again."
}

/** "about 1 h 25 min". */
export function minutesWords(n: number): string {
  const h = Math.floor(n / 60)
  const m = n % 60
  return h > 0 ? `about ${h} h${m ? ` ${m} min` : ""}` : `about ${m} min`
}

export const timeOf = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat("en-AU", { timeZone: OPERATING_TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso)) : null
