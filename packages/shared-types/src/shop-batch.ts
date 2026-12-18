// The warehouse's day (134): its batch, buy list, courier parcels to send and returned bags. Shop-scoped (the staff
// record decides the warehouse; no request carries one). Shapes: specs/134-warehouse-console/contracts/shop-api.md.

import type { OrderAddressDTO } from "./order";
import type { LabelReadDTO, ReadOutcome } from "./parcels";
import type { PackageStatus, PackageStatusView } from "./package-status";
import type { StorageClass } from "./shop-order-console";
import type { CantSupplyReason } from "./warehouse-words";

/** Who takes the package away, in the warehouse's two words. */
export type BatchDeliveredBy = "effy_driver" | "courier";

/** Since the cut-off fixed the batch, this package was added, moved away, or cancelled. */
export type BatchChange =
  | { kind: "added_after_cutoff" }
  | { kind: "moved_away"; toDate: string }
  | { kind: "cancelled" };

export interface ShopBatchPackageDTO {
  fulfillmentId: string;
  orderNumber: string;
  deliveredBy: BatchDeliveredBy;
  /** `driverName` is always null for a warehouse. */
  status: PackageStatusView;
  /** Live bags once any is printed; null before. */
  bagCount: number | null;
  /** This package is Ready and another part of the order is not. */
  waitingForRest: boolean;
  change: BatchChange | null;
}

export interface ShopBatchCountsDTO {
  total: number;
  byStatus: Record<PackageStatus, number>;
  effy: number;
  courier: number;
  waitingForRest: number;
}

/** GET /shop/v1/batch?date=YYYY-MM-DD */
export interface ShopBatchDTO {
  date: string;
  state: "preview" | "fixed";
  /** The day's cut-off, as an instant. */
  cutoffAt: string;
  /** = cutoffAt once the batch is fixed. */
  fixedAt: string | null;
  /** This warehouse that day: closed or paused (its paid orders stay on it). */
  closed: { reason: "closed_day" | "paused" } | null;
  counts: ShopBatchCountsDTO;
  /** Order number ascending; never paged (at most a day's order limit). */
  packages: ShopBatchPackageDTO[];
}

export interface ShopBuyListRowDTO {
  variantId: string;
  productName: string;
  sizeLabel: string | null;
  sku: string | null;
  storage: StorageClass;
  quantity: number;
  /** Over lines whose shelf count was known at payment. */
  toBuy: number;
  /** Lines whose shelf count was not known: "Check the shelf". */
  unknownLines: number;
}

/** GET /shop/v1/batch/buy-list?date=YYYY-MM-DD[&toBuyOnly=true] */
export interface ShopBuyListDTO {
  date: string;
  state: "preview" | "fixed";
  fixedAt: string | null;
  /** Frozen, chilled, ambient; then name. */
  rows: ShopBuyListRowDTO[];
}

export interface CourierToSendDTO {
  fulfillmentId: string;
  orderNumber: string;
  paidAt: string;
  bagCount: number;
  recipientName: string;
  address: OrderAddressDTO;
}

export interface CourierSentDTO {
  fulfillmentId: string;
  orderNumber: string;
  sentAt: string;
  sentBy: string | null;
  trackingUrl: string | null;
}

/** GET /shop/v1/courier */
export interface ShopCourierDTO {
  /** Ready courier packages, oldest paid first. */
  toSend: CourierToSendDTO[];
  /** Sent in the last 14 days, newest first. */
  sent: CourierSentDTO[];
}

/** POST /shop/v1/fulfillments/{id}/courier-sent */
export interface CourierSentRequest {
  trackingUrl?: string | null;
  changeId: string;
}

/** POST /shop/v1/fulfillments/{id}/cant-supply */
export interface CantSupplyRequest {
  reason: CantSupplyReason;
  note?: string | null;
}

export interface CantSupplyResultDTO {
  orderCancelled: true;
  refund: { status: string; amount: string | null };
}

/** POST /shop/v1/returns/scan */
export interface ReturnScanRequest {
  changeId: string;
  reads: LabelReadDTO[];
}

export interface ReturnScanResultDTO {
  reads: Array<{ clientReadId: string; outcome: ReadOutcome; orderNumber: string | null; packageComplete: boolean }>;
}

export interface ReturnComingDTO {
  fulfillmentId: string;
  orderNumber: string;
  attempt: number;
  bagsExpected: number;
  bagsIn: number;
}

export interface ReturnRecentDTO {
  fulfillmentId: string;
  orderNumber: string;
  attempt: number;
  returnedAt: string;
  /** "dispose" = the order could not be delivered after the attempts limit. */
  next: "retry" | "dispose";
}

/** GET /shop/v1/returns */
export interface ShopReturnsDTO {
  coming: ReturnComingDTO[];
  /** Returned in the last 14 days, newest first. */
  recent: ReturnRecentDTO[];
}
