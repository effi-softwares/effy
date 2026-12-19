// One row per order or route (123 R1): what a notification belongs to, worked out from the row.

import type { NotificationType } from "./catalogue";

/** The route notifications (135): about one route, named by `entity_id`, wherever their tap leads. */
const ROUTE_TYPES: readonly NotificationType[] = ["route_assigned", "route_changed", "route_withdrawn"];

/**
 * What an item belongs to (123 R1): a customer's one order, a driver's one route. Derived from the row, never stored.
 * NULL = it stands alone (everything else, every important item, every message). `t` is the table's alias.
 */
export const threadSql = (t: string) => `CASE
    WHEN ${t}.importance <> 'normal' OR ${t}.source <> 'system' THEN NULL
    WHEN ${t}.audience = 'customer' AND ${t}.category = 'orders' THEN 'order:' || (${t}.destination ->> 'orderId')
    WHEN ${t}.audience = 'driver' AND ${t}.type = ANY (ARRAY[${ROUTE_TYPES.map((r) => `'${r}'`).join(", ")}]) THEN 'route:' || ${t}.entity_id
  END`;
