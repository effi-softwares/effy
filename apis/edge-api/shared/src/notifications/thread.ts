// One row per order or run (123 R1): what a notification belongs to, worked out from the row.

import type { NotificationType } from "./catalogue";

/** The run notifications (123): about one run, named by `entity_id`, wherever their tap leads. */
const RUN_TYPES: readonly NotificationType[] = ["run_assigned", "run_changed", "run_withdrawn", "run_opens_soon", "run_open", "run_overdue", "run_go_ahead", "returns_due"];

/**
 * What an item belongs to (123 R1): a customer's one order, a driver's one run. Derived from the row, never stored.
 * NULL = it stands alone (everything else, every important item, every message). `t` is the table's alias.
 */
export const threadSql = (t: string) => `CASE
    WHEN ${t}.importance <> 'normal' OR ${t}.source <> 'system' THEN NULL
    WHEN ${t}.audience = 'customer' AND ${t}.category = 'orders' THEN 'order:' || (${t}.destination ->> 'orderId')
    WHEN ${t}.audience = 'driver' AND ${t}.type = ANY (ARRAY[${RUN_TYPES.map((r) => `'${r}'`).join(", ")}]) THEN 'run:' || ${t}.entity_id
  END`;
