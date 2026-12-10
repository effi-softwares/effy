/**
 * Shared driver phones (124, constitution v4.1.0): every word a driver or staff member reads about Effy phones, the PIN
 * rule and the short name "Who's driving?" shows. ONE file: the driver app's `SharedPhoneWords.kt` is pinned to
 * `shared-phones.fixtures.json` (words, `pinProblem` and `shortName` cases), as this file is.
 */

/** `{name}` placeholders are filled by `phoneWords`. Sentence case, Australian English, no emoji. */
export const SHARED_PHONE_WORDS = {
  "setup.prompt": "Is this a shared Effy phone?",
  "setup.explain": "Set it up once with a code from the office. After that, drivers sign in here with their own PIN.",
  "setup.button": "Set up as an Effy phone",
  "scan.heading": "Set up phone",
  "scan.title": "Scan the code shown in back-office",
  "scan.explain": "Ask the office to open Fleet › Phones › Add a phone. The code works once, for 10 minutes.",
  "scan.type": "Type the code instead",
  "scan.typeLabel": "Code from back-office",
  "scan.invalid": "That code didn't work. Ask the office for a new one.",
  "scan.nameTaken": "Another phone already has that name. Ask the office to choose another one.",
  "ready.title": "This is now an Effy phone",
  "ready.explain": "Drivers sign in here by tapping their name and entering their own PIN.",
  "ready.point1.title": "Each driver signs in as themselves",
  "ready.point1.text": "Every step is credited to whoever is signed in.",
  "ready.point2.title": "Locks itself when put away",
  "ready.point2.text": "After 10 minutes away, the driver's PIN opens it again.",
  "ready.point3.title": "End shift hands it over",
  "ready.point3.text": "Signs the driver out, ready for the next one.",
  "ready.continue": "Continue",
  "roster.title": "Who's driving?",
  "roster.explain": "Tap your name, then enter your PIN.",
  "roster.today": "Working today",
  "roster.recent": "Used this phone recently",
  "roster.locked": "PIN locked · use an email code",
  "roster.noPin": "No PIN yet · use an email code",
  "roster.notListed": "I'm not listed",
  "roster.search": "Find your name",
  "roster.failed": "Couldn't get the list of drivers",
  "roster.empty": "Nobody has used this phone yet. Sign in with your work email.",
  "line.collection": "Collection run · {time}",
  "line.delivery": "Delivery round · {time}",
  "line.yesterday": "Here yesterday",
  "line.today": "Here today",
  "line.day": "Here on {day}",
  "line.date": "Here on {date}",
  "pin.enter": "Enter your PIN",
  "pin.signingIn": "Signing you in…",
  "pin.wrong.many": "That PIN isn't right. {n} tries left.",
  "pin.wrong.one": "That PIN isn't right. 1 try left.",
  "pin.forgot": "Forgot your PIN?",
  "pin.back": "Choose someone else",
  "pin.locked.title": "Your PIN is locked",
  "pin.locked.text": "After 5 wrong tries your PIN is locked on every Effy phone. Sign in with an email code to choose a new one, or ask the office to unlock it.",
  "pin.locked.email": "Sign in with an email code",
  "phone.paused.title": "PIN sign-in is paused",
  "phone.paused.text": "Too many wrong PINs were tried on this phone. Try again in {wait}, or sign in with an email code.",
  "choose.step": "Step {n} of 2",
  "choose.title": "Choose your PIN",
  "choose.text": "6 digits. You'll use it to sign in on any Effy phone. Keep it to yourself: work done under your PIN is yours.",
  "confirm.title": "Enter it again",
  "confirm.text": "So we know it's the one you meant.",
  "confirm.mismatch": "Those didn't match. Choose your PIN again.",
  "tooEasy.title": "Choose a PIN that's harder to guess",
  "tooEasy.text": "Avoid one digit repeated (111111), straight runs (123456) and your phone number.",
  "afterEmail.title": "Enter your PIN",
  "afterEmail.text": "Enter your PIN so this phone can unlock without a signal.",
  "afterEmail.forgot": "Forgot it? Choose a new one",
  "change.current": "Enter your current PIN",
  "change.title": "Change your PIN",
  "change.done": "Your PIN is changed.",
  "locked.label": "Locked",
  "locked.prompt": "Enter your PIN to carry on",
  "locked.offline": "No connection. You can still unlock.",
  "locked.switch": "Switch driver",
  "locked.needsSignal": "Too many tries. Connect to the internet to try your PIN again.",
  "account.phone": "Shared Effy phone",
  "account.lock": "Lock phone",
  "account.lockHint": "Locks by itself after 10 minutes away",
  "account.changePin": "Change PIN",
  "account.signOut": "Sign out",
  "endShift.button": "End shift",
  "endShift.hint": "Ends your shift and signs you out for the next driver.",
  "endShift.title": "End your shift?",
  "endShift.text": "You'll be signed out of {phone}. The next driver signs in with their own PIN.",
  "endShift.personal": "You won't be given new work until you start again.",
  "endShift.holding.one": "You still have 1 package",
  "endShift.holding.many": "You still have {n} packages",
  "endShift.holdingText": "Check them in at the hub first. If you end your shift now, they stay in your name.",
  "endShift.anyway": "End shift anyway",
  "endShift.sendsFirst": "They're sent before your shift ends.",
  "endShift.failed": "Your shift hasn't ended",
  "endShift.failedText": "We couldn't end it just now. Try again, or call dispatch.",
  "endShift.sent": "Everything you did has been sent.",
  "endShift.cancel": "Cancel",
  "handover.title.one": "1 step is waiting to be sent",
  "handover.title.many": "{n} steps are waiting to be sent",
  "handover.text": "They're saved on this phone and will be credited to you. Connect to the internet to send them.",
  "handover.retry": "Try again",
  "handover.back": "Back to work",
  "removed.title": "This phone is no longer set up as an Effy phone",
  "removed.text": "The office removed it, so drivers can't sign in here with a PIN. Sign in with your work email, or ask the office to set it up again.",
  "removed.button": "Sign in with work email",
  "signIn.failed": "Couldn't sign you in. Try again.",
  "refused.title": "Some steps weren't recorded",
  "refused.text": "Effy couldn't take these. Tell dispatch before you finish.",
  "refused.continue": "I've told dispatch",
  "error.offline": "No connection. Connect to the internet and try again.",
  "error.unrecognised": "Effy couldn't recognise this phone. Check its date and time are set automatically, then try again.",
  "error.failed": "Something went wrong. Try again.",
} as const

export type SharedPhoneWordKey = keyof typeof SHARED_PHONE_WORDS

/** The words for `key`, each `{name}` replaced from `vars` (a missing value stays visible, so a test catches it). */
export function phoneWords(key: SharedPhoneWordKey, vars: Record<string, string | number> = {}): string {
  return SHARED_PHONE_WORDS[key].replace(/\{(\w+)\}/g, (whole, name: string) => (name in vars ? String(vars[name]) : whole))
}

/** Back-office words that are not on the design's pages. */
export const PHONE_ERROR_WORDS = {
  phone_name_taken: "Another phone already has that name.",
  pin_not_locked: "This PIN isn't locked.",
} as const

/** The emails a driver gets about their PIN. Never the PIN. */
export const DRIVER_PIN_EMAILS = {
  driver_pin_set: {
    heading: "Your Effy PIN was set",
    line: "You can now sign in on Effy phones with your PIN. If this wasn't you, call dispatch.",
  },
  driver_pin_changed: {
    heading: "Your Effy PIN was changed",
    line: "Your PIN for signing in on Effy phones was changed. If this wasn't you, call dispatch.",
  },
  driver_pin_cleared: {
    heading: "Your Effy PIN was cleared",
    line: "The office cleared your PIN. Next time you sign in on an Effy phone, use an email code and choose a new PIN.",
  },
} as const

/** How long ago a phone reached Effy: "Just now", "6 min ago", "3 h ago", "Yesterday", "16 days ago". */
export function phoneDayWords(at: Date, now: Date): string {
  const minutes = Math.floor((now.getTime() - at.getTime()) / 60_000)
  if (minutes < 2) return "Just now"
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.floor(hours / 24)
  return days === 1 ? "Yesterday" : `${days} days ago`
}

// ── The PIN rule ──────────────────────────────────────────────────────────────────────────────────────────────

export const PIN_LENGTH = 6

export type PinProblem = "length" | "repeated" | "sequence" | "phone"

/**
 * Why a chosen PIN is refused, or null. Not six digits; one digit six times; each digit one more (or one less)
 * than the last; the last six digits of the driver's contact phone. The server applies it on every write; the app
 * applies it before sending, with the same words.
 */
export function pinProblem(pin: string, contactPhone?: string | null): PinProblem | null {
  if (!new RegExp(`^[0-9]{${PIN_LENGTH}}$`).test(pin)) return "length"
  const d = [...pin].map(Number)
  if (d.every((x) => x === d[0])) return "repeated"
  const steps = d.slice(1).map((x, i) => x - d[i]!)
  if (steps.every((s) => s === 1) || steps.every((s) => s === -1)) return "sequence"
  const phoneDigits = (contactPhone ?? "").replace(/\D/g, "")
  if (phoneDigits.length >= PIN_LENGTH && phoneDigits.slice(-PIN_LENGTH) === pin) return "phone"
  return null
}

// ── Names on "Who's driving?" ────────────────────────────────────────────────────────────────────────────────

function words(name: string): string[] {
  return name.trim().split(/\s+/).filter(Boolean)
}

function short(name: string): string {
  const w = words(name)
  if (w.length <= 1) return w[0] ?? ""
  // "T D." would be only letters: someone entered with an initial for a first name keeps all of it.
  if (w[0]!.replace(/\./g, "").length < 2) return w.join(" ")
  return `${w[0]} ${w[w.length - 1]![0]!.toUpperCase()}.`
}

/** "Priya Sharma" → "Priya S."; never only letters ("T Van Driver" stays whole); the full name when another listed person has the same short name; one word → itself. */
export function shortName(name: string, others: readonly string[] = []): string {
  const mine = short(name)
  const clash = others.some((o) => o.trim() !== name.trim() && short(o) === mine)
  return clash ? words(name).join(" ") : mine
}

/** "Priya Sharma" → "PS"; one word → its first letter. */
export function initialsOf(name: string): string {
  const w = words(name)
  if (w.length === 0) return ""
  if (w.length === 1) return w[0]![0]!.toUpperCase()
  return `${w[0]![0]}${w[w.length - 1]![0]}`.toUpperCase()
}

// ── Wire shapes ──────────────────────────────────────────────────────────────────────────────────────────────

export type PhoneSessionMethod = "pin" | "email_code"
export type PhoneSessionEndReason = "end_shift" | "switch_driver" | "overnight" | "phone_removed" | "driver_suspended" | "pin_tries"
export type PhoneRemovedReason = "lost" | "retired" | "other"

/** One person on "Who's driving?". No email, phone number or address. */
export interface RosterPerson {
  driverId: string
  shortName: string
  initials: string
  /** The picture they chose (125), or null: their initials stand in. */
  avatar: string | null
  /** Already in words: "Collection run · 08:30", "Here yesterday". */
  line: string
  hasPin: boolean
  pinLocked: boolean
  group: "today" | "recent"
}

export interface RosterResponse {
  phone: { id: string; name: string }
  /** ISO time PIN sign-in is paused until on this phone, or null. */
  pausedUntil: string | null
  people: RosterPerson[]
}

export interface PhoneRegisterRequest {
  code: string
  publicKey: string
  platform: "android" | "ios"
  model?: string
  osVersion?: string
  appVersion?: string
}

export interface PhoneSignInResponse {
  username: string
  ticket: string
}

export interface PhoneSessionStartResponse {
  sessionId: string
  endsAt: string
  needsPin: "choose" | "enter" | null
}

export interface PhoneSignedIn {
  driverId: string
  name: string
  initials: string
  since: string
  method: PhoneSessionMethod
}

export interface PhoneRow {
  id: string
  name: string
  model: string | null
  platform: "android" | "ios"
  appVersion: string | null
  signedIn: PhoneSignedIn | null
  lastSeenAt: string
  registeredAt: string
  registeredBy: string
  removedAt: string | null
  /** Not seen for 7 days. */
  stale: boolean
  /** A store reviewer's phone (129 A): only review drivers sign in on it; removed when review access ends. */
  review: boolean
}

export interface PhoneRecord extends PhoneRow {
  osVersion: string | null
  removedBy: string | null
  removedReason: PhoneRemovedReason | null
  revision: number
  wrongPinsToday: number
}

export interface PhoneSessionRow {
  id: string
  driver: { id: string; name: string; initials: string }
  startedAt: string
  endedAt: string | null
  method: PhoneSessionMethod
  endReason: PhoneSessionEndReason | null
}

export interface PhoneCodeCreated {
  codeId: string
  /** Nine characters, shown once: "K7P4QX2MN". */
  code: string
  /** What the QR code carries: "effy-phone:1:<code>". */
  qr: string
  expiresAt: string
}

export interface PhoneCodeState {
  state: "waiting" | "used" | "cancelled" | "expired"
  phoneId: string | null
}

export interface DriverPinState {
  state: "none" | "set" | "locked"
  changedAt: string | null
  lockedAt: string | null
  lockedPhone: { id: string; name: string } | null
}

export interface DriverPhoneSession {
  phoneId: string
  phoneName: string
  since: string
}

/** The QR payload's prefix; the app refuses anything else. */
export const PHONE_QR_PREFIX = "effy-phone:1:"

/** Code alphabet: no 0/O, 1/I/L, U. Nine characters, shown in threes. */
export const PHONE_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ"
export const PHONE_CODE_LENGTH = 9

/** "K7P4QX2MN" → "K7P 4QX 2MN". */
export function formatPhoneCode(code: string): string {
  return code.replace(/(.{3})(?=.)/g, "$1 ")
}

/** What a person typed or scanned → the code, or null. Spaces and case are forgiven; nothing else is. */
export function normalisePhoneCode(input: string): string | null {
  const raw = input.startsWith(PHONE_QR_PREFIX) ? input.slice(PHONE_QR_PREFIX.length) : input
  const code = raw.replace(/\s+/g, "").toUpperCase()
  if (code.length !== PHONE_CODE_LENGTH) return null
  return [...code].every((c) => PHONE_CODE_ALPHABET.includes(c)) ? code : null
}
