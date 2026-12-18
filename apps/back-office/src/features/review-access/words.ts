// Settings › Review access's words (129: specs/129-store-review-access/contracts/words.md; amendment B: two review sets).
import { isDomainError } from "@effy/api-client"
import {
  OPERATING_TZ,
  REVIEW_ACCESS_MAX_DAYS,
  REVIEW_SETS,
  reviewAccount,
  reviewPersonName,
  setAccounts,
  type ReviewSet,
  type ReviewSlot,
} from "@effy/shared-types"

/** "App Store" / "Google Play" - back-office only; a reviewer never reads a set's name. */
export const storeWords = (set: ReviewSet): string => REVIEW_SETS[set].store

/** "Customer app" / "Driver 1" / "Driver 2": an account's part in its set. */
export function slotRole(slot: ReviewSlot): string {
  if (slot.endsWith("-customer")) return "Customer app"
  return slot.endsWith("-1") ? "Driver app · driver 1" : "Driver app · driver 2"
}

/** "Liam Brooks · App Store" - an account in the sign-ins and orders lists. */
export function slotWords(slot: ReviewSlot): string {
  const a = reviewAccount(slot)
  return a ? `${reviewPersonName(a)} · ${storeWords(a.set)}` : slot
}

/** "App Store set" and what it is. */
export function setSection(set: ReviewSet): { title: string; description: string } {
  const people = setAccounts(set).map((a) => reviewPersonName(a))
  const other = storeWords(set === "apple" ? "google" : "apple")
  return {
    title: `${storeWords(set)} set`,
    description: `For ${storeWords(set)} review: ${people[0]} (customer app), ${people[1]} and ${people[2]} (driver app), with their own warehouse, vans and phones. Nothing here is seen by the ${other} set. It turns itself off after its end date.`,
  }
}

export const SHARED_SECTION = {
  title: "Shared",
  description: "Both sets deliver to one demo postcode no real address uses. The upkeep keeps every set's demo work, orders and points ready.",
}

/** "Set 10 Dec, 5:51 pm. Both drivers sign in with it." */
export function driverCodeWords(set: boolean, setAt: string | null): string {
  return set && setAt ? `Set ${whenWords(setAt)}. Both drivers sign in with it while the set is on.` : "No code yet."
}

/** "No setup code yet." / "Set 10 Dec, 5:51 pm." */
export function phoneCodeWords(set: boolean, setAt: string | null): string {
  return set && setAt ? `Set ${whenWords(setAt)}. It works only while the set is on.` : "No setup code yet."
}

/** "2 of 10 set up now." */
export function reviewPhonesWords(n: number, max: number): string {
  return n === 0 ? "None set up now." : `${n} of ${max} set up now.`
}

export function phoneCodeDialog(set: ReviewSet): { title: string; explain: string } {
  return {
    title: `Phone setup code for the ${storeWords(set)} set`,
    explain: `This is the only time the code is shown. Paste it into the ${REVIEW_SETS[set].form} review notes now. A phone set up with it offers only this set's two drivers. A new code stops the old one at once; phones already set up stay until the set is turned off.`,
  }
}

export const SIGN_INS_SECTION = {
  title: "Code sign-ins",
  description: "Every sign-in to the driver app with a review code, newest first.",
  empty: "No sign-ins with a review code yet.",
}

export const ORDERS_SECTION = {
  title: "Review orders",
  description:
    "Orders placed by the review customers. They are paid with points, never reach a warehouse or a driver, and are cancelled with the points returned after a day.",
  empty: "No review orders yet.",
}

/** "On until 20 December 2026." on Effy's clock. */
export function onUntil(endsAt: string): string {
  return `On until ${dayWords(endsAt)}. This set's reviewers can sign in.`
}

export const OFF_WORDS = "Off. This set's reviewers can't sign in to the driver app."

export function dayWords(iso: string): string {
  return new Date(iso).toLocaleDateString("en-AU", { day: "numeric", month: "long", year: "numeric", timeZone: OPERATING_TZ })
}

export function whenWords(iso: string): string {
  return new Date(iso).toLocaleString("en-AU", {
    day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: OPERATING_TZ,
  })
}

/** "Review access ends today / tomorrow / in 3 days. Extend it if a review is still open." */
export function endsSoonWords(endsAt: string, now = new Date()): string {
  const day = (d: Date) => new Date(d.toLocaleDateString("en-CA", { timeZone: OPERATING_TZ })).getTime()
  const days = Math.round((day(new Date(endsAt)) - day(now)) / 86_400_000)
  const when = days <= 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`
  return `Review access ends ${when}. Extend it if a review is still open.`
}

/** Today and the last allowed day on Effy's clock, as yyyy-mm-dd, for the date field. */
export function endDateBounds(now = new Date()): { min: string; max: string } {
  const iso = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: OPERATING_TZ })
  return { min: iso(now), max: iso(new Date(now.getTime() + REVIEW_ACCESS_MAX_DAYS * 86_400_000)) }
}

export function turnOnWords(set: ReviewSet): { title: string; label: string; hint: string; explain: string } {
  return {
    title: `Turn on the ${storeWords(set)} set`,
    label: "Ends on",
    hint: `At most ${REVIEW_ACCESS_MAX_DAYS} days ahead.`,
    explain: "This set's drivers can sign in with its code until the end of that day. Demo work is made for them while it is on. The other set is not changed.",
  }
}

export function turnOffWords(set: ReviewSet): { title: string; explain: string } {
  return {
    title: `Turn off the ${storeWords(set)} set?`,
    explain: "Its drivers are signed out at once, its review phones are removed, and they can't sign in again until it is turned back on. The other set is not changed.",
  }
}

export function setCodeWords(set: ReviewSet): { title: string; explain: string } {
  return {
    title: `Driver code for the ${storeWords(set)} set`,
    explain: `This is the only time the code is shown. Paste it into ${REVIEW_SETS[set].form} now. Both of this set's drivers sign in with it. Replacing it later signs them out.`,
  }
}

export function unmarkWords(address: string): { title: string; explain: string } {
  return {
    title: `Unmark ${address}?`,
    explain: "It becomes an ordinary account. A driver's code stops working and its demo work is removed.",
  }
}

export function reviewErrorText(err: unknown): string {
  if (!isDomainError(err)) return "That didn't work. Try again."
  const e = err
  // The server's reason, from the problem type (`…/problems/end-too-far`).
  const reason = e.type?.split("/").pop()?.replaceAll("-", "_")
  switch (reason) {
    case "end_too_far":
      return `The end date can be at most ${REVIEW_ACCESS_MAX_DAYS} days ahead.`
    case "end_in_past":
    case "end_invalid":
      return "Choose an end date from today on."
    case "no_account":
      return "No account has that address yet. Run make review-ready, or create it first, then mark it."
    case "unknown_set":
    case "unknown_slot":
      return "There is no such review account."
    case "already_marked":
      return "That account is already marked."
    case "not_marked":
      return "Mark this account first."
  }
  if (e.kind === "forbidden") return "Only an administrator can change review access."
  if (e.kind === "unavailable") return "The service is waking up or unreachable. Try again in a moment."
  return "That didn't work. Try again."
}
