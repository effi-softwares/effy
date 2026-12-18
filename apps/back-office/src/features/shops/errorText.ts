import { setFullText } from "@effy/web-kit/data-table"
import { isDomainError } from "@effy/api-client"

/** The location refusals (134), by the code the admin service names them with. */
const LOCATION_REFUSALS: Record<string, string> = {
  location_required: "Add the warehouse's location before activating it",
  location_required_while_active: "An active warehouse needs its location - suspend it first to clear it",
  location_out_of_range: "That location is outside Australia - check latitude and longitude are not swapped",
}

export function shopMutationError(err: unknown, conflictMessage?: string): string {
  const full = setFullText(err)
  if (full) return full
  if (isDomainError(err)) {
    const code = err.type?.split("/").pop() ?? ""
    if (LOCATION_REFUSALS[code]) return LOCATION_REFUSALS[code]
    if (err.kind === "forbidden") return "You don't have permission to perform this action."
    if (err.kind === "not-found") return "That warehouse no longer exists."
    if (err.kind === "unavailable") return "The service is waking up or unreachable. Try again in a moment."
    if (err.status === 409) return conflictMessage ?? "That change conflicts with existing data."
    if (err.status === 400 || err.status === 422) return "Please check the fields and try again."
  }
  return "Something went wrong. Please try again."
}
