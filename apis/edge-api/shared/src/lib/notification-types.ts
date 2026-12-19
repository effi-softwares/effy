/**
 * The shop audience's notification types, shared by the preferences routes, the attention evaluator
 * and the copy catalogue. `label` is what the settings screen says ("New orders"); `title` is the
 * banner's ("New order to pick"), owned by `worker/copy.ts`.
 */

export type ShopNotificationType =
  | "shop_new_order"
  | "shop_awaiting_pick"
  | "shop_out_of_stock"
  | "shop_low_stock"
  | "shop_order_cancelled"
  // 135: a bag wasn't at the warehouse when the driver came for it.
  | "shop_bag_missing"
  // Effy's review decision on a submitted or changed product.
  | "shop_product_approved"
  | "shop_product_sent_back"
  // Effy's own handling of the shop's products (102).
  | "shop_product_held"
  | "shop_product_released"
  | "shop_product_added_by_effy"
  | "shop_products_imported";

export interface ShopNotificationTypeInfo {
  type: ShopNotificationType;
  /** What the settings screen calls it. */
  label: string;
  /** Coalescing in the console's service worker; matches the catalogue's `group` (`@effy/edge-shared/notifications`). */
  group: "orders" | "attention";
  /** Where the settings screen lists it. Display only; `group` decides coalescing. */
  section: "orders" | "stock" | "refunds" | "effy";
  /** A rendering hint, never the gate: the evaluator filters by the platform record at enqueue. */
  requiresRole?: "shop_manager";
}

export const SHOP_NOTIFICATION_TYPES: readonly ShopNotificationTypeInfo[] = [
  {
    type: "shop_new_order",
    label: "New orders",
    group: "orders",
    section: "orders",
  },
  {
    type: "shop_awaiting_pick",
    label: "Orders waiting to be picked",
    group: "attention",
    section: "orders",
  },
  {
    type: "shop_out_of_stock",
    label: "Products with none on the shelf",
    group: "attention",
    section: "stock",
  },
  {
    type: "shop_low_stock",
    label: "Products low on the shelf",
    group: "attention",
    section: "stock",
  },
  {
    type: "shop_order_cancelled",
    label: "Orders cancelled",
    group: "orders",
    section: "orders",
  },
  {
    type: "shop_bag_missing",
    label: "Bags not found at pickup",
    group: "attention",
    section: "orders",
  },
  // Raised by a review decision; grouped with attention because they coalesce the same way.
  {
    type: "shop_product_approved",
    label: "Products approved by Effy",
    group: "attention",
    section: "effy",
  },
  {
    type: "shop_product_sent_back",
    label: "Products sent back by Effy",
    group: "attention",
    section: "effy",
  },
  {
    type: "shop_product_held",
    label: "Products held by Effy",
    group: "attention",
    section: "effy",
  },
  {
    type: "shop_product_released",
    label: "Products released by Effy",
    group: "attention",
    section: "effy",
  },
  {
    type: "shop_product_added_by_effy",
    label: "Products added by Effy",
    group: "attention",
    section: "effy",
  },
  {
    type: "shop_products_imported",
    label: "Product lists imported by Effy",
    group: "attention",
    section: "effy",
  },
];

export const KNOWN_SHOP_NOTIFICATION_TYPES: readonly ShopNotificationType[] =
  SHOP_NOTIFICATION_TYPES.map((t) => t.type);

/** Three conditions, three types, independently mutable (134: the refund proposal is gone with "packed short"). */
export type AttentionKind = "awaiting_pick" | "out_of_stock" | "low_stock";

export const ATTENTION_TYPE: Record<AttentionKind, ShopNotificationType> = {
  awaiting_pick: "shop_awaiting_pick",
  out_of_stock: "shop_out_of_stock",
  low_stock: "shop_low_stock",
};
