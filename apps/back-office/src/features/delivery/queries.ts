import { keepPreviousData, queryOptions, useMutation, useQueryClient } from "@tanstack/react-query"

import type {
  AddCoveragePostcodesRequest,
  DeliverySettingsInput,
  FeePlanInput,
  FeePlanKind,
  FeeSimulationRequest,
  PatchCoveragePostcodesRequest,
  RoutingSettingsDTO,
} from "@effy/shared-types"

import { coverageList } from "./coverage/list"
import {
  activatePlan,
  addClosedDate,
  addCoveragePostcodes,
  createPlan,
  getRouting,
  getSettings,
  listCoverage,
  listPlans,
  patchCoveragePostcodes,
  putRouting,
  putSettings,
  removeClosedDate,
  removeCoveragePostcode,
  replacePlan,
  searchCoveragePlaces,
  simulateFee,
} from "./repo"

const ROOT = ["back-office", "delivery"] as const

const PLANS_ROOT = [...ROOT, "plans"] as const
export const plansQuery = (kind: FeePlanKind) =>
  queryOptions({ queryKey: [...PLANS_ROOT, kind] as const, queryFn: () => listPlans(kind) })

/** Under the delivery root; the `pricing` live kind (any settings or plan change) re-reads it. */
export const SETTINGS_KEY = [...ROOT, "settings"] as const
export const settingsQuery = () => queryOptions({ queryKey: SETTINGS_KEY, queryFn: getSettings })

/** Returned, so a mutation resolves once the screens hold the saved values (a settings page's draft is then let go). */
function invalidate(qc: ReturnType<typeof useQueryClient>) {
  return qc.invalidateQueries({ queryKey: ROOT })
}

export function useSavePlan() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, body }: { id: string | null; body: FeePlanInput }) =>
      id ? replacePlan(id, body) : createPlan(body),
    onSuccess: () => invalidate(qc),
  })
}
export function useActivatePlan() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, confirmZeroFloor }: { id: string; confirmZeroFloor: boolean }) =>
      activatePlan(id, confirmZeroFloor),
    onSuccess: () => invalidate(qc),
  })
}
export function useSimulateFee() {
  return useMutation({ mutationFn: (b: FeeSimulationRequest) => simulateFee(b) })
}
/** 135: Settings › Routing; the `dispatch` live kind re-reads it. */
export const ROUTING_KEY = [...ROOT, "routing"] as const
export const routingQuery = () => queryOptions({ queryKey: ROUTING_KEY, queryFn: getRouting })
export function usePutRouting() {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (b: RoutingSettingsDTO) => putRouting(b), onSuccess: () => invalidate(qc) })
}

export function usePutSettings() {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (b: DeliverySettingsInput) => putSettings(b), onSuccess: () => invalidate(qc) })
}
export function useAddClosedDate() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v: { day: string; note: string | null }) => addClosedDate(v.day, v.note),
    onSuccess: () => invalidate(qc),
  })
}
export function useRemoveClosedDate() {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (day: string) => removeClosedDate(day), onSuccess: () => invalidate(qc) })
}

const COVERAGE_ROOT = [...ROOT, "coverage"] as const

/** The postcode list's first page in its default view: the screens that only need its totals. */
export const coverageQuery = () =>
  queryOptions({
    queryKey: [...COVERAGE_ROOT, "summary"] as const,
    queryFn: ({ signal }) => listCoverage(coverageList.toQuery(coverageList.initial()), signal),
  })

/** Under the coverage root, which the `coverage` live kind invalidates. */
export const COVERAGE_KEY = COVERAGE_ROOT

export const coveragePlacesQuery = (q: string) =>
  queryOptions({
    queryKey: [...COVERAGE_ROOT, "places", q] as const,
    queryFn: () => searchCoveragePlaces(q),
    enabled: q.length >= 2,
    placeholderData: keepPreviousData,
  })

function useCoverageMutation<V, R>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({ mutationFn: fn, onSuccess: () => invalidate(qc) })
}
export const useAddCoveragePostcodes = () =>
  useCoverageMutation((b: AddCoveragePostcodesRequest) => addCoveragePostcodes(b))
export const usePatchCoveragePostcodes = () =>
  useCoverageMutation((b: PatchCoveragePostcodesRequest) => patchCoveragePostcodes(b))
export const useRemoveCoveragePostcode = () =>
  useCoverageMutation((postcode: string) => removeCoveragePostcode(postcode))
