// Where a package is: one short list of eight words, the same on every staff screen and in the driver app (which
// shows the server's `word`). Read from the package's own stored state by `packageStatus` in @effy/edge-shared - never
// mapped again by a client. `package-status.guard.test.ts` fails if an app maps stored states to words another way.
// The customer's one-word stage is a separate, coarser view (order-stage.ts).

export type PackageStatus =
  | "preparing"
  | "ready"
  | "with_driver"
  | "returning"
  | "delivered"
  | "sent_by_courier"
  | "could_not_deliver"
  | "cancelled";

/** Least → most advanced: what an order row shows is its least advanced live package. */
export const PACKAGE_STATUSES: readonly PackageStatus[] = [
  "preparing",
  "ready",
  "with_driver",
  "returning",
  "delivered",
  "sent_by_courier",
  "could_not_deliver",
  "cancelled",
];

/** The word every staff screen shows. */
export const STATUS_WORD: Record<PackageStatus, string> = {
  preparing: "Preparing",
  ready: "Ready",
  with_driver: "With driver",
  returning: "Returning",
  delivered: "Delivered",
  sent_by_courier: "Sent by courier",
  could_not_deliver: "Could not deliver",
  cancelled: "Cancelled",
};

/**
 * How the pill is coloured - the platform's closed status mapping: in progress → brand, complete → success,
 * waiting/at-risk → warning, failed → destructive, inert → muted. Always shown with the word; the tone only reinforces it.
 */
export const STATUS_TONE: Record<PackageStatus, "brand" | "success" | "warning" | "destructive" | "muted"> = {
  preparing: "muted",
  ready: "warning",
  with_driver: "brand",
  returning: "warning",
  delivered: "success",
  sent_by_courier: "success",
  could_not_deliver: "destructive",
  cancelled: "muted",
};

/** A package's status as a screen shows it. */
export interface PackageStatusView {
  status: PackageStatus;
  /** `STATUS_WORD[status]` - sent so a client that cannot import this file (the driver app) shows the same word. */
  word: string;
  /** One line beside the word ("Couldn't supply", "Back from a failed delivery"); null when the word says it all. */
  detail: string | null;
  /** The driver holding it, for `with_driver` (spec C). Staff only: the shop service always sends null. */
  driverName: string | null;
}

/** The least advanced of several packages - what an order row shows. Cancelled only when every package is. */
export function leastAdvanced(views: readonly PackageStatusView[]): PackageStatusView | null {
  if (views.length === 0) return null;
  const live = views.filter((v) => v.status !== "cancelled");
  if (live.length === 0) return views[0]!;
  return [...live].sort((a, b) => PACKAGE_STATUSES.indexOf(a.status) - PACKAGE_STATUSES.indexOf(b.status))[0]!;
}
