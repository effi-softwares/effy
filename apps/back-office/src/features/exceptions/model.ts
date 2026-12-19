import { EXCEPTION_LISTS } from "@effy/shared-types"
import { defineListSearch, searchFilter } from "@effy/web-kit/data-table"

/** 135: the exception lists in the address (103), mirroring the fleet service's `EXCEPTION_LIST_SPEC`. */
export const exceptionsList = defineListSearch({
  id: "exceptions",
  mode: "offset",
  sorts: ["day", "number"] as const,
  defaultSort: "day",
  sortDir: { day: "asc", number: "asc" },
  filters: { list: searchFilter.oneOf(EXCEPTION_LISTS) },
})
