// Settings › Review access's words (129: specs/129-store-review-access/contracts/words.md).
import { isDomainError } from "@effy/api-client"
import { OPERATING_TZ, REVIEW_ACCESS_MAX_DAYS, type ReviewSlot, type ReviewStore } from "@effy/shared-types"

export const STORE_WORDS: Record<ReviewStore, string> = { apple: "App Store", google: "Google Play" }
export const STORE_FORM: Record<ReviewStore, string> = { apple: "App Store Connect", google: "Play Console" }

export const SLOT_WORDS: Record<ReviewSlot, string> = {
  "apple-customer": "Customer app · App Store",
  "google-customer": "Customer app · Google Play",
  "apple-driver": "Driver app · App Store",
  "google-driver": "Driver app · Google Play",
}

export const STATUS_SECTION = {
  title: "Review access",
  description:
    "While it is on, the two review drivers can sign in to the driver app with their code, and demo work is made for them. It turns itself off after the end date.",
}

export const ACCOUNTS_SECTION = {
  title: "Review accounts",
  description:
    "Store reviewers use four accounts: a customer and a driver for each store. Only these four addresses can be marked. Create the drivers in Fleet › Drivers and register the customers in the customer app, then mark them here.",
}

export const PHONES_SECTION = {
  title: "Review phones",
  description:
    "A store reviewer can make their own phone an Effy phone with the setup code, so they can try picking a name and signing in with a PIN. Only the review drivers can sign in on a review phone. Review phones are removed when review access ends.",
}

/** "No setup code yet." / "Set 10 Dec, 5:51 pm." */
export function phoneCodeWords(set: boolean, setAt: string | null): string {
  return set && setAt ? `Set ${whenWords(setAt)}. It works only while review access is on.` : "No setup code yet."
}

/** "2 of 10 set up now." */
export function reviewPhonesWords(n: number, max: number): string {
  return n === 0 ? "None set up now." : `${n} of ${max} set up now.`
}

export const PHONE_CODE_DIALOG = {
  title: "Setup code for review phones",
  explain:
    "This is the only time the code is shown. Paste it into the review notes of both stores now. A new code stops the old one at once; phones already set up stay until review access ends.",
}

export const SIGN_INS_SECTION = {
  title: "Code sign-ins",
  description: "Every sign-in to the driver app with a review code, newest first.",
  empty: "No sign-ins with a review code yet.",
}

export const ORDERS_SECTION = {
  title: "Review orders",
  description:
    "Orders placed by the review customers. They are paid with points, never reach a shop or a driver, and are cancelled with the points returned after a day.",
  empty: "No review orders yet.",
}

/** "On until 20 December 2026." on Effy's clock. */
export function onUntil(endsAt: string): string {
  return `On until ${dayWords(endsAt)}. Store reviewers can sign in.`
}

export const OFF_WORDS = "Off. Store reviewers can't sign in to the driver app."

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

export const TURN_ON = {
  title: "Turn on review access",
  label: "Ends on",
  hint: `At most ${REVIEW_ACCESS_MAX_DAYS} days ahead.`,
  explain: "Review drivers can sign in with their code until the end of that day. Demo work is made for them while it is on.",
}

export const TURN_OFF = {
  title: "Turn off review access?",
  explain: "Review drivers are signed out at once and can't sign in again until it is turned back on.",
}

export function setCodeWords(store: ReviewStore): { title: string; explain: string } {
  return {
    title: `Code for the ${STORE_WORDS[store]} review driver`,
    explain: `This is the only time the code is shown. Paste it into ${STORE_FORM[store]} now. Replacing it later signs this account out.`,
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
      return "No account has that address yet. Create it first, then mark it."
    case "already_marked":
      return "That account is already marked."
    case "not_marked":
      return "Mark this account first."
  }
  if (e.kind === "forbidden") return "Only an administrator can change review access."
  if (e.kind === "unavailable") return "The service is waking up or unreachable. Try again in a moment."
  return "That didn't work. Try again."
}
