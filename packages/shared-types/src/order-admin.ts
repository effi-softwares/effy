import type { ListPage } from "./list";
/**
 * Back-office order contracts. A separate family from `order.ts` on purpose: these carry shop identity
 * (an operator must see which shop holds which package), and the customer's contract must never learn
 * it. No shared base interface, no `extends`. Money is a 2-dp decimal string.
 */

import type { OrderPaymentSplitDTO } from "./points";
import type { OrderStatus } from "./order";
import type { OrderStage } from "./order-stage";
// The refund vocabulary is shared with the customer contract; what differs is how much is shown (`RefundDTO` vs `CustomerRefundDTO`).
import type {
  RefundDTO,
  RefundRequestDTO,
} from "./refund";
import type { WireInt } from "./cart";
import type { ParcelCustody, ParcelZone } from "./parcels";
import type { DeliveryChoice } from "./delivery";
import type { DeliveryFeeLineDTO } from "./delivery-fee";
import type { DeliveryInstructionsDTO } from "./delivery-instructions";
import type { DeliveryType } from "./delivery-type";
import type { PackageStatus, PackageStatusView } from "./package-status";
import type { CantSupplyReason } from "./warehouse-words";

/** What an order waits on, for the console's work queue. Derived (an Effy package not yet delivered), never stored. */
export type OrderAwaiting = "arrival";
export const ORDER_AWAITING: readonly OrderAwaiting[] = ["arrival"];

/** A row in the back-office order list. */
export interface AdminOrderSummaryDTO {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  /** The customer-facing progress word, server-derived. */
  stage: OrderStage;
  placedAt: string | null;
  customerEmail: string;
  itemCount: number;
  packageCount: number;
  grandTotalAmount: string;
  currency: string;
  /** Null when nothing is outstanding (the order is finished). */
  awaiting: OrderAwaiting | null;
  /** Where the order is, in staff words: its least advanced package (a Problem anywhere wins). Null with no packages yet. */
  statusView: PackageStatusView | null;
  /** Who delivers the order. */
  deliveryType: DeliveryType;
  /** An Effy order's delivery day (yyyy-mm-dd); null for a courier order. */
  deliveryDate: string | null;
}

/** The order list's delivery filter. */
export const ADMIN_ORDER_DELIVERY_FILTERS = ["effy", "courier"] as const;
export type AdminOrderDeliveryFilter = (typeof ADMIN_ORDER_DELIVERY_FILTERS)[number];

/** One shop's portion of an order, as an operator sees it. */
/** One bag of a package as back-office sees it, voided ones included (struck through). */
export interface AdminParcelDTO {
  parcelId: string;
  code: string;
  seq: number;
  /** How many live bags the package has now. */
  of: number;
  zone: ParcelZone;
  voided: boolean;
  printedCount: number;
  custody: ParcelCustody;
}

/** A step a package has reached, and when - in the eight words' order (134). Derived on read from the payment and the
 * package's own state changes (`fulfillment_event`). */
export interface PackageMilestoneDTO {
  status: "preparing" | "ready" | "with_driver" | "delivered" | "sent_by_courier";
  at: string;
}

export interface AdminOrderPackageDTO {
  /** Where this package really is, derived from the dispatch records, not from `status` (which stops at `collected`). */
  statusView: PackageStatusView | null;
  fulfillmentId: string;
  /** The package's permanent code, as printed on its label. */
  packageCode: string;
  /** The package's bags, each with its own label and hand-overs. Optional for older deploys. */
  parcels?: AdminParcelDTO[];
  /** Present here only, never on a customer-facing contract. */
  shopId: string;
  shopName: string;
  status: string;
  itemCount: number;
  subtotalAmount: string;
  /** Who takes this package to the customer. */
  deliveredBy: DeliveryType;
  arrival: PackageArrivalDTO | null;
  /** The driver who has it, while it is with a driver (135); null otherwise. */
  driverName: string | null;
  /** The steps it has reached, oldest first, each once (the latest "ready" when picking was reopened). */
  milestones: PackageMilestoneDTO[];
  /** 134: this warehouse could not supply it - the whole order was cancelled and refunded. Null otherwise. */
  cantSupply: { reason: CantSupplyReason; note: string | null; staffName: string | null; at: string } | null;
  /** 134: sent by courier, by hand, with the link the warehouse gave. Null otherwise. */
  courier: { sentAt: string; trackingUrl: string | null } | null;
}

/** A package's delivery at the door (135: the drop's deliver step). */
export interface PackageArrivalDTO {
  arrivedAt: string;
  /**
   * What the driver captured at the door - for support's "I never got it". `imageUrl` is a short-lived signed link
   * (never public), null for a code or contactless drop or a photo erased with the account.
   */
  proof: DeliveryProofDTO | null;
}

/** A driver's proof of delivery, as staff see it. */
export interface DeliveryProofDTO {
  method: "photo" | "signature" | "code" | "contactless";
  imageUrl: string | null;
  capturedAt: string;
  driverName: string | null;
  /** The driver's own note, staff only. */
  note: string | null;
}

/** An Effy order's route and attempts (135). A courier order has no route and no attempts. */
export interface AdminOrderDeliveryDTO {
  /** The live or latest route it is on; null when it has never been on one. */
  route: { routeId: string; number: WireInt; driverName: string; runTime: string | null } | null;
  /** Failed drops so far. */
  attempts: WireInt;
  attemptsLimit: WireInt;
  /** When it reached the attempts limit ("Could not deliver"); its items are refunded. */
  couldNotDeliverAt: string | null;
}

/** The back-office order detail. */
export interface AdminOrderDetailDTO {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  stage: OrderStage;
  placedAt: string | null;
  createdAt: string;
  /** Who delivers the order. */
  deliveryType: DeliveryType;
  /** The courier estimate as sold; null unless a courier delivers. */
  courierEstimate: string | null;
  /** An Effy order's delivery day (yyyy-mm-dd); null for a courier order. */
  deliveryDate: string | null;
  /** Whether the customer kept the next day or chose a later one; null for a courier order. */
  deliveryChoice: DeliveryChoice | null;
  /** Staff may change the day now: a paid Effy order not with a driver, delivered or cancelled (133). */
  canChangeDay: boolean;
  /** 135: the order's route, its failed attempts and whether it could not be delivered. */
  delivery: AdminOrderDeliveryDTO;
  /** Why the order was cancelled (134): a warehouse couldn't supply it, the customer cancelled, or Effy did; null when not cancelled. */
  cancelCause: "cant_supply" | "customer" | "effy" | null;
  /** The warehouse that couldn't supply it (134); null otherwise. */
  cantSupplyWarehouse: string | null;

  /** Null once the customer was erased (113): there is no customer page to open. */
  customerId: string | null;
  /** Null once the customer was erased (113). */
  customerEmail: string | null;
  /** "Deleted customer" (ERASED_CUSTOMER_WORD) once erased. */
  customerName: string | null;
  /** The customer's paid orders, this one included. */
  customerOrderCount: number;
  /** How the order was paid when points were part of it, and what has come back of each. Absent with no points. */
  paymentSplit?: OrderPaymentSplitDTO;

  items: AdminOrderItemDTO[];
  packages: AdminOrderPackageDTO[];

  itemSubtotalAmount: string;
  deliveryFeeAmount: string;
  /** How `deliveryFeeAmount` was built, exactly as stored at placement. */
  deliveryFeeBreakdown: DeliveryFeeBreakdownDTO;
  discountAmount: string;
  promoCode: string | null;
  /** Each promotion applied, as sold; staff also see its internal name. */
  promotions?: { name: string; headline: string; code: string | null; goodsAmount: string; deliveryAmount: string }[];
  /** What delivery promotions took off the fee. */
  deliveryDiscountAmount?: string;
  grandTotalAmount: string;
  currency: string;

  paymentStatus: string;
  paymentMethod: AdminPaymentMethodDTO | null;

  /** The delivery destination, as snapshotted onto the order at checkout. */
  deliveryAddress: Record<string, unknown>;
  /** Null means "same as delivery"; the console says so. */
  billingAddress: Record<string, unknown> | null;
  /** The customer's instructions to the driver, as given; null when none. Free text: render as a text node. */
  deliveryInstructions?: DeliveryInstructionsDTO | null;

  /** 130: card disputes on this order's payment, newest first; empty when none. Every staff role sees them. */
  disputes: import("./disputes").OrderDisputeSummary[];

  /** True when every package has arrived (a rollup, never a max). */
  finished: boolean;
  awaiting: OrderAwaiting | null;

  /**
   * The refund picture for staff: all five states and their `failureReason` (the customer's view
   * collapses to three with no reason), since the distinction decides whether retrying helps.
   */
  refunds: RefundDTO[];
  /** The sum of every refund not in a terminal failure. */
  refundedAmount: string;
  /** What could still be refunded, computed by the server. Advisory: the issue recomputes it under the row lock. */
  refundableAmount: string;
  /** Per-line remaining units, so the console never offers a refunded unit. */
  refundableLines: RefundableLineDTO[];
  /** Refunds the platform believes are owed but nobody has issued: derived on every read; only a dismissal is stored. */
  /** An open customer request, if there is one. */
  refundRequest: RefundRequestDTO | null;
}

/**
 * The whole of a placed order's delivery charge: which plan priced it, from what, and every step,
 * written once at the intent. Staff only: `plan`, `inputs` and `parts` carry distance, weight and
 * pricing; a customer contract carries `lines` alone. `*Cents` are integer minor units.
 */
export interface DeliveryFeeBreakdownDTO {
  /** 2 since 133: no window or surcharge; courier fees list their parcels. */
  v: 2;
  kind: "effy" | "courier";
  plan: { id: string; name: string };
  inputs: {
    km: number | null;
    grams: WireInt;
    basketCents: WireInt;
  };
  parts: {
    baseCents: WireInt;
    distanceCents: WireInt;
    /** The band the distance fell in; null = the open-ended band (or a courier order). */
    distanceBandUpperKm: number | null;
    weightCents: WireInt;
    weightBandUpperGrams: WireInt | null;
    /** Courier only: each parcel's weight and price (staff only; customers are never told a parcel count). */
    parcels: { share: WireInt; grams: WireInt; baseCents: WireInt; weightCents: WireInt; weightBandUpperGrams: WireInt | null }[] | null;
    rawCents: WireInt;
    roundedCents: WireInt;
    /** Which limit moved the rounded fee, if either did. */
    clamp: "floor" | "cap" | null;
    deliveryCents: WireInt;
    freeApplied: boolean;
    smallOrderCents: WireInt;
    totalCents: WireInt;
  };
  lines: DeliveryFeeLineDTO[];
}

/** A line with units still available to refund. */
export interface RefundableLineDTO {
  orderItemId: string;
  productName: string;
  variantLabel: string | null;
  unitPriceAmount: string;
  /** Remaining units: ordered minus already refunded. */
  quantity: WireInt;
}

/** A line on the order, for the operator. */
export interface AdminOrderItemDTO {
  orderItemId: string;
  productId: string;
  variantId: string;
  productName: string;
  /** The variant's label as sold; null for a product with no options. */
  variantLabel: string | null;
  /** Effy's code for the variant as sold (V + 6). */
  variantCode: string | null;
  /** The shop's own stock code as sold. */
  sku: string | null;
  unitPriceAmount: string;
  quantity: number;
  lineSubtotalAmount: string;
  /** Operator only, like `AdminOrderPackageDTO.shopId`. */
  shopId: string;
  /** The variant's picture as sold (else the product's main one); null with none. */
  imageUrl: string | null;
}

/** How an order was paid. No card data beyond `last4`, ever. */
export interface AdminPaymentMethodDTO {
  type: string;
  brand: string | null;
  last4: string | null;
}

/** The list response. */
/**
 * GET /orders/v1/summary/today: orders placed since midnight on Effy's clock, by who delivers them, today's refunds,
 * and (Overview, 2026-11-05) sales, the same weekday a week ago, where every package is and delivered on time.
 */
export interface AdminOrdersTodayDTO {
  /** The local date the figures are for, `YYYY-MM-DD`. */
  date: string;
  effy: WireInt;
  courier: WireInt;
  refunded: { orders: WireInt; amount: string; currency: string };
  /** Placed today and since cancelled (counted in `effy` / `courier` too). */
  cancelled: WireInt;
  /** The grand total of today's orders still paid. */
  sales: { amount: string; currency: string };
  /** The same weekday a week ago, up to the same time of day: what "vs last Thursday" compares with. */
  lastWeek: { date: string; orders: WireInt; sales: string };
  /** Orders placed and sales, per local hour (0–23): today, and the same weekday a week ago (the whole day). */
  hours: AdminOrdersHourDTO[];
  /**
   * Where every package on today's board is, in the nine words (`packageStatus`): Effy packages for today's
   * delivery day, and courier packages not yet delivered (or delivered today).
   */
  packages: { effy: Record<PackageStatus, WireInt>; courier: Record<PackageStatus, WireInt> };
}

export interface AdminOrdersHourDTO {
  hour: WireInt;
  orders: WireInt;
  sales: string;
  lastWeekOrders: WireInt;
  lastWeekSales: string;
}

/** GET /orders/v1/summary/views: how many orders each saved view holds, under the list's `q`, `deliveryType`, `day` and `open` filters. */
export interface AdminOrderViewCountsDTO {
  all: WireInt;
  arrival: WireInt;
}

/** Back-office Orders (103): a keyset console list. */
export type AdminOrderListResponse = ListPage<AdminOrderSummaryDTO>;

// 133: staff change an Effy order's delivery day.

/** `POST /orders/v1/orders/{orderId}/delivery-day`. */
export interface ChangeDeliveryDayRequest {
  /** yyyy-mm-dd on Effy's clock. */
  day: string;
  /** Why (1-500 characters); kept on the order's record, staff only. */
  reason: string;
  /** The day the page showed; a different day now is 409 `delivery_day_stale`. */
  expectedDay: string;
}

/** Why staff cannot move an order to a day, each said in one line (back-office `errorText.ts`). */
export type ChangeDeliveryDayRefusal =
  | "day_change_not_allowed" | "order_with_driver" | "delivery_day_stale" | "already_that_day" | "day_closed" | "day_out_of_range";

/** `GET /orders/v1/orders/{orderId}/delivery-day/options?from=&to=`: the staff day picker. */
export interface DeliveryDayOptionsDTO {
  days: { day: string; open: boolean; full: boolean }[];
}

/**
 * Pilot fix 25: PUT /orders/v1/orders/{orderId}/delivery-details - staff correct where and how a paid order is delivered,
 * until it is out for delivery. Re-checks coverage against how the order is delivered, requires a phone a driver can
 * call, and keeps the before, the after and the reason.
 */
export interface DeliveryDetailsChangeRequest {
  address: {
    recipientName: string;
    line1: string;
    line2: string | null;
    city: string;
    region: string;
    postalCode: string;
    phone: string;
  };
  instructions: { handover: "leave_at_door" | "meet_at_door" | null; note: string | null };
  /** Why - required, kept with the change. */
  reason: string;
}

/** Refusals, by `code`: `not_paid`, `out_for_delivery`, `coverage_changed` (with `coverage`), `validation_failed`. */
export type DeliveryDetailsRefusal = "not_paid" | "out_for_delivery" | "coverage_changed";
