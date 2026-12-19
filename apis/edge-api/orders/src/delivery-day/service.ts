// 133: staff change a paid Effy order's delivery day (customer asked, a day was closed). One transaction: the order
// locked, the rules checked against the order's own warehouses, the day changed and recorded by the one writer
// (`changeDeliveryDay`, which also tells the customer). The daily limit does not bind staff (spec FR-030).

import type { APIGatewayProxyStructuredResultV2 } from "aws-lambda";

import { addDays, melbourneDate, type ChangeDeliveryDayRefusal, type DeliveryDayOptionsDTO } from "@effy/shared-types";
import { emitMetric, metricNamespace, refused, withTransaction, type Queryable, type RequestScope } from "@effy/edge-shared";
import { changeDeliveryDay, judgeDay, loadDayInputs, staffDayRange, type DayInputs } from "@effy/edge-shared/delivery";
import { announceOrder } from "@effy/edge-shared/live";
import { realOrderSql } from "@effy/edge-shared/review";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MAX_REASON = 500;
/** The staff picker reads at most a month at a time. */
const MAX_OPTION_DAYS = 31;

export class DeliveryDayError extends Error {
  constructor(readonly code: ChangeDeliveryDayRefusal | "not_found", message: string) {
    super(message);
  }
}

export class DeliveryDayInputError extends Error {
  constructor(readonly fields: { field: string; message: string }[]) {
    super("check the new delivery day");
  }
}

export function deliveryDayError(err: unknown, scope: RequestScope): APIGatewayProxyStructuredResultV2 | null {
  if (err instanceof DeliveryDayError) {
    return refused(scope, err.code === "not_found" ? 404 : 409, err.code, err.message, { code: err.code });
  }
  if (err instanceof DeliveryDayInputError) {
    return refused(scope, 400, "validation_failed", err.message, { code: "validation_failed", errors: err.fields });
  }
  return null;
}

const isRealDay = (d: string) => DAY.test(d) && !Number.isNaN(new Date(`${d}T00:00:00Z`).getTime()) && new Date(`${d}T00:00:00Z`).toISOString().startsWith(d);

/** Every problem at once, named by field. */
export function parseChange(body: Record<string, unknown>): { day: string; reason: string; expectedDay: string } {
  const fields: { field: string; message: string }[] = [];
  const day = typeof body.day === "string" ? body.day.trim() : "";
  if (!isRealDay(day)) fields.push({ field: "day", message: "Choose a day." });
  const expectedDay = typeof body.expectedDay === "string" ? body.expectedDay.trim() : "";
  if (!isRealDay(expectedDay)) fields.push({ field: "expectedDay", message: "The page's day is missing; reload the order." });
  const reason = typeof body.reason === "string" ? body.reason.trim().replace(/\s+/g, " ") : "";
  if (reason === "") fields.push({ field: "reason", message: "Say why the day is changing." });
  else if (reason.length > MAX_REASON) fields.push({ field: "reason", message: `Keep the reason to ${MAX_REASON} characters.` });
  if (fields.length > 0) throw new DeliveryDayInputError(fields);
  return { day, reason, expectedDay };
}

interface OrderFacts {
  status: string;
  delivery_type: string | null;
  delivery_date: string | null;
  with_driver: boolean;
  delivered: boolean;
  shop_ids: string[];
}

const ORDER_FACTS = `
SELECT o.status, o.delivery_type, o.delivery_date::text AS delivery_date,
       EXISTS (SELECT 1 FROM public.shop_fulfillment wf WHERE wf.order_id = o.id AND wf.status = 'with_driver') AS with_driver,
       (EXISTS (SELECT 1 FROM public.shop_fulfillment df WHERE df.order_id = o.id)
        AND NOT EXISTS (SELECT 1 FROM public.shop_fulfillment df
                         WHERE df.order_id = o.id AND df.status NOT IN ('withdrawn', 'cant_supply', 'delivered'))) AS delivered,
       COALESCE((SELECT array_agg(DISTINCT oi.shop_id::text) FROM public.order_item oi WHERE oi.order_id = o.id), ARRAY[]::text[]) AS shop_ids
  FROM public."order" o
 WHERE o.id = $1 AND ${realOrderSql("o")}`;

/** Whether `day` is one staff may move this order to (the limit ignored). */
function dayRefusal(day: string, inputs: DayInputs, now: Date): ChangeDeliveryDayRefusal | null {
  const range = staffDayRange(now, inputs);
  if (range.from === null || day < range.from || day > range.to) return "day_out_of_range";
  return judgeDay(day, inputs, { ignoreLimit: true }) === "open" ? null : "day_closed";
}

/** Moves the order to `day`; returns the order id for the caller's response. Announces after commit. */
export async function changeOrderDay(
  orderId: string,
  body: Record<string, unknown>,
  actorSub: string,
  opts: { db?: Queryable; now?: Date } = {},
): Promise<void> {
  if (!UUID.test(orderId)) throw new DeliveryDayError("not_found", "that order does not exist");
  const input = parseChange(body);
  const now = opts.now ?? new Date();

  const run = async (tx: Queryable) => {
    // The order row's lock first: two changes serialise, and the facts below are the ones written against.
    const locked = await tx.query(`SELECT 1 FROM public."order" o WHERE o.id = $1 FOR UPDATE`, [orderId]);
    if ((locked.rowCount ?? 0) === 0) throw new DeliveryDayError("not_found", "that order does not exist");
    const o = (await tx.query<OrderFacts>(ORDER_FACTS, [orderId])).rows[0];
    if (!o) throw new DeliveryDayError("not_found", "that order does not exist");
    // 135: a package is with a driver - the day can't move under the driver (the retry writer is never refused).
    if (o.with_driver) throw new DeliveryDayError("order_with_driver", "a driver has this order's bags - it can't change day now");
    if (o.status !== "paid" || o.delivery_type !== "effy" || o.delivery_date === null || o.delivered) {
      throw new DeliveryDayError("day_change_not_allowed", "this order's day can no longer be changed");
    }
    if (o.delivery_date !== input.expectedDay) throw new DeliveryDayError("delivery_day_stale", "the order's day has changed since the page was opened");
    if (o.delivery_date === input.day) throw new DeliveryDayError("already_that_day", "the order is already on that day");
    const refusal = dayRefusal(input.day, await loadDayInputs(tx, o.shop_ids, now), now);
    if (refusal) {
      throw new DeliveryDayError(refusal, refusal === "day_closed" ? "Effy or one of the order's warehouses is closed that day" : "that day can't be chosen");
    }
    await changeDeliveryDay(tx, { orderId, toDate: input.day, actor: { kind: "staff", sub: actorSub, reason: input.reason } });
  };
  if (opts.db) await run(opts.db);
  else await withTransaction(run);
  emitMetric(metricNamespace(), "DeliveryDayChanged", 1, { actor: "staff" });
  await announceOrder(orderId);
}

/** The staff picker: every day in the range, whether it can be chosen and whether it is over the limit (shown only). */
export async function dayOptions(
  orderId: string,
  from: string | undefined,
  to: string | undefined,
  opts: { db: Queryable; now?: Date },
): Promise<DeliveryDayOptionsDTO> {
  if (!UUID.test(orderId)) throw new DeliveryDayError("not_found", "that order does not exist");
  const now = opts.now ?? new Date();
  const o = (await opts.db.query<OrderFacts>(ORDER_FACTS, [orderId])).rows[0];
  if (!o) throw new DeliveryDayError("not_found", "that order does not exist");
  const start = from && isRealDay(from) ? from : melbourneDate(now);
  const lastAllowed = addDays(start, MAX_OPTION_DAYS - 1);
  const end = to && isRealDay(to) && to <= lastAllowed ? to : lastAllowed;
  const inputs = await loadDayInputs(opts.db, o.shop_ids, now);
  const days: DeliveryDayOptionsDTO["days"] = [];
  for (let day = start; day <= end; day = addDays(day, 1)) {
    days.push({
      day,
      open: dayRefusal(day, inputs, now) === null,
      full: judgeDay(day, inputs) === "full",
    });
  }
  return { days };
}
