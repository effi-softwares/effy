import type { ParcelZone, ShopLabelCommonDTO, ShopParcelLabelDTO, StorageClass } from "@effy/shared-types";
// The order console's routes (`/shop/v1/orders…`) carry the order's money by operator decision; the
// pick routes (`fulfillments/`) do not, and the two modules stay separate so that rule cannot leak. No
// request type carries a shop id, and nothing names the payer's address (the address guard reads this directory).

import type { CantSupplyReason, PackageStatusView } from "@effy/shared-types";
import type { FulfillmentDelivery, FulfillmentStatus } from "../fulfillments/types";

export type OrderTab = "all" | "new" | "picking" | "ready_for_pickup" | "left" | "delivered" | "cancelled";

export const ORDER_TABS: readonly OrderTab[] = ["all", "new", "picking", "ready_for_pickup", "left", "delivered", "cancelled"];

/** The stored states each tab holds (134: `shop-order-console.ts` says which). */
export const TAB_STATUSES: Record<Exclude<OrderTab, "all">, readonly FulfillmentStatus[]> = {
  new: ["pending", "received"],
  picking: ["picking"],
  ready_for_pickup: ["ready_for_pickup", "returned"],
  left: ["with_driver", "returning", "sent_by_courier", "could_not_deliver"],
  delivered: ["delivered"],
  cancelled: ["cant_supply", "withdrawn"],
};

export type PaymentState = "paid" | "refund_pending" | "partially_refunded" | "refunded";
export const PAYMENT_STATES: readonly PaymentState[] = [
  "paid",
  "refund_pending",
  "partially_refunded",
  "refunded",
];

export type DeliveredByFilter = "any" | "effy_driver" | "courier";
export const DELIVERED_BY_FILTERS: readonly DeliveredByFilter[] = ["any", "effy_driver", "courier"];

export type Range = "any" | "today" | "7d" | "30d";
export const RANGES: readonly Range[] = ["any", "today", "7d", "30d"];

export type SortKey = "day" | "placed" | "number" | "customer" | "items" | "total" | "moved";
export const SORT_KEYS: readonly SortKey[] = ["day", "placed", "number", "customer", "items", "total", "moved"];

/** Fully defaulted; nothing here is optional. */
export interface OrderListQuery {
  tab: OrderTab;
  q: string;
  /** One batch day (YYYY-MM-DD), or null for every day. */
  day: string | null;
  payment: PaymentState | "any";
  deliveredBy: DeliveredByFilter;
  range: Range;
  /** Only what has left the warehouse: still on its way, or delivered today. */
  leftShop: boolean;
  sort: SortKey;
  dir: "asc" | "desc";
  page: number;
  pageSize: number;
}

export interface OrderRow {
  id: string;
  orderNumber: string;
  customerName: string;
  placedAt: Date;
  status: FulfillmentStatus;
  /** When `status` last changed. */
  movedAt: Date;
  /** Warehouse audience: never a driver's name. */
  statusView: PackageStatusView;
  itemCount: number;
  gatheredCount: number;
  /** The only thing a warehouse is told about delivery. */
  deliveredBy: "effy_driver" | "courier";
  /** The batch day (YYYY-MM-DD). */
  deliveryDay: string;
  waitingForRest: boolean;
  payment: PaymentState;
  total: string;
  currency: string;
  tags: string[];
  /** "Eggs ×2, Oat milk ×1": this shop's lines. */
  itemsSummary: string;
}

export interface OrderList {
  items: OrderRow[];
  total: number;
  page: number;
  pageSize: number;
  counts: Record<OrderTab, number>;
}

export interface OrderLine {
  orderItemId: string;
  name: string;
  /** As sold; null with no options. */
  variantLabel: string | null;
  /** Effy's code as sold. */
  variantCode: string | null;
  sku: string | null;
  /** As sold. */
  gtin: string | null;
  imageUrl: string | null;
  orderedQuantity: number;
  gatheredQuantity: number;
  /** Not on the shelf at payment; null when the shelf count was not known. */
  toBuyQuantity: number | null;
  refundedQuantity: number;
  unitPrice: string;
  lineTotal: string;
  pickNote: string | null;
  /** Ambient, chilled or frozen as sold (099). */
  storageClass: StorageClass;
}

export interface OrderRefund {
  id: string;
  amount: string;
  status: "submitting" | "submitted" | "succeeded" | "failed" | "refused" | "held";
  reason: "item_not_supplied" | "item_unusable" | "order_cancelled" | "goodwill" | "external";
  actorKind: "back_office" | "customer" | "shop" | "system";
  actorLabel: string | null;
  createdAt: Date;
}

export interface OrderNote {
  id: string;
  body: string;
  authorLabel: string | null;
  createdAt: Date;
}

export interface OrderDetail {
  id: string;
  orderId: string;
  orderNumber: string;
  placedAt: Date;
  status: FulfillmentStatus;
  statusView: PackageStatusView;
  stateChangedAt: Date;
  /** The batch day (YYYY-MM-DD). */
  deliveryDay: string;
  /** The only thing a warehouse is told about delivery. */
  deliveredBy: "effy_driver" | "courier";
  waitingForRest: boolean;
  delivery: FulfillmentDelivery;
  parcels: ShopParcelLabelDTO[];
  labelCommon: ShopLabelCommonDTO;
  zonesNeeded: ParcelZone[];
  /** Every bag must be scanned as packed before ready. */
  packScanRequired: boolean;
  lines: OrderLine[];
  money: {
    currency: string;
    shopSubtotal: string;
    itemSubtotal: string;
    discount: string;
    total: string;
    refunded: string;
    refundPending: string;
    net: string;
  };
  payment: {
    state: PaymentState;
    methodType: string | null;
    methodBrand: string | null;
    methodLast4: string | null;
    amount: string;
    paidAt: Date | null;
  };
  refunds: OrderRefund[];
  handoff: {
    deliveredAt: Date | null;
    cantSupply: { reason: CantSupplyReason; note: string | null; by: string | null; at: Date } | null;
    courier: { sentAt: Date; sentBy: string | null; trackingUrl: string | null } | null;
  };
  tags: string[];
  notes: OrderNote[];
}

export interface ActivityEntry {
  id: string;
  at: Date;
  title: string;
  actorLabel: string | null;
  /** Something the customer will not get. */
  tone: "strong" | "quiet" | "negative";
}

/** Mirrored from `@effy/shared-types` so the console refuses exactly what this refuses. */
export { SHOP_ORDER_NOTE_MAX_LENGTH, SHOP_ORDER_TAG_MAX, SHOP_ORDER_TAG_MAX_LENGTH } from "@effy/shared-types";
