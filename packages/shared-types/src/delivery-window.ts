/**
 * A delivery window as two instants: ONLY for the driver app's wire contract, which spec C replaces with routes
 * (C-18..C-20). Nothing customer-, shop- or staff-facing has a window since 133.
 */

/** A delivery window, as two instants. */
export interface DeliveryWindow {
  /** ISO-8601 instant. */
  startAt: string;
  /** ISO-8601 instant. */
  endAt: string;
}
