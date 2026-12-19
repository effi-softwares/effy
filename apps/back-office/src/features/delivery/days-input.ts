import type { DeliverySettingsDTO, DeliverySettingsInput } from "@effy/shared-types"

/**
 * The saved delivery settings as a PUT body. Delivery days and Delivery fees share this one record; each sends it whole
 * with only its own fields changed, so neither page resets the other's.
 */
export function settingsInput(v: DeliverySettingsDTO): DeliverySettingsInput {
  return {
    runTimes: v.runTimes,
    cutoffTime: v.cutoffTime,
    dailyOrderLimit: v.dailyOrderLimit,
    daysAhead: v.daysAhead,
    attemptsLimit: v.attemptsLimit,
    closedWeekdays: v.closedWeekdays,
    courierOffered: v.courierOffered,
    courierEstimate: v.courierEstimate,
    pricingPoint: v.pricingPoint,
    costModel: v.costModel,
    vehicleCheckRequired: v.vehicleCheckRequired,
  }
}
