import type {
  RoutingSettingsDTO,
  AddCoveragePostcodesRequest,
  AddCoveragePostcodesResult,
  ClosedDateDTO,
  CoverageCheckResultDTO,
  CoverageListDTO,
  CoveragePlaceSearchDTO,
  DeliverySettingsDTO,
  DeliverySettingsInput,
  FeePlanDTO,
  FeePlanInput,
  FeePlanKind,
  FeeSimulationDTO,
  FeeSimulationRequest,
  PatchCoveragePostcodesRequest,
} from "@effy/shared-types"

import { api } from "@/lib/api"

// ---- fee plans (Settings › Delivery fees) ---------------------------------------------------------------------------

export async function listPlans(kind: FeePlanKind): Promise<FeePlanDTO[]> {
  return (await api.get<{ items: FeePlanDTO[] }>(`/admin/v1/delivery/plans?kind=${kind}`)).items
}
export function createPlan(body: FeePlanInput): Promise<FeePlanDTO> {
  return api.post<FeePlanDTO>("/admin/v1/delivery/plans", body)
}
export function replacePlan(planId: string, body: FeePlanInput): Promise<FeePlanDTO> {
  return api.put<FeePlanDTO>(`/admin/v1/delivery/plans/${planId}`, body)
}
export function activatePlan(planId: string, confirmZeroFloor: boolean): Promise<FeePlanDTO> {
  return api.post<FeePlanDTO>(`/admin/v1/delivery/plans/${planId}/activate`, { confirmZeroFloor })
}
export function simulateFee(body: FeeSimulationRequest): Promise<FeeSimulationDTO> {
  return api.post<FeeSimulationDTO>("/admin/v1/delivery/plans/simulate", body)
}

// ---- the delivery settings (Delivery days, and the settings half of Delivery fees) ---------------------------------

/** 135: Settings › Routing. */
export function getRouting(): Promise<RoutingSettingsDTO> {
  return api.get<RoutingSettingsDTO>("/admin/v1/delivery/routing")
}
export function putRouting(body: RoutingSettingsDTO): Promise<RoutingSettingsDTO> {
  return api.put<RoutingSettingsDTO>("/admin/v1/delivery/routing", body)
}

export function getSettings(): Promise<DeliverySettingsDTO> {
  return api.get<DeliverySettingsDTO>("/admin/v1/delivery/settings")
}
export function putSettings(body: DeliverySettingsInput): Promise<DeliverySettingsDTO> {
  return api.put<DeliverySettingsDTO>("/admin/v1/delivery/settings", body)
}
export function addClosedDate(day: string, note: string | null): Promise<ClosedDateDTO> {
  return api.post<ClosedDateDTO>("/admin/v1/delivery/closed-dates", { day, note })
}
export function removeClosedDate(day: string): Promise<void> {
  return api.delete<void>(`/admin/v1/delivery/closed-dates/${day}`)
}

// ---- coverage (Settings › Coverage) --------------------------------------------------------------------------------

/** One page of Effy's postcode list for the address's view (103), with its totals. */
export function listCoverage(qs: URLSearchParams, signal?: AbortSignal): Promise<CoverageListDTO> {
  return api.get<CoverageListDTO>(`/admin/v1/delivery/coverage?${qs}`, { signal })
}
export function searchCoveragePlaces(q: string): Promise<CoveragePlaceSearchDTO> {
  return api.get<CoveragePlaceSearchDTO>(`/admin/v1/delivery/coverage/places?q=${encodeURIComponent(q)}`)
}
export function checkCoverage(q: string): Promise<CoverageCheckResultDTO> {
  return api.get<CoverageCheckResultDTO>(`/admin/v1/delivery/coverage/check?q=${encodeURIComponent(q)}`)
}
export function addCoveragePostcodes(body: AddCoveragePostcodesRequest): Promise<AddCoveragePostcodesResult> {
  return api.post<AddCoveragePostcodesResult>("/admin/v1/delivery/coverage/postcodes", body)
}
export function patchCoveragePostcodes(body: PatchCoveragePostcodesRequest): Promise<void> {
  return api.patch<void>("/admin/v1/delivery/coverage/postcodes", body)
}
export function removeCoveragePostcode(postcode: string): Promise<void> {
  return api.delete<void>(`/admin/v1/delivery/coverage/postcodes/${postcode}`)
}
