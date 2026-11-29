/**
 * 122 - deleting an account, said once (spec FR-016): what is erased, what is kept and why, the 30 days, and the timeline
 * every screen, page and email of the journey draws. The server sends the lists on the preview; the website, the public
 * page, the help answer and the emails import them; the app has a Kotlin twin of the timeline and dates pinned to
 * `account-deletion.fixtures.json`; `legal-content` fails a privacy policy that says something else.
 *
 * ⚠ Every sentence must be true of the system (034 SC-010): change one only with the code that makes it true.
 * Dates are `YYYY-MM-DD` on Effy's clock, worked out by the server; nothing here reads a clock.
 */

/** From closing to erasure. The customer is told the date, and it is stored, never re-derived. */
export const DELETION_GRACE_DAYS = 30;

/** How long an erased customer's delivery photos stay: in case a payment is disputed. */
export const DELIVERY_PHOTO_DAYS = 180;

export type ErasedItemKey = "profile" | "addresses" | "cards" | "saved" | "cart-points" | "messages";
export type KeptItemKey = "orders" | "photos" | "misuse";

export const ERASED_ITEMS: readonly { key: ErasedItemKey; label: string }[] = [
  { key: "profile", label: "Profile and sign-in" },
  { key: "addresses", label: "Addresses" },
  { key: "cards", label: "Saved cards" },
  { key: "saved", label: "Saved items and lists" },
  { key: "cart-points", label: "Cart and points" },
  { key: "messages", label: "Messages and feedback" },
];

export const KEPT_ITEMS: readonly { key: KeptItemKey; title: string; reason: string }[] = [
  {
    key: "orders",
    title: "Orders, receipts and refunds",
    reason: "Tax rules require it. Your name and street address are removed, except on tax invoices you asked for.",
  },
  {
    key: "photos",
    title: "Delivery photos",
    reason: "Up to 6 months, in case a payment is disputed.",
  },
  {
    key: "misuse",
    title: "Misuse records",
    reason: "Only if an account was barred: a scrambled copy of its email and phone.",
  },
];

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
] as const;

/** "29 December", or "5 January 2027" when its year isn't the reference's. An unreadable date comes back as given. */
export function deletionDate(isoDate: string, reference: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  const month = m ? MONTHS[Number(m[2]) - 1] : undefined;
  if (!m || !month) return isoDate;
  const day = `${Number(m[3])} ${month}`;
  return reference.startsWith(m[1]!) ? day : `${day} ${m[1]}`;
}

export type DeletionStepState = "done" | "now" | "later";

export interface DeletionStep {
  state: DeletionStepState;
  /** What a screen reader says first: the dots carry this only by colour and shape. */
  spoken: "Done" | "Now" | "Later";
  when: string;
  title: string;
  detail: string;
}

const SPOKEN = { done: "Done", now: "Now", later: "Later" } as const;
const step = (state: DeletionStepState, when: string, title: string, detail: string): DeletionStep => ({
  state,
  spoken: SPOKEN[state],
  when,
  title,
  detail,
});

/** Before deleting (`"review"`) and once it is closed (`"closed"`). */
export function deletionTimeline(stage: "review" | "closed", closesOn: string, eraseOn: string): DeletionStep[] {
  const erase = deletionDate(eraseOn, closesOn);
  const close = deletionDate(closesOn, closesOn);
  return [
    stage === "review"
      ? step("now", close, "Your account closes", "You're signed out everywhere. Notifications stop.")
      : step("done", close, "Your account closed", "You're signed out everywhere."),
    step(stage === "review" ? "later" : "now", `Until ${erase}`, "You can change your mind", "Sign in to restore everything."),
    step("later", erase, "Erased for good", "This can't be undone."),
  ];
}

/** The public page's: no account, so no dates. */
export const PUBLIC_DELETION_TIMELINE: readonly DeletionStep[] = [
  step("now", "Straight away", "Your account closes", "You're signed out everywhere."),
  step("later", `For ${DELETION_GRACE_DAYS} days`, "You can change your mind", "Sign in to restore everything."),
  step("later", `After ${DELETION_GRACE_DAYS} days`, "Erased for good", "Within 24 hours of the date."),
];

/** Under the big number: "days left to restore it". On the last day there is no number (0), only the sentence. */
export function daysLeftWords(days: number): string {
  if (days <= 0) return "Today is the last day to restore it";
  return days === 1 ? "day left to restore it" : "days left to restore it";
}

/** The countdown as one spoken sentence. */
export function daysLeftSpoken(days: number): string {
  return days <= 0 ? "Today is the last day to restore it." : `${days} ${daysLeftWords(days)}.`;
}

/** The public page's steps, and the order rule under them. */
export const DELETION_STEPS: readonly string[] = [
  "Sign in and open Account → Privacy & data.",
  "Choose Delete account and check what happens.",
  "Enter the 6-digit code we email you.",
];
export const DELETION_ORDER_RULE =
  "If an order is on its way, you can delete once it's delivered, or 7 days after you placed it at the latest.";

/** The help page's answer. */
export const DELETION_HELP_ANSWER = `From Privacy & data in your account. We confirm it's you with a code by email, and your account closes straight away. You can restore it for ${DELETION_GRACE_DAYS} days by signing in; after that it's erased for good. ${DELETION_ORDER_RULE}`;
