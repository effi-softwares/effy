// 135: Dispatch's reads and actions (`/fleet/v1/runs`, `/fleet/v1/routes`, `/fleet/v1/stops`).
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query"

import type { EndRouteRequest, MoveDropRequest, RouteDetailDTO, RunsDayDTO, StopProofDTO } from "@effy/shared-types"

import { api } from "@/lib/api"

export const dispatchKeys = {
  all: ["dispatch"] as const,
  day: (date: string) => ["dispatch", "day", date] as const,
  route: (id: string) => ["dispatch", "route", id] as const,
}

export const runsDayQuery = (date: string) =>
  queryOptions({ queryKey: dispatchKeys.day(date), queryFn: ({ signal }) => api.get<RunsDayDTO>(`/fleet/v1/runs?date=${date}`, { signal }) })

export const routeQuery = (id: string) =>
  queryOptions({ queryKey: dispatchKeys.route(id), queryFn: ({ signal }) => api.get<RouteDetailDTO>(`/fleet/v1/routes/${id}`, { signal }) })

export function fetchStopProof(stopId: string): Promise<StopProofDTO> {
  return api.get<StopProofDTO>(`/fleet/v1/stops/${stopId}/proof`)
}

function useDispatchMutation<A, R>(fn: (a: A) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: dispatchKeys.all })
      void qc.invalidateQueries({ queryKey: ["drivers"] })
    },
  })
}

export function useMoveDrop() {
  return useDispatchMutation((a: { stopId: string } & MoveDropRequest) =>
    api.post<RunsDayDTO>(`/fleet/v1/stops/${a.stopId}/move`, { toRouteId: a.toRouteId, reason: a.reason ?? null }),
  )
}

export function useReplanRun() {
  return useDispatchMutation((runId: string) => api.post<RunsDayDTO>(`/fleet/v1/runs/${runId}/replan`, {}))
}

export function useEndRoute(routeId: string) {
  return useDispatchMutation((body: EndRouteRequest) => api.post<RouteDetailDTO>(`/fleet/v1/routes/${routeId}/end`, body))
}
