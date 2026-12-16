// The live channel's two wire shapes. An update carries the kind of thing that changed and nothing else
// (no id, status, amount or time), so a duplicate, late or reordered one is harmless and a customer's
// says nothing about a shop.

/** Every kind of thing an update may name. The list is closed. */
export const LIVE_KINDS = [
  "orders",
  "stock",
  "attention",
  "work",
  "dispatch",
  "slots",
  "review",
  // A customer's points balance changed (their own channel, and back-office's).
  "points",
  // Where Effy delivers changed. Back-office only: customers re-read when they next ask.
  "coverage",
  // A delivery fee plan was saved or made active. Back-office only: the intent catches a stale quote.
  "pricing",
  // A promotion, a display group or a Home hero slide (126) changed. Back-office only: customers re-read Home whenever shown.
  "promotions",
  // The category tree, the attribute library or an attachment changed (101). Back-office and every shop.
  "taxonomy",
  // A product's sale state or Effy's handling of it changed (102): a hold, a release, an Effy-created product,
  // an import's progress. Back-office and the product's shop.
  "products",
  // A person's notification inbox changed (110): a new notification, or one read, seen or archived. Their own channel
  // (customer, driver), or their shop's, where each operator re-reads their own inbox.
  "inbox",
  // A back-office message was created, changed, or moved on while sending (112). Back-office only.
  "messages",
  // A clean-up ran, or the abandon time changed (113). Back-office only.
  "housekeeping",
  // A back-office team member was added or changed, or the sign-in check ran (119). Back-office only.
  "team",
  // A registered Effy phone, a sign-in on one, or a driver's PIN changed (124). Back-office only.
  "phones",
  // This driver's sign-in was ended from back-office, or their phone removed (124). The driver's own channel: the app
  // re-reads and is refused, so a removed phone signs out at once.
  "phone",
  // Store review access, a review account, a code or the demo work changed (129). Back-office only.
  "reviewers",
  // A card dispute was recorded or moved on, or a refund held for one was settled (130). Back-office only.
  "disputes",
] as const;

export type LiveKind = (typeof LIVE_KINDS)[number];

export function isLiveKind(value: unknown): value is LiveKind {
  return typeof value === "string" && (LIVE_KINDS as readonly string[]).includes(value);
}

/** Reads one received event: anything but a known kind is `null` (a newer backend, not an error). */
export function parseLiveUpdate(raw: string): LiveKind | null {
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null) return null;
    const k = (value as { k?: unknown }).k;
    return isLiveKind(k) ? k : null;
  } catch {
    return null;
  }
}

/** What `GET /{audience}/v1/live` answers. `channelPrefix` is opaque: the client appends `/{epoch}` and nothing else. */
export interface LiveDescriptor {
  /** Host used for the handshake's authorization header. */
  httpHost: string;
  /** Host the socket connects to. */
  realtimeHost: string;
  channelPrefix: string;
  /** Length of an epoch. The channel is `{channelPrefix}/{floor(unix seconds / epochSeconds)}`. */
  epochSeconds: number;
  /** The server's clock (ISO 8601), so a wrong device clock cannot pick the wrong epoch. */
  serverTime: string;
}
