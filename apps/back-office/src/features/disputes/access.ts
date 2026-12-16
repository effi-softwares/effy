import type { BackOfficeRole } from "@effy/shared-types"

/** 130 FR-012: the Disputes list and page are for administrators and managers (the routes refuse anyone else). */
export function canSeeDisputes(roles: readonly BackOfficeRole[]): boolean {
  return roles.includes("admin") || roles.includes("manager")
}
