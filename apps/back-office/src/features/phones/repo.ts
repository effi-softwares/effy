import type {
  ListPage,
  ListViews,
  PhoneCodeCreated,
  PhoneCodeState,
  PhoneRecord,
  PhoneRemovedReason,
  PhoneRow,
  PhoneSessionRow,
} from "@effy/shared-types"

import { api } from "@/lib/api"

import type { PhoneListView } from "./model"

const BASE = "/fleet/v1/phones"

export const fetchPhonePage = (qs: URLSearchParams, signal: AbortSignal): Promise<ListPage<PhoneRow>> =>
  api.get(`${BASE}?${qs}`, { signal })

export const fetchPhoneViews = (qs: URLSearchParams, signal: AbortSignal): Promise<ListViews<PhoneListView>> =>
  api.get(`${BASE}?${qs}`, { signal })

export const getPhone = (id: string): Promise<PhoneRecord> => api.get(`${BASE}/${id}`)

export const fetchSessionPage =
  (id: string) =>
  (qs: URLSearchParams, signal: AbortSignal): Promise<ListPage<PhoneSessionRow>> =>
    api.get(`${BASE}/${id}/sessions?${qs}`, { signal })

export const activityPath = (id: string): string => `${BASE}/${id}/activity`

export const createCode = (name: string): Promise<PhoneCodeCreated> => api.post(`${BASE}/codes`, { name })

export const getCode = (codeId: string): Promise<PhoneCodeState> => api.get(`${BASE}/codes/${codeId}`)

export const cancelCode = (codeId: string): Promise<void> => api.post(`${BASE}/codes/${codeId}/cancel`)

export const renamePhone = (id: string, name: string, revision: number): Promise<PhoneRecord> =>
  api.patch(`${BASE}/${id}`, { name, revision })

export const removePhone = (id: string, reason: PhoneRemovedReason, revision: number): Promise<PhoneRecord> =>
  api.post(`${BASE}/${id}/remove`, { reason, revision })

export const unlockPin = (driverId: string): Promise<void> => api.post(`/fleet/v1/drivers/${driverId}/pin/unlock`)

export const clearPin = (driverId: string): Promise<void> => api.post(`/fleet/v1/drivers/${driverId}/pin/clear`)
