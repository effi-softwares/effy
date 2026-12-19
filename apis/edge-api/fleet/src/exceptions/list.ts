import { listFilter, type ListOrder, type ListRequest, type ListSpec } from "@effy/edge-shared";
import { EXCEPTION_LISTS, type ExceptionList } from "@effy/shared-types";

/** The exceptions as a console list (103, 135): oldest delivery day first, then order number. */
export const EXCEPTION_ORDER = {
  mode: "offset",
  sorts: { day: { sql: "o.delivery_date", dir: "asc" }, number: { sql: "o.order_number", dir: "asc" } },
  defaultSort: "day",
  idSql: "o.id",
} as const satisfies ListOrder<"day" | "number">;

export interface ExceptionFilters {
  list: ExceptionList;
}

export const EXCEPTION_LIST_SPEC: ListSpec<keyof typeof EXCEPTION_ORDER.sorts, ExceptionFilters> = {
  ...EXCEPTION_ORDER,
  filters: { list: listFilter.oneOf(EXCEPTION_LISTS) },
};

export type ExceptionListRequest = ListRequest<keyof typeof EXCEPTION_ORDER.sorts, ExceptionFilters>;
