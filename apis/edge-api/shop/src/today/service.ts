// One snapshot and an attention list: a union of three kinds, so the operator does not do the merge.
import { OPERATING_TZ } from "@effy/shared-types";

import { instantAtLocalTime, localDateParts } from "@effy/edge-shared";

import { readBatch } from "../batch/service";
import { readCatalogCounts, readHandWork, readPicking, readSelling } from "./board";
import { readBacklog, readClock, readRhythm, readStockAttention, readTodayEvents, readYesterday } from "./repository";
import { usualHours } from "./rhythm";
import type { AttentionItem, AttentionView, TodayAhead, TodaySnapshot } from "./types";

/** Every shop's until shops carry their own location. */
export const DEFAULT_TIMEZONE = OPERATING_TZ;

/** Rows before deferring to "Open queue →". */
export const ATTENTION_LIMIT = 8;
/** Today lists every kind on its own; 20 out of stock are shown, one more says there are more. */
export const OUT_OF_STOCK_LIMIT = 20;
const STOCK_FETCH = 60;

/** Today writes nothing, so it attributes nothing; it reuses the fulfilment gate's Actor. */
export type { Actor } from "../fulfillments/service";
import type { Actor } from "../fulfillments/service";

export interface TodayDeps {
  /**
   * Whether to read today's events and the board. The Today route asks for both; the attention evaluator, which only
   * counts what needs a person, does not.
   */
  events?: boolean;
  board?: boolean;
}

/** How many rows of the day ahead the timeline carries. */
export const AHEAD_LIMIT = 5;

/** What is still to come today: the usual hours that have not passed. */
export function buildAhead(
  rhythm: { hours: { hour: number; orders: number }[]; days: number },
  now: Date,
): TodayAhead[] {
  const { year, month, day } = localDateParts(now);
  const usual = usualHours(rhythm.hours, rhythm.days);
  const at = (hour: number) => instantAtLocalTime(year, month, day, hour, 0);
  const items: TodayAhead[] = [
    ...(usual.startHour === undefined ? [] : [{ kind: "orders_start" as const, at: at(usual.startHour) }]),
    ...(usual.busiestHour === undefined ? [] : [{ kind: "busiest" as const, at: at(usual.busiestHour) }]),
  ];
  return items
    .filter((i) => i.at.getTime() > now.getTime())
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .slice(0, AHEAD_LIMIT);
}

export async function readToday(actor: Actor, deps: TodayDeps): Promise<TodaySnapshot> {
  // Independent reads issued together: each RDS hop is ~135 ms.
  const now = new Date();
  const board = deps.board === true;
  const [clock, backlog, stock, events, rhythm, yesterday, batch, handWork, picking, selling, catalog] = await Promise.all([
    readClock(actor.shopId),
    readBacklog(actor.shopId),
    readStockAttention(actor.shopId, STOCK_FETCH),
    deps.events ? readTodayEvents(actor.shopId) : Promise.resolve([]),
    deps.events ? readRhythm(actor.shopId) : Promise.resolve({ hours: [], days: 0 }),
    deps.events ? readYesterday(actor.shopId) : Promise.resolve(null),
    // Today's batch (134); if it cannot be read the rest of Today still shows.
    board ? readBatch(actor.shopId, undefined, now).catch(() => null) : Promise.resolve(null),
    board ? readHandWork(actor.shopId) : Promise.resolve({ courierToSend: 0, bagsComing: 0 }),
    board ? readPicking(actor.shopId) : Promise.resolve([]),
    board ? readSelling(actor.shopId) : Promise.resolve([]),
    board ? readCatalogCounts(actor.shopId) : Promise.resolve({ missingDetails: 0, inReview: 0, sentBack: 0 }),
  ]);

  return {
    now: clock.now,
    timezone: clock.timezone ?? DEFAULT_TIMEZONE,
    backlog,
    stock,
    events,
    ahead: buildAhead(rhythm, now),
    yesterday,
    batch: batch
      ? { date: batch.date, state: batch.state, cutoffAt: batch.cutoffAt, fixedAt: batch.fixedAt, counts: batch.counts }
      : null,
    courierToSend: handWork.courierToSend,
    bagsComing: handWork.bagsComing,
    picking,
    selling,
    catalog,
  };
}

/**
 * Ordered by cost: owed work (paid orders waiting) first, then an empty shelf, then a low shelf; oldest first within
 * each. The backlog is one row ("go and pick"), not one per order.
 */
export function buildAttention(snapshot: TodaySnapshot, limit = ATTENTION_LIMIT): AttentionView {
  const items: AttentionItem[] = [];

  if (snapshot.backlog.awaitingPick.orders > 0) {
    items.push({
      kind: "awaiting_pick",
      orders: snapshot.backlog.awaitingPick.orders,
      units: snapshot.backlog.awaitingPick.units,
      // Falls back to `now` if a portion has no paid instant.
      since: snapshot.backlog.awaitingPick.oldestPaidAt ?? snapshot.now,
    });
  }

  const out = snapshot.stock.filter((s) => s.severity === "out");
  const low = snapshot.stock.filter((s) => s.severity === "low");

  for (const s of out) {
    items.push({
      kind: "out_of_stock",
      productId: s.productId,
      variantId: s.variantId,
      name: s.name,
      soldLast7Days: s.soldLast7Days,
      since: s.since,
    });
  }
  for (const s of low) {
    items.push({
      kind: "low_stock",
      productId: s.productId,
      variantId: s.variantId,
      name: s.name,
      onHand: s.onHand,
      daysOfCover: s.daysOfCover,
      since: s.since,
    });
  }

  // Over every open item, not just the visible ones.
  const oldestWaitingAt = items.reduce<Date | null>(
    (oldest, i) => (oldest === null || i.since < oldest ? i.since : oldest),
    null,
  );

  return { items: items.slice(0, limit), more: Math.max(0, items.length - limit), oldestWaitingAt };
}
