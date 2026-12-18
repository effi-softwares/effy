import { listFilter, type ListOrder, type ListSpec } from "@effy/edge-shared";

import {
  DELIVERED_BY_FILTERS,
  ORDER_TABS,
  PAYMENT_STATES,
  RANGES,
  type DeliveredByFilter,
  type OrderTab,
  type PaymentState,
  type Range,
  type SortKey,
} from "./types";

/** The shop's orders as a console list (103): parsed by the shared helper, so paging, sort and search behave as every list's. */
export const SHOP_ORDER_LIST = {
  mode: "offset",
  // Columns of the list's `filtered` CTE; every sort ends in its id (the helper adds it).
  sorts: {
    // 134: the batch day the package is packed for, then the order number (the queue's order).
    day: { sql: "delivery_day", dir: "asc" },
    placed: { sql: "placed_at", dir: "desc" },
    number: { sql: "order_number", dir: "asc" },
    customer: { sql: "lower(customer_name)", dir: "asc" },
    items: { sql: "item_count", dir: "desc" },
    total: { sql: "total", dir: "desc" },
    moved: { sql: "state_changed_at", dir: "desc" },
  },
  defaultSort: "day",
  idSql: "id",
} as const satisfies ListOrder<SortKey>;

export interface ShopOrderFilters {
  tab: OrderTab;
  day: string | null;
  payment: PaymentState | "any";
  deliveredBy: DeliveredByFilter;
  range: Range;
  leftShop: boolean;
}

export const SHOP_ORDER_LIST_SPEC: ListSpec<SortKey, ShopOrderFilters> = {
  ...SHOP_ORDER_LIST,
  filters: {
    tab: listFilter.oneOf(ORDER_TABS),
    day: listFilter.day,
    payment: listFilter.oneOf([...PAYMENT_STATES, "any"] as const),
    deliveredBy: listFilter.oneOf(DELIVERED_BY_FILTERS),
    range: listFilter.oneOf(RANGES),
    leftShop: listFilter.bool,
  },
};

