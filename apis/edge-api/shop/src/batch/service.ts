// The warehouse's day (134, B-05/B-06): a preview until the day's cut-off, then fixed at it. Derived on each read
// (research R2) - the cut-off comes from the one day module, statuses from the one status map.

import { packageStatuses, pooled } from "@effy/edge-shared";
import { cutoffAt, loadDaySettings } from "@effy/edge-shared/delivery";
import {
  addDays,
  melbourneDate,
  PACKAGE_STATUSES,
  type PackageStatus,
  type ShopBatchDTO,
  type ShopBatchPackageDTO,
  type ShopBuyListDTO,
} from "@effy/shared-types";

import * as repo from "./repository";

/** How far back a warehouse may look at a past batch. */
export const BATCH_HISTORY_DAYS = 60;

export class BatchDateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BatchDateError";
  }
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** The day asked for: today on Effy's clock by default; a past day back to the history, or up to today + days ahead. */
export async function batchDay(raw: string | undefined, now: Date): Promise<{ date: string; fixedFrom: Date }> {
  const settings = await loadDaySettings(pooled);
  const today = melbourneDate(now);
  const date = raw && raw !== "" ? raw : today;
  if (!ISO.test(date) || date < addDays(today, -BATCH_HISTORY_DAYS) || date > addDays(today, settings.daysAhead)) {
    throw new BatchDateError(`a day from ${addDays(today, -BATCH_HISTORY_DAYS)} to ${addDays(today, settings.daysAhead)}`);
  }
  return { date, fixedFrom: cutoffAt(date, settings) };
}

const zero = (): Record<PackageStatus, number> =>
  Object.fromEntries(PACKAGE_STATUSES.map((s) => [s, 0])) as Record<PackageStatus, number>;

export async function readBatch(shopId: string, raw: string | undefined, now = new Date()): Promise<ShopBatchDTO> {
  const { date, fixedFrom } = await batchDay(raw, now);
  const fixed = now.getTime() >= fixedFrom.getTime();
  const [rows, moved, closure] = await Promise.all([
    repo.readBatch(shopId, date, fixedFrom),
    fixed ? repo.readMovedAway(shopId, date, fixedFrom) : Promise.resolve([]),
    repo.readClosure(shopId, date),
  ]);
  const statuses = await packageStatuses(pooled, [...rows.map((r) => r.fulfillment_id), ...moved.map((m) => m.fulfillment_id)], "shop");

  const packages: ShopBatchPackageDTO[] = rows.map((r) => {
    const status = statuses.get(r.fulfillment_id)!;
    const cancelled = status.status === "cancelled";
    const late = fixed && (r.paid_at.getTime() >= fixedFrom.getTime() || r.moved_in_after);
    return {
      fulfillmentId: r.fulfillment_id,
      orderNumber: r.order_number,
      deliveredBy: r.delivered_by,
      status,
      bagCount: r.bag_count,
      waitingForRest: r.waiting_for_rest,
      change: cancelled && fixed ? { kind: "cancelled" } : late ? { kind: "added_after_cutoff" } : null,
    };
  });
  for (const m of moved) {
    packages.push({
      fulfillmentId: m.fulfillment_id,
      orderNumber: m.order_number,
      deliveredBy: m.delivered_by,
      status: statuses.get(m.fulfillment_id)!,
      bagCount: null,
      waitingForRest: false,
      change: { kind: "moved_away", toDate: m.to_date },
    });
  }

  const counts = { total: 0, byStatus: zero(), effy: 0, courier: 0, waitingForRest: 0 };
  for (const p of packages) {
    if (p.change?.kind === "moved_away") continue;
    counts.total += 1;
    counts.byStatus[p.status.status] += 1;
    if (p.status.status !== "cancelled") counts[p.deliveredBy === "courier" ? "courier" : "effy"] += 1;
    if (p.waitingForRest) counts.waitingForRest += 1;
  }

  return {
    date,
    state: fixed ? "fixed" : "preview",
    cutoffAt: fixedFrom.toISOString(),
    fixedAt: fixed ? fixedFrom.toISOString() : null,
    closed: closure ? { reason: closure } : null,
    counts,
    packages,
  };
}

export async function readBuyList(
  shopId: string,
  raw: string | undefined,
  toBuyOnly: boolean,
  now = new Date(),
): Promise<ShopBuyListDTO> {
  const { date, fixedFrom } = await batchDay(raw, now);
  const fixed = now.getTime() >= fixedFrom.getTime();
  const rows = await repo.readBuyList(shopId, date, toBuyOnly);
  return {
    date,
    state: fixed ? "fixed" : "preview",
    fixedAt: fixed ? fixedFrom.toISOString() : null,
    rows: rows.map((r) => ({
      variantId: r.variant_id,
      productName: r.product_name,
      sizeLabel: r.size_label,
      sku: r.sku,
      storage: r.storage,
      quantity: r.quantity,
      toBuy: r.to_buy,
      unknownLines: r.unknown_lines,
    })),
  };
}
