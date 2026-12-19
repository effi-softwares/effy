// The exception lists, derived (135, research R11): nothing is stored - resolving one is changing the order.

/** A real, paid Effy order still to be delivered by Effy: the base of every list. `o` is the order. */
export const OPEN_EFFY_ORDER = (o: string) => `${o}.delivery_type = 'effy' AND ${o}.status = 'paid' AND ${o}.review IS NULL`;

/** A package that has left its warehouse with a driver, been delivered, or is on its way back / back after a route. */
const ON_ITS_WAY_OR_BACK = `('with_driver', 'delivered', 'returning', 'returned', 'could_not_deliver', 'sent_by_courier')`;

/**
 * "Not delivered today": an open Effy order whose day's last run time has passed (`$lastRunPassed` names whether today's
 * has) or whose day is past, not could-not-deliver, on no live drop, and with no package gone or coming back.
 */
export const NOT_DELIVERED = (o: string, today: string, lastRunPassed: string) => `
  ${OPEN_EFFY_ORDER(o)}
  AND ${o}.could_not_deliver_at IS NULL
  AND (${o}.delivery_date < ${today}::date OR (${o}.delivery_date = ${today}::date AND ${lastRunPassed}))
  AND NOT EXISTS (SELECT 1 FROM public.route_stop xs
                   WHERE xs.order_id = ${o}.id AND xs.kind = 'drop' AND xs.status IN ('pending', 'arrived'))
  AND NOT EXISTS (SELECT 1 FROM public.shop_fulfillment xf
                   WHERE xf.order_id = ${o}.id AND xf.status IN ${ON_ITS_WAY_OR_BACK})`;

/**
 * "Retrying": not delivered, not could-not-deliver, and a failed attempt or a package back or coming back from a route
 * (a route ended, a bag missing at pickup).
 */
export const RETRYING = (o: string) => `
  ${OPEN_EFFY_ORDER(o)}
  AND ${o}.could_not_deliver_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM public.route_stop xs
                   WHERE xs.order_id = ${o}.id AND xs.kind = 'drop' AND xs.status IN ('pending', 'arrived'))
  AND (EXISTS (SELECT 1 FROM public.delivery_attempt xa WHERE xa.order_id = ${o}.id)
       OR EXISTS (SELECT 1 FROM public.shop_fulfillment xf WHERE xf.order_id = ${o}.id AND xf.status IN ('returning', 'returned')))
  AND NOT EXISTS (SELECT 1 FROM public.shop_fulfillment xf
                   WHERE xf.order_id = ${o}.id AND xf.status NOT IN ('cant_supply', 'withdrawn')
                     AND xf.status NOT IN ('returning', 'returned', 'ready_for_pickup', 'pending', 'received', 'picking'))`;

/** "Could not deliver": the attempts limit was reached. */
export const COULD_NOT_DELIVER = (o: string) => `${o}.delivery_type = 'effy' AND ${o}.review IS NULL AND ${o}.could_not_deliver_at IS NOT NULL`;

/** Whether today's last run time has passed on Effy's clock (`$now` is the time "HH:MM"). */
export const LAST_RUN_PASSED = (today: string, nowTime: string) =>
  `COALESCE((SELECT max(dr.run_time) < ${nowTime}::time FROM public.delivery_run dr WHERE dr.run_date = ${today}::date), false)`;
