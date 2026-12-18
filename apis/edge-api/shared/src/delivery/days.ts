/**
 * 133 (F1): THE DELIVERY DAY - the only place it is worked out (`days.guard.test.ts`).
 *
 *   candidate = before today's cut-off ? today : tomorrow
 *   skip while the candidate is a closed weekday, a closed date, full (paid + in-payment orders ≥ the daily limit),
 *        or a closed day / paused day of a warehouse with products in the basket
 *   nextDeliveryDay = candidate
 *   choosableDays   = open, not-full days in [nextDeliveryDay, today + daysAhead]
 *
 * The core is pure (`nextDeliveryDay`, `choosableDays`, `judgeDay`); `loadDayInputs` is the one reader of the facts it
 * needs. Every date is on Effy's clock; the cut-off is a local time, so daylight-saving days work by construction.
 * A day's load is COUNTED from `order.delivery_date` (never stored); the intent re-counts it under a per-day lock
 * (`lockDeliveryDay`) before it writes an order's day.
 */

import { addDays, melbourneDate, OPERATING_TZ } from "@effy/shared-types";

import type { Queryable } from "../lib/db";
import { instantAtLocalTime } from "../lib/operating-time";

/** How far past today the next day is searched (FR-004): far beyond days-ahead, so a customer is always told a day. */
export const DAY_SEARCH_HORIZON = 60;

/** How far ahead staff may move an order's day (research R9). */
export const STAFF_DAY_RANGE = 30;

export interface DaySettings {
  cutoffHour: number;
  cutoffMinute: number;
  dailyOrderLimit: number;
  daysAhead: number;
  /** ISO weekdays, 1 = Monday … 7 = Sunday. */
  closedWeekdays: ReadonlySet<number>;
}

/** A warehouse's own closures, as they bear on a day. */
export interface WarehouseDays {
  /** yyyy-mm-dd dates it is closed. */
  closedDays: ReadonlySet<string>;
  /** Pauses: from, until (null = until it is unpaused). */
  pauses: readonly { from: Date; until: Date | null }[];
}

export interface DayInputs {
  settings: DaySettings;
  /** Business-wide closed dates. */
  closedDates: ReadonlySet<string>;
  /** One entry per warehouse with products in the basket (or in the order). */
  warehouses: readonly WarehouseDays[];
  /** yyyy-mm-dd → orders counted on it (Effy, paid or being paid, never a review order). Absent = 0. */
  load: ReadonlyMap<string, number>;
}

export type DayVerdict = "open" | "closed" | "full";

/** ISO weekday of a calendar date. */
export function isoWeekday(isoDate: string): number {
  const d = new Date(`${isoDate}T12:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
}

/** The cut-off instant on a date (Effy's clock). */
export function cutoffAt(isoDate: string, settings: Pick<DaySettings, "cutoffHour" | "cutoffMinute">): Date {
  const [y, m, d] = isoDate.split("-").map(Number) as [number, number, number];
  return instantAtLocalTime(y, m, d, settings.cutoffHour, settings.cutoffMinute);
}

/** The start of a calendar date on Effy's clock. */
function startOfDay(isoDate: string): Date {
  const [y, m, d] = isoDate.split("-").map(Number) as [number, number, number];
  return instantAtLocalTime(y, m, d, 0, 0);
}

/** A warehouse is closed on a date by its own closed day or by a pause covering any part of the date. */
function warehouseClosed(w: WarehouseDays, isoDate: string): boolean {
  if (w.closedDays.has(isoDate)) return true;
  const from = startOfDay(isoDate).getTime();
  const to = startOfDay(addDays(isoDate, 1)).getTime();
  return w.pauses.some((p) => p.from.getTime() < to && (p.until === null || p.until.getTime() > from));
}

/** Whether `isoDate` can take an order: closed beats full. `ignoreLimit` is staff's view (FR-030). */
export function judgeDay(isoDate: string, inputs: DayInputs, opts: { ignoreLimit?: boolean } = {}): DayVerdict {
  if (inputs.settings.closedWeekdays.has(isoWeekday(isoDate))) return "closed";
  if (inputs.closedDates.has(isoDate)) return "closed";
  if (inputs.warehouses.some((w) => warehouseClosed(w, isoDate))) return "closed";
  if (!opts.ignoreLimit && dayIsFull(inputs.load.get(isoDate) ?? 0, inputs.settings.dailyOrderLimit)) return "full";
  return "open";
}

export function dayIsFull(count: number, limit: number): boolean {
  return count >= limit;
}

/** Today when `now` is before today's cut-off, else tomorrow - before any day is skipped. */
export function firstCandidate(now: Date, settings: DaySettings): string {
  const today = melbourneDate(now);
  return now.getTime() < cutoffAt(today, settings).getTime() ? today : addDays(today, 1);
}

/** F1's next delivery day, or null when nothing is open within the horizon. */
export function nextDeliveryDay(now: Date, inputs: DayInputs, opts: { ignoreLimit?: boolean } = {}): string | null {
  const last = addDays(melbourneDate(now), DAY_SEARCH_HORIZON);
  for (let day = firstCandidate(now, inputs.settings); day <= last; day = addDays(day, 1)) {
    if (judgeDay(day, inputs, opts) === "open") return day;
  }
  return null;
}

/** Open, not-full days from the next delivery day to today + daysAhead; always starts with the next day (if any). */
export function choosableDays(now: Date, inputs: DayInputs): string[] {
  const next = nextDeliveryDay(now, inputs);
  if (next === null) return [];
  const last = addDays(melbourneDate(now), inputs.settings.daysAhead);
  const days = [next];
  for (let day = addDays(next, 1); day <= last; day = addDays(day, 1)) {
    if (judgeDay(day, inputs) === "open") days.push(day);
  }
  return days;
}

/**
 * The days staff may move an order to (FR-030): open for the order's warehouses, the limit ignored, from the earliest
 * day the rule allows to today + `STAFF_DAY_RANGE`.
 */
export function staffDayRange(now: Date, inputs: DayInputs): { from: string | null; to: string } {
  return { from: nextDeliveryDay(now, inputs, { ignoreLimit: true }), to: addDays(melbourneDate(now), STAFF_DAY_RANGE) };
}

// ── the one reader ──────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * 134 (R2): the batch day a package is packed for, as an SQL expression over an `order` alias - an Effy order's delivery
 * day, or for a courier order (which has no delivery day) the day of the first cut-off after it was paid: paid before a
 * day's cut-off → that day, at or after it → the next. The only SQL that reads the cut-off.
 */
export function batchDaySql(o: string): string {
  if (!/^[A-Za-z_/]+$/.test(OPERATING_TZ)) throw new Error(`delivery: unexpected operating zone ${OPERATING_TZ}`);
  const paidLocal = `(COALESCE(${o}.placed_at, ${o}.created_at) AT TIME ZONE '${OPERATING_TZ}')`;
  return `(CASE WHEN ${o}.delivery_type = 'courier'
            THEN ${paidLocal}::date
                 + CASE WHEN ${paidLocal}::time >= (SELECT cutoff_time FROM public.delivery_settings WHERE id = 1) THEN 1 ELSE 0 END
            ELSE ${o}.delivery_date END)`;
}

/** The SQL predicate a day's load counts (and `order_delivery_day_load_idx` covers), for an `order` alias. */
export function dayLoadSql(o: string): string {
  return `${o}.delivery_type = 'effy' AND ${o}.status IN ('pending_payment', 'paid') AND ${o}.review IS NULL`;
}

export async function loadDaySettings(q: Queryable): Promise<DaySettings> {
  const row = (
    await q.query<{ cutoff: string; daily_order_limit: number; days_ahead: number; closed_weekdays: number[] }>(
      `SELECT to_char(cutoff_time, 'HH24:MI') AS cutoff, daily_order_limit, days_ahead, closed_weekdays
         FROM public.delivery_settings WHERE id = 1`,
    )
  ).rows[0];
  if (!row) throw new Error("delivery: delivery_settings has no row");
  const [h, m] = row.cutoff.split(":").map(Number) as [number, number];
  return {
    cutoffHour: h, cutoffMinute: m, dailyOrderLimit: row.daily_order_limit, daysAhead: row.days_ahead,
    closedWeekdays: new Set(row.closed_weekdays.map(Number)),
  };
}

/**
 * Everything `judgeDay` needs for `shopIds` from today (Effy's clock) to the search horizon, in four reads.
 * `excludeCustomerId`: a customer's own unpaid orders do not count against them (their next payment start replaces them).
 */
export async function loadDayInputs(
  q: Queryable,
  shopIds: readonly string[],
  now: Date,
  opts: { excludeCustomerId?: string | null } = {},
): Promise<DayInputs> {
  const from = melbourneDate(now);
  const to = addDays(from, Math.max(DAY_SEARCH_HORIZON, STAFF_DAY_RANGE));
  const [settings, closed, shopDays, pauses, load] = await Promise.all([
    loadDaySettings(q),
    q.query<{ day: string }>(`SELECT day::text AS day FROM public.delivery_closed_date WHERE day BETWEEN $1 AND $2`, [from, to]),
    q.query<{ shop_id: string; day: string }>(
      `SELECT shop_id::text AS shop_id, day::text AS day FROM public.shop_closed_day
        WHERE shop_id = ANY($1::uuid[]) AND day BETWEEN $2 AND $3`,
      [shopIds, from, to],
    ),
    q.query<{ id: string; paused_at: Date | null; paused_until: Date | null }>(
      `SELECT id::text AS id, paused_at, paused_until FROM public.shop WHERE id = ANY($1::uuid[])`,
      [shopIds],
    ),
    q.query<{ day: string; n: number }>(
      `SELECT o.delivery_date::text AS day, count(*)::int AS n
         FROM public."order" o
        WHERE o.delivery_date BETWEEN $1 AND $2 AND ${dayLoadSql("o")}
          AND NOT (o.status = 'pending_payment' AND o.customer_id IS NOT DISTINCT FROM $3::uuid)
        GROUP BY o.delivery_date`,
      [from, to, opts.excludeCustomerId ?? null],
    ),
  ]);
  const closedByShop = new Map<string, Set<string>>();
  for (const r of shopDays.rows) closedByShop.set(r.shop_id, (closedByShop.get(r.shop_id) ?? new Set()).add(r.day));
  return {
    settings,
    closedDates: new Set(closed.rows.map((r) => r.day)),
    warehouses: pauses.rows.map((s) => ({
      closedDays: closedByShop.get(s.id) ?? new Set<string>(),
      pauses: s.paused_at ? [{ from: s.paused_at, until: s.paused_until }] : [],
    })),
    load: new Map(load.rows.map((r) => [r.day, r.n])),
  };
}

/**
 * Serialises every write that adds an order to `isoDate` (R2), for the caller's transaction; then counts the day's
 * load without `orderId`. The lock is per day, so different days never wait for each other.
 */
export async function lockDeliveryDay(tx: Queryable, isoDate: string, orderId: string | null): Promise<number> {
  await tx.query(`SELECT pg_advisory_xact_lock(hashtext('delivery_day:' || $1::text))`, [isoDate]);
  const row = (
    await tx.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM public."order" o
        WHERE o.delivery_date = $1::date AND ${dayLoadSql("o")} AND ($2::uuid IS NULL OR o.id <> $2::uuid)`,
      [isoDate, orderId],
    )
  ).rows[0];
  return row?.n ?? 0;
}

