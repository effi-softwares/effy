import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query"

import type { AdminDriverCreateRequest, AdminDriverStatusRequest, AdminDriverUpdateRequest } from "@effy/shared-types"

import type { DriverListParams } from "./model"
import * as repo from "./repo"

export const driverKeys = {
  all: ["drivers"] as const,
  list: (p: DriverListParams) => ["drivers", "list", p] as const,
  detail: (id: string) => ["drivers", "detail", id] as const,
  duty: ["drivers", "duty"] as const,
}

export const driversListQuery = (p: DriverListParams) =>
  queryOptions({ queryKey: driverKeys.list(p), queryFn: () => repo.listDrivers(p) })

export const driverDetailQuery = (id: string) =>
  queryOptions({ queryKey: driverKeys.detail(id), queryFn: () => repo.getDriver(id) })

export const dutyQuery = () =>
  queryOptions({
    queryKey: driverKeys.duty,
    queryFn: () => repo.getDuty(),
  })

export function useCreateDriver() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: AdminDriverCreateRequest) => repo.createDriver(body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: driverKeys.all })
    },
  })
}

export function useUpdateDriver(driverId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: AdminDriverUpdateRequest) => repo.updateDriver(driverId, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: driverKeys.all })
    },
  })
}

export function useSetDriverStatus(driverId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: AdminDriverStatusRequest) => repo.setDriverStatus(driverId, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: driverKeys.all })
    },
  })
}

export function useEndDutySession() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (sessionId: string) => repo.endDutySession(sessionId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: driverKeys.all })
    },
  })
}
