// The warehouse console's own words (134, warehouse spec B). Code names stay `shop`; people read "warehouse". One
// place for every sentence the console says about the day's batch, buying, packing, can't supply, courier parcels and
// returned bags - screens, print sheets and server refusals read them from here.

export const WAREHOUSE_WORDS = {
  appName: "Effy Warehouse",
  courierSendByHand: "Courier - send by hand",
  notOnShelf: "Not on shelf - buy from supplier",
  cantSupply: "Can't supply",
  cantSupplyConfirmTitle: "Can't supply this order?",
  cantSupplyConfirmBody: "This cancels the whole order and refunds the customer in full. This can't be undone.",
  cantSupplyConfirmAction: "Cancel and refund",
  cantSupplyNotePlaceholder: "What happened",
  waitingForRest: "Waiting for the rest of the order",
  addedAfterCutoff: "Added after the cut-off",
  checkShelf: "Check the shelf",
  toBuyOnly: "To buy only",
  closedThatDay: "The warehouse is closed that day",
  pausedThatDay: "The warehouse is paused",
  nothingForDay: "Nothing for this day",
  sent: "Sent by courier",
  markSent: "Mark sent",
  trackingLink: "Tracking link (optional)",
  trackingInvalid: "Paste the full tracking link, starting with https://",
  belongsElsewhere: "This bag belongs to another warehouse",
  notComingBack: "This bag isn't on its way back",
  willRetry: "Will be retried",
  dispose: "Could not deliver - dispose of the goods",
  noneOnShelf: "None on shelf",
  lowOnShelf: "Low on shelf",
  alreadyCancelled: "This order was already cancelled.",
  alreadyLeft: "Part of this order has already left a warehouse, so it can't be cancelled here. Ask Effy.",
} as const;

/** "Not final: orders can still come in until 11:00". */
export function notFinalLine(cutoff: string): string {
  return `Not final: orders can still come in until ${cutoff}`;
}

/** "Fixed at 11:00". */
export function fixedAtLine(cutoff: string): string {
  return `Fixed at ${cutoff}`;
}

/** "Moved to Fri 19 Dec". */
export function movedToLine(day: string): string {
  return `Moved to ${day}`;
}

/** Why a warehouse cannot supply an order: a fixed list (spec 134 correction 2), never a setting. */
export const CANT_SUPPLY_REASONS = ["supplier_out", "damaged", "discontinued", "other"] as const;
export type CantSupplyReason = (typeof CANT_SUPPLY_REASONS)[number];

export const CANT_SUPPLY_REASON_WORDS: Record<CantSupplyReason, string> = {
  supplier_out: "Supplier out of stock",
  damaged: "Damaged or unfit",
  discontinued: "Discontinued",
  other: "Other",
};

/** A note is required with "Other", and is at most this long. */
export const CANT_SUPPLY_NOTE_MAX = 300;

export function isCantSupplyReason(v: unknown): v is CantSupplyReason {
  return typeof v === "string" && (CANT_SUPPLY_REASONS as readonly string[]).includes(v);
}

/** A courier tracking link: the full https address, at most this long. */
export const TRACKING_URL_MAX = 500;

export function isTrackingUrl(v: unknown): v is string {
  if (typeof v !== "string" || v.length > TRACKING_URL_MAX || !v.startsWith("https://")) return false;
  try {
    const u = new URL(v);
    return u.protocol === "https:" && u.hostname.includes(".");
  } catch {
    return false;
  }
}
