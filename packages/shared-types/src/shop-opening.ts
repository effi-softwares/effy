/**
 * Pilot fix 29: when a shop is selling. A shop can pause itself (until a time, or until it unpauses) and close on chosen
 * days; back-office sees both and can set or lift either. While a shop is not selling its products are not sold, and while
 * it is paused or closed today it is not visited for collection. Days are Effy's (OPERATING_TZ).
 */
export interface ShopOpeningDTO {
  /** Active, not paused, not closed today: its products are on sale right now. */
  sellingNow: boolean;
  status: "active" | "suspended" | "disabled";
  pause: { since: string; until: string | null; by: "shop" | "effy"; note: string | null } | null;
  /** Today and later, in order. */
  closedDays: { day: string; note: string | null; by: "shop" | "effy" }[];
}

/** PUT - the whole answer: the pause (null = open now) and every closed day from today on. */
export interface ShopOpeningRequest {
  pause: { until: string | null; note: string | null } | null;
  closedDays: { day: string; note: string | null }[];
}

/** Refusals by `code`. A shop cannot lift what Effy set. */
export type ShopOpeningRefusal = "set_by_effy" | "validation_failed";

export const SHOP_OPENING_WORDS = {
  sellingNow: "Open - your products are on sale.",
  paused: "Paused - your products are hidden and no driver is sent.",
  closedToday: "Closed today - your products are hidden and no driver is sent.",
  notActive: "Not selling - Effy has stopped this shop's sales.",
  setByEffy: "Effy set this. Contact Effy to change it.",
} as const;

/** At most this many closed days ahead, and no further ahead than this. */
export const SHOP_CLOSED_DAYS_MAX = 60;
export const SHOP_CLOSED_DAYS_AHEAD = 365;
