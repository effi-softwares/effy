import { setFullText } from "@effy/web-kit/data-table"
import { isDomainError } from "@effy/api-client"

export function deliveryMutationError(err: unknown, conflictMessage?: string): string {
  const full = setFullText(err)
  if (full) return full
  if (isDomainError(err)) {
    if (err.kind === "forbidden") return "You don't have permission to change delivery configuration."
    if (err.kind === "not-found") return "That item no longer exists."
    if (err.kind === "unavailable") return "The service is waking up or unreachable. Try again in a moment."
    if (err.code && SETTINGS_COPY[err.code]) return SETTINGS_COPY[err.code]!
    if (err.status === 409) return conflictMessage ?? "That change conflicts with existing data."
    if (err.status === 422) return conflictMessage ?? "That can't be applied yet - check the details."
    if (err.status === 400) return "Please check the fields and try again."
  }
  return "Something went wrong. Please try again."
}

const SETTINGS_COPY: Record<string, string> = {
  closed_date_exists: "That date is already closed.",
  closed_date_past: "A day that has passed can't be closed.",
  settings_missing: "The delivery settings are missing. Ask an engineer to seed them.",
  // 135
  run_times_invalid: "Add 1 to 8 different run times, like 13:00.",
  run_time_before_cutoff: "Every run time must be after the cut-off - move the run or the cut-off.",
  invalid_routing: "Check the routing settings - each value has its range.",
}

/** The words for each refused setting (the server's field names; its messages are never shown). */
const FIELD_COPY: Record<string, string> = {
  cutoffTime: "Enter the cut-off as a time of day, like 11:00.",
  dailyOrderLimit: "A whole number of orders, from 1 to 100,000.",
  daysAhead: "A whole number of days, from 0 to 30.",
  attemptsLimit: "A whole number of attempts, from 1 to 10.",
  closedWeekdays: "Effy must deliver on at least one day of the week.",
  courierOffered: "Say whether courier delivery is on.",
  courierEstimate: 'Say what customers are told, in 1 to 80 characters, like "usually 3-5 business days".',
  vehicleCheckRequired: "Say whether the vehicle check is required.",
  runTimes: "Add 1 to 8 different run times, like 13:00.",
  "pricingPoint.latitude": "A latitude between -90 and 90.",
  "pricingPoint.longitude": "A longitude between -180 and 180.",
  "costModel.driverPerHour": "An amount like 36.00.",
  "costModel.vanPerHour": "An amount like 12.00.",
  "costModel.dropsPerHour": "A number of drops above 0, like 6.",
  day: "Choose a date.",
  note: "Keep the note to 200 characters.",
}

export function fieldErrors(err: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  if (isDomainError(err) && (err.status === 400 || err.status === 422)) {
    for (const f of err.fields ?? []) {
      const copy = FIELD_COPY[f.field]
      if (copy && !out[f.field]) out[f.field] = copy
    }
  }
  return out
}

const COVERAGE_COPY: Record<string, string> = {
  invalid_postcode: "A postcode is four digits.",
  invalid_query: "Enter a four-digit postcode or a place name.",
  invalid_request: "Choose at least one postcode.",
  unknown_postcode: "That isn't a known postcode.",
  distance_out_of_range: "Enter a distance between 0 and 5,000 km.",
  postcode_location_unknown: "Effy has no location for that postcode, so a driver's route can't reach it. It can't be listed.",
  distance_not_computable:
    "No place in this postcode has a known location, so its distance can't be worked out. Keep the one entered by hand.",
  not_listed: "That postcode is no longer on the list.",
}

export function coverageError(err: unknown): string {
  const code = isDomainError(err) ? err.code : undefined
  return (code && COVERAGE_COPY[code]) || deliveryMutationError(err)
}

/** Why a postcode has its answer, for staff. Customers are told the answer only. */
export const COVERAGE_REASON_COPY: Record<string, string> = {
  listed: "On Effy's list.",
  courier_offered: "Not on Effy's list. Courier delivery is offered there.",
  courier_off: "Not on Effy's list. Courier delivery is switched off, so nobody delivers there.",
  courier_not_ready:
    "Not on Effy's list. Courier delivery is switched on but no courier fee plan is active, so nobody delivers there.",
  unknown_postcode: "Not a known postcode.",
}
