import type {
  AdminOrderDetailDTO,
  AdminOrderItemDTO,
  AdminOrderPackageDTO,
  AdminOrderSummaryDTO,
  AdminPaymentMethodDTO,
  PackageMilestoneDTO,
  OrderAwaiting,
  OrderStatus,
  RefundDTO,
  RefundRequestDTO,
} from "@effy/shared-types";

import { COUNTED_REFUND_STATUSES, imageUrlOrNull, keysetListPage, orderStages, packageStatuses, query, stageFor, type Queryable } from "@effy/edge-shared";
import type { CantSupplyReason, ListPage } from "@effy/shared-types";

import type { OrderListRequest } from "./list";
import { PACKAGE_STATUSES, type PackageStatus, leastAdvanced, parcelCustodyOf, type PackageStatusView, type ParcelZone, ERASED_CUSTOMER_WORD } from "@effy/shared-types";

import * as refundRepo from "./refunds";
import { disputesForOrder } from "../disputes/service";
import * as repo from "./repository";

// The stage word and refund statuses come from the shared library, as the shopper's page does.
export { COUNTED_REFUND_STATUSES, orderStages, stageFor };

/** A package still on its way. (134: can't supply refunds at once, so nothing waits on a refund decision.) */
function awaitingFor(arrival: number): OrderAwaiting | null {
  return arrival > 0 ? "arrival" : null;
}

/** Through `query`, so container tests ask their own database. */
const db: Queryable = { query: (text, values) => query(text, values) };

export function toSummary(
  row: repo.OrderSummaryRow,
  statuses: ReadonlyMap<string, PackageStatusView> = new Map(),
  /** The customer's word for each order (pilot fix 16); absent falls back to the coarse rule. */
  stages: ReadonlyMap<string, import("@effy/shared-types").OrderStage> = new Map(),
): AdminOrderSummaryDTO {
  const ids = row.package_ids ?? [];
  const views = ids.flatMap((id) => {
    const v = statuses.get(id);
    return v ? [v] : [];
  });
  return {
    deliveryType: row.delivery_type,
    deliveryDate: row.delivery_type === "effy" ? row.delivery_date : null,
    // The least advanced package's status.
    statusView: leastAdvanced(views),
    id: row.id,
    orderNumber: row.order_number,
    status: row.status as OrderStatus,
    stage: stages.get(row.id) ?? stageFor(row.statuses),
    placedAt: row.placed_at ? row.placed_at.toISOString() : null,
    customerEmail: row.customer_email,
    itemCount: row.item_count,
    packageCount: row.package_count,
    grandTotalAmount: row.grand_total_amount,
    currency: row.currency,
    awaiting: awaitingFor(row.awaiting_arrival),
  };
}

export async function orderViewCounts(
  filters: repo.ListParams,
): Promise<import("@effy/shared-types").AdminOrderViewCountsDTO> {
  const r = await repo.viewCounts(filters);
  return {
    all: Number(r.total),
    arrival: Number(r.arrival),
  };
}

export async function ordersToday(): Promise<import("@effy/shared-types").AdminOrdersTodayDTO> {
  const [r, f, hours, board] = await Promise.all([
    repo.today(COUNTED_REFUND_STATUSES),
    repo.todayFigures(),
    repo.todayHours(),
    repo.boardPackages(),
  ]);
  const statuses = await packageStatuses(db, board.map((p) => p.id));
  const counts = () => Object.fromEntries(PACKAGE_STATUSES.map((s) => [s, 0])) as Record<PackageStatus, number>;
  const packages = { effy: counts(), courier: counts() };
  for (const p of board) {
    const v = statuses.get(p.id);
    if (v) packages[p.delivered_by][v.status] += 1;
  }
  const money2 = (v: string | number) => Number(v).toFixed(2);
  const hour = (h: number, today: boolean) => hours.find((x) => x.hour === h && x.today === today);
  return {
    date: r.date,
    effy: Number(r.effy),
    courier: Number(r.courier),
    refunded: { orders: Number(r.refunded_orders), amount: Number(r.refunded_amount).toFixed(2), currency: "AUD" },
    cancelled: Number(f.cancelled),
    sales: { amount: money2(f.sales), currency: "AUD" },
    lastWeek: { date: f.last_week_date, orders: Number(f.last_week_orders), sales: money2(f.last_week_sales) },
    hours: Array.from({ length: 24 }, (_, h) => ({
      hour: h,
      orders: Number(hour(h, true)?.orders ?? 0),
      sales: money2(hour(h, true)?.sales ?? 0),
      lastWeekOrders: Number(hour(h, false)?.orders ?? 0),
      lastWeekSales: money2(hour(h, false)?.sales ?? 0),
    })),
    packages,
  };
}

/** One page of the Orders list (103): keyset-paged, with a capped count of everything it holds. */
export async function listOrders(req: OrderListRequest): Promise<ListPage<AdminOrderSummaryDTO>> {
  const [rows, count] = await Promise.all([repo.list(req), repo.countList(req)]);
  const page = rows.slice(0, req.pageSize);
  const ids = page.flatMap((r) => r.package_ids ?? []);
  const [statuses, stages] = await Promise.all([packageStatuses(db, ids), orderStages(db, page.map((r) => r.id))]);
  return keysetListPage(rows, req, count, (r) => toSummary(r, statuses, stages));
}

export function toPackage(row: repo.PackageRow, statusView: PackageStatusView | null = null): AdminOrderPackageDTO {
  return {
    statusView,
    milestones: [],
    cantSupply: row.cant_supply_reason
      ? {
        reason: row.cant_supply_reason as CantSupplyReason,
        note: row.cant_supply_note,
        staffName: row.cant_supply_by,
        at: (row.cant_supply_at ?? new Date(0)).toISOString(),
      }
      : null,
    courier: row.courier_sent_at ? { sentAt: row.courier_sent_at.toISOString(), trackingUrl: row.courier_tracking_url } : null,
    fulfillmentId: row.fulfillment_id,
    packageCode: row.package_code,
    shopId: row.shop_id,
    shopName: row.shop_name,
    status: row.status,
    itemCount: row.item_count,
    subtotalAmount: row.subtotal_amount,
    deliveredBy: row.delivered_by,
    arrival: row.arrival_at ? { arrivedAt: row.arrival_at.toISOString(), proof: null } : null,
    driverName: row.driver_name,
  };
}

/** Pilot fix 23: the arrival carries the driver's proof, when a driver captured it. */
export function withProof(pkg: AdminOrderPackageDTO, row: repo.PackageRow, imageUrl: string | null): AdminOrderPackageDTO {
  if (!pkg.arrival || !row.proof_method || !row.proof_at) return pkg;
  return {
    ...pkg,
    arrival: {
      ...pkg.arrival,
      proof: { method: row.proof_method, imageUrl, capturedAt: row.proof_at.toISOString(), driverName: row.proof_driver, note: row.proof_note },
    },
  };
}

/** A package's steps in the nine words' order, each it has reached. */
export function toMilestones(row: repo.MilestoneRow | undefined): PackageMilestoneDTO[] {
  if (!row) return [];
  const steps: [PackageMilestoneDTO["status"], Date | null][] = [
    ["preparing", row.placed_at],
    ["ready", row.ready_at],
    ["with_driver", row.with_driver_at],
    ["sent_by_courier", row.sent_at],
    ["delivered", row.delivered_at],
  ];
  return steps.filter(([, at]) => at !== null).map(([status, at]) => ({ status, at: at!.toISOString() }));
}

async function toItem(row: repo.OrderItemRow): Promise<AdminOrderItemDTO> {
  return {
    orderItemId: row.order_item_id,
    productId: row.product_id,
    variantId: row.variant_id,
    productName: row.product_name,
    variantLabel: row.variant_label,
    variantCode: row.variant_code,
    sku: row.sku,
    unitPriceAmount: row.unit_price_amount,
    quantity: row.quantity,
    lineSubtotalAmount: row.line_subtotal_amount,
    shopId: row.shop_id,
    imageUrl: await imageUrlOrNull(row.image_key),
  };
}

function toPaymentMethod(row: repo.OrderDetailRow): AdminPaymentMethodDTO | null {
  // Absent when not captured; the console omits the line.
  if (!row.method_type) return null;
  return { type: row.method_type, brand: row.method_brand, last4: row.method_last4 };
}

export async function getOrder(orderId: string): Promise<AdminOrderDetailDTO | null> {
  const order = await repo.findOrder(orderId);
  if (!order) return null;

  // In parallel: each RDS hop is ~135 ms.
  const [itemRows, packageRows, refundRows, refundLineRows, requestRow, disputes] =
    await Promise.all([
      repo.items(orderId),
      repo.packages(orderId),
      refundRepo.refunds(orderId),
      refundRepo.refundLines(orderId),
      refundRepo.refundRequest(orderId),
      disputesForOrder(orderId),
    ]);
  // A second hop, only when an open request exists.
  const requestItemRows = requestRow ? await refundRepo.refundRequestItems(requestRow.request_id) : [];

  const pkgIds = packageRows.map((p) => p.fulfillment_id);
  // Its history - packing, hand-overs, moves, courier steps - is the activity log (104), not part of this read.
  const [statusById, parcelRows, milestoneRows, customerOrderCount, items] = await Promise.all([
    packageStatuses(db, pkgIds),
    repo.parcels(pkgIds),
    repo.milestones(pkgIds),
    repo.paidOrderCount(order.customer_id),
    Promise.all(itemRows.map(toItem)),
  ]);
  // Pilot fix 23: the door's photo or signature, through a short-lived signed link.
  const proofUrls = new Map(await Promise.all(packageRows.map(async (p) => [p.fulfillment_id, await imageUrlOrNull(p.proof_media_key)] as const)));
  const packages = packageRows.map((p) => ({
    ...withProof(toPackage(p, statusById.get(p.fulfillment_id) ?? null), p, proofUrls.get(p.fulfillment_id) ?? null),
    milestones: toMilestones(milestoneRows.find((m) => m.package_id === p.fulfillment_id)),
    parcels: parcelRows
      .filter((b) => b.package_id === p.fulfillment_id)
      .map((b) => ({
        parcelId: b.parcel_id,
        code: b.parcel_code,
        seq: Number(b.seq),
        of: Number(b.of),
        zone: b.zone as ParcelZone,
        voided: b.voided,
        printedCount: Number(b.print_count),
        custody: parcelCustodyOf(b.last_step),
      })),
  }));
  const statuses = packageRows.map((p) => p.status);
  // 134: why it was cancelled, said once for the whole order - a warehouse's Can't supply names that warehouse.
  const notSupplied = packageRows.find((p) => p.status === "cant_supply") ?? null;
  const cancelCause = notSupplied ? ("cant_supply" as const) : order.status === "canceled" ? await cancelledBy(order.id) : null;
  const awaitingArrival = packageRows.filter((p) => !["delivered", "sent_by_courier", "cant_supply", "withdrawn"].includes(p.status)).length;
  const delivery = await repo.deliveryOf(order.id);

  return {
    id: order.id,
    orderNumber: order.order_number,
    status: order.status as OrderStatus,
    // The customer's word, exactly as their order page says it (pilot fix 16).
    stage: (await orderStages(db, [order.id])).get(order.id) ?? stageFor(statuses),
    placedAt: order.placed_at ? order.placed_at.toISOString() : null,
    createdAt: order.created_at.toISOString(),
    deliveryType: order.delivery_type,
    courierEstimate: order.courier_estimate,
    deliveryDate: order.delivery_type === "effy" ? order.delivery_date : null,
    deliveryChoice: order.delivery_type === "effy" ? order.delivery_choice : null,
    canChangeDay: canChangeDay(order),
    delivery: {
      route: delivery.route_id
        ? { routeId: delivery.route_id, number: delivery.route_number!, driverName: delivery.driver_name!, runTime: delivery.run_time }
        : null,
      attempts: delivery.attempts,
      attemptsLimit: delivery.attempts_limit,
      couldNotDeliverAt: delivery.could_not_deliver_at ? delivery.could_not_deliver_at.toISOString() : null,
    },
    cancelCause,
    cantSupplyWarehouse: notSupplied?.shop_name ?? null,

    // 113: an erased customer is "Deleted customer", with no address and no page to link to.
    customerId: order.customer_erased ? null : order.customer_id,
    customerEmail: order.customer_erased ? null : order.customer_email,
    customerName: order.customer_erased ? ERASED_CUSTOMER_WORD : order.customer_name,
    customerOrderCount,

    items,
    packages,

    itemSubtotalAmount: order.item_subtotal_amount,
    deliveryFeeAmount: order.delivery_fee_amount,
    // Staff gateway only.
    deliveryFeeBreakdown: order.delivery_fee_breakdown,
    discountAmount: order.discount_amount,
    promoCode: order.promo_code,
    // With each promotion's internal name for staff.
    promotions: order.promotions
      ? order.promotions.map((p) => ({ name: p.name, headline: p.headline ?? p.name, code: p.code, goodsAmount: p.goods, deliveryAmount: p.delivery }))
      : order.promo_code && order.discount_amount !== "0.00"
        ? [{ name: order.promo_code, headline: order.promo_code, code: order.promo_code, goodsAmount: order.discount_amount, deliveryAmount: "0.00" }]
        : [],
    deliveryDiscountAmount: order.delivery_discount_amount,
    grandTotalAmount: order.grand_total_amount,
    currency: order.currency,

    paymentStatus: order.payment_status ?? "unknown",
    paymentMethod: toPaymentMethod(order),

    deliveryAddress: order.delivery_address,
    billingAddress: order.billing_address,
    // Null when the customer said nothing; never a default sentence.
    deliveryInstructions:
      order.delivery_handover === null && order.delivery_note === null
        ? null
        : { handover: order.delivery_handover, note: order.delivery_note },

    disputes,

    // Finished only when no package is still on its way.
    finished: packageRows.length > 0 && awaitingArrival === 0,
    awaiting: awaitingFor(awaitingArrival),

    ...refundView(order.grand_total_amount, itemRows, refundRows, refundLineRows),
    ...paymentSplitView(order, refundRows),
    refundRequest: requestRow ? toRefundRequest(requestRow, requestItemRows) : null,
  };
}

/** Summed in integer cents and formatted once. */
/** Absent when no points were used. The shared refund service splits card and points. */
function paymentSplitView(
  order: repo.OrderDetailRow,
  refundRows: readonly refundRepo.RefundRow[],
): Pick<AdminOrderDetailDTO, "paymentSplit"> {
  if (!order.points_used) return {};
  let cardReturned = 0;
  let pointsReturned = 0;
  for (const r of refundRows) {
    if (!COUNTED_REFUND_STATUSES.includes(r.status)) continue;
    cardReturned += cents(r.card_amount ?? r.amount);
    pointsReturned += r.points_returned ?? 0;
  }
  return {
    paymentSplit: {
      pointsUsed: order.points_used,
      pointsAmount: order.points_value_amount ?? "0.00",
      cardAmount: order.card_paid_amount ?? "0.00",
      pointsReturned,
      cardReturned: money(cardReturned),
    },
  };
}

function refundView(
  grandTotal: string,
  itemRows: readonly repo.OrderItemRow[],
  refundRows: readonly refundRepo.RefundRow[],
  lineRows: readonly refundRepo.RefundLineRow[],
): Pick<
  AdminOrderDetailDTO,
  "refunds" | "refundedAmount" | "refundableAmount" | "refundableLines"
> {
  const counted = refundRows.filter((r) => COUNTED_REFUND_STATUSES.includes(r.status));
  const refundedCents = counted.reduce((sum, r) => sum + cents(r.amount), 0);
  const remainingCents = Math.max(0, cents(grandTotal) - refundedCents);

  // By the same status set as the money, or the ceiling's halves would disagree.
  const countedIds = new Set(counted.map((r) => r.refund_id));
  const usedUnits = new Map<string, number>();
  for (const l of lineRows) {
    if (!countedIds.has(l.refund_id)) continue;
    usedUnits.set(l.order_item_id, (usedUnits.get(l.order_item_id) ?? 0) + l.quantity);
  }

  const linesByRefund = new Map<string, refundRepo.RefundLineRow[]>();
  for (const l of lineRows) {
    const list = linesByRefund.get(l.refund_id) ?? [];
    list.push(l);
    linesByRefund.set(l.refund_id, list);
  }

  return {
    refunds: refundRows.map((r) => ({
      id: r.refund_id,
      kind: r.kind as RefundDTO["kind"],
      amount: r.amount,
      reason: r.reason as RefundDTO["reason"],
      status: r.status as RefundDTO["status"],
      failureReason: r.failure_reason,
      note: r.note,
      // The kind distinguishes "nobody did this" (system) from "could not resolve who".
      actorKind: r.actor_kind as RefundDTO["actorKind"],
      actorLabel: r.actor_label,
      createdAt: r.created_at.toISOString(),
      settledAt: r.settled_at ? r.settled_at.toISOString() : null,
      ...(r.points_returned ? { cardAmount: r.card_amount ?? r.amount, pointsReturned: r.points_returned } : {}),
      lines: (linesByRefund.get(r.refund_id) ?? []).map((l) => ({
        orderItemId: l.order_item_id,
        productName: l.product_name,
        quantity: l.quantity,
        amount: l.amount,
      })),
    })),
    refundedAmount: money(refundedCents),
    refundableAmount: money(remainingCents),
    refundableLines: itemRows
      .map((i) => ({
        orderItemId: i.order_item_id,
        productName: i.product_name,
        variantLabel: i.variant_label,
        unitPriceAmount: i.unit_price_amount,
        quantity: i.quantity - (usedUnits.get(i.order_item_id) ?? 0),
      }))
      // A fully refunded line is omitted, not shown at zero.
      .filter((l) => l.quantity > 0),
  };
}

/** `round`, because `12.34 * 100` is `1233.9999…`. */
function cents(amount: string): number {
  return Math.round(Number(amount) * 100);
}

function money(c: number): string {
  return (c / 100).toFixed(2);
}

function toRefundRequest(
  r: refundRepo.RefundRequestRow,
  items: readonly refundRepo.RefundRequestItemRow[],
): RefundRequestDTO {
  return {
    id: r.request_id,
    message: r.message,
    status: r.status as RefundRequestDTO["status"],
    outcomeNote: r.outcome_note,
    items: items.map((i) => ({
      orderItemId: i.order_item_id,
      productName: i.product_name,
      quantity: i.quantity,
    })),
    createdAt: r.created_at.toISOString(),
    decidedAt: r.decided_at ? r.decided_at.toISOString() : null,
  };
}

/**
 * 133: staff may change the day of a paid Effy order that has a day, is not cancelled or delivered, and none of whose
 * packages is with a driver. The route re-checks it under the order's lock.
 */
export function canChangeDay(o: Pick<repo.OrderDetailRow, "status" | "delivery_type" | "delivery_date" | "with_driver" | "delivered">): boolean {
  return o.status === "paid" && o.delivery_type === "effy" && o.delivery_date !== null && !o.with_driver && !o.delivered;
}

/** Who cancelled an order no warehouse failed (134): the customer, or Effy (back-office or the system). */
async function cancelledBy(orderId: string): Promise<"customer" | "effy"> {
  const r = await query<{ actor_kind: string }>(
    `SELECT actor_kind FROM public.refund WHERE order_id = $1::uuid AND kind = 'cancellation' ORDER BY created_at LIMIT 1`,
    [orderId],
  );
  return r.rows[0]?.actor_kind === "customer" ? "customer" : "effy";
}
