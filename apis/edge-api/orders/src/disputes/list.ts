import { listFilter, type ListOrder, type ListRequest, type ListSpec } from "@effy/edge-shared";
import { DISPUTE_FILTERS, type DisputeFilter } from "@effy/shared-types";

/**
 * 130: back-office › Orders › Disputes as a console list (103). By default the open ones, nearest deadline first (a
 * dispute with no deadline after those with one), then the newest.
 */
export const DISPUTE_LIST = {
  mode: "offset",
  sorts: {
    due: { sql: "d.evidence_due_by", dir: "asc", nullsLast: true },
    opened: { sql: "d.opened_at", dir: "desc" },
    amount: { sql: "d.amount", dir: "desc" },
  },
  defaultSort: "due",
  idSql: "d.id",
} as const satisfies ListOrder<"due" | "opened" | "amount">;

export interface DisputeListFilters {
  status: DisputeFilter;
}

export const DISPUTE_LIST_SPEC: ListSpec<keyof typeof DISPUTE_LIST.sorts, DisputeListFilters> = {
  ...DISPUTE_LIST,
  filters: { status: listFilter.oneOf(DISPUTE_FILTERS) },
};

export type DisputeListRequest = ListRequest<keyof typeof DISPUTE_LIST.sorts, DisputeListFilters>;

/** Each filter as SQL over `d`; absent means `open`. */
export const DISPUTE_FILTER_SQL: Readonly<Record<DisputeFilter, string>> = {
  open: "d.ended_at IS NULL",
  needs_answer: "d.status IN ('needs_response', 'warning_needs_response')",
  under_review: "d.status IN ('under_review', 'warning_under_review')",
  won: "d.status = 'won'",
  lost: "d.status = 'lost'",
  warnings: "d.status LIKE 'warning\\_%'",
  all: "TRUE",
};
