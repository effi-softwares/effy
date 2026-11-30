import {
  OPERATING_TZ,
  phoneDayWords,
  type PhoneRemovedReason,
  type PhoneSessionEndReason,
  type PhoneSessionMethod,
} from "@effy/shared-types"
import { defineListSearch, searchFilter } from "@effy/web-kit/data-table"

export const PHONE_LIST_VIEWS = ["registered", "removed"] as const
export type PhoneListView = (typeof PHONE_LIST_VIEWS)[number]

/** Effy phones' view in the address (103), mirroring `PHONE_LIST_SPEC`. */
export const phonesList = defineListSearch({
  id: "phones",
  mode: "offset",
  sorts: ["name", "lastSeen", "registered"] as const,
  defaultSort: "name",
  sortDir: { name: "asc", lastSeen: "desc", registered: "desc" },
  filters: {
    view: searchFilter.oneOf(PHONE_LIST_VIEWS),
    signedIn: searchFilter.oneOf(["someone", "no_one"] as const),
  },
})

/** One phone's sign-ins, newest first. */
export const phoneSessionsList = defineListSearch({
  id: "phone-sessions",
  mode: "offset",
  sorts: ["started"] as const,
  defaultSort: "started",
  sortDir: { started: "desc" },
  filters: {},
})

export const METHOD_LABEL: Record<PhoneSessionMethod, string> = { pin: "PIN", email_code: "Email code" }

export const END_LABEL: Record<PhoneSessionEndReason, string> = {
  end_shift: "Ended shift",
  switch_driver: "Switched driver",
  overnight: "Overnight sign-out",
  phone_removed: "Phone removed",
  driver_suspended: "Driver stood down",
  pin_tries: "Too many wrong PINs",
}

export const REMOVED_LABEL: Record<PhoneRemovedReason, string> = {
  lost: "Lost or stolen",
  retired: "Broken or retired",
  other: "Something else",
}

const time = new Intl.DateTimeFormat("en-AU", { timeZone: OPERATING_TZ, hour: "numeric", minute: "2-digit" })
const dayTime = new Intl.DateTimeFormat("en-AU", {
  timeZone: OPERATING_TZ,
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
})
const date = new Intl.DateTimeFormat("en-AU", {
  timeZone: OPERATING_TZ,
  day: "numeric",
  month: "short",
  year: "numeric",
})
const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: OPERATING_TZ })

export const formatDate = (iso: string): string => date.format(new Date(iso))

/** "7:58 am" today, else "Mon 24 Nov, 11:06 am" - on Effy's clock. */
export function when(iso: string, now: Date = new Date()): string {
  const at = new Date(iso)
  return dayKey.format(at) === dayKey.format(now) ? time.format(at) : dayTime.format(at)
}

export const dateTime = (iso: string): string => dayTime.format(new Date(iso))

/** How long since a phone reached Effy. */
export function ago(iso: string, now: Date = new Date()): string {
  return phoneDayWords(new Date(iso), now)
}
