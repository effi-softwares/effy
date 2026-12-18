import type {
  AdminOrderDetailDTO,
  AdminOrdersTodayDTO,
  AdminOrderViewCountsDTO,
  AdminOrderListResponse,
  AdminLookupDTO,
  ChangeDeliveryDayRequest,
  DeliveryDayOptionsDTO,
  DeliveryDetailsChangeRequest,
} from "@effy/shared-types"

import { isDomainError } from "@effy/api-client"

import { api } from "@/lib/api"

import type { OrderListParams } from "./model"

/** For the quick reads outside the list (the command palette's search, the overview's counts). */
function encodeListQuery({ q, status, deliveryType, deliveryDay }: OrderListParams): string {
  const params = new URLSearchParams()
  if (q && q.trim()) params.set("q", q.trim())
  if (status) params.set("status", status)
  if (deliveryType) params.set("deliveryType", deliveryType)
  if (deliveryDay) params.set("deliveryDay", deliveryDay)
  return params.toString()
}

export async function getOrderViewCounts(params: OrderListParams): Promise<AdminOrderViewCountsDTO> {
  const { q, deliveryType, deliveryDay } = params
  const qs = encodeListQuery({ q, deliveryType, deliveryDay })
  return api.get<AdminOrderViewCountsDTO>(`/orders/v1/summary/views${qs ? `?${qs}` : ""}`)
}

export async function listOrders(params: OrderListParams): Promise<AdminOrderListResponse> {
  const qs = encodeListQuery(params)
  return api.get<AdminOrderListResponse>(`/orders/v1/orders${qs ? `?${qs}` : ""}`)
}

/** One page of the Orders list for the address's view (103). */
export function fetchOrderPage(qs: URLSearchParams, signal: AbortSignal): Promise<AdminOrderListResponse> {
  return api.get<AdminOrderListResponse>(`/orders/v1/orders?${qs}`, { signal })
}

/** Every view's count under the list's other filters, in one request. */
export function fetchOrderViews(qs: URLSearchParams, signal: AbortSignal): Promise<{ views: AdminOrderViewCountsDTO }> {
  return api.get<{ views: AdminOrderViewCountsDTO }>(`/orders/v1/orders?${qs}`, { signal })
}

export async function getOrdersToday(): Promise<AdminOrdersTodayDTO> {
  return api.get<AdminOrdersTodayDTO>("/orders/v1/summary/today")
}

export async function lookupLabel(q: string, method: "scan" | "typed"): Promise<AdminLookupDTO | null> {
  try {
    return await api.get<AdminLookupDTO>(`/orders/v1/admin/lookup?${new URLSearchParams({ q, method })}`)
  } catch (err) {
    if (isDomainError(err) && err.status === 404) return null
    throw err
  }
}

export async function getOrder(orderId: string): Promise<AdminOrderDetailDTO> {
  return api.get<AdminOrderDetailDTO>(`/orders/v1/orders/${orderId}`)
}

/** Pilot fix 25: correct a paid order's address, phone and instructions. */
export function changeDeliveryDetails(orderId: string, body: DeliveryDetailsChangeRequest): Promise<{ changeId: string; changedAt: string }> {
  return api.put(`/orders/v1/orders/${orderId}/delivery-details`, body)
}

/** 133: move a paid Effy order to another delivery day (the orders service re-checks the day under its lock). */
export function changeDeliveryDay(orderId: string, body: ChangeDeliveryDayRequest): Promise<{ changeId: string; day: string }> {
  return api.post(`/orders/v1/orders/${orderId}/delivery-day`, body)
}

/** 133: the staff day picker - each day in range, whether it is open and whether it is full. */
export function getDeliveryDayOptions(orderId: string, from: string, to: string): Promise<DeliveryDayOptionsDTO> {
  return api.get(`/orders/v1/orders/${orderId}/delivery-day/options?${new URLSearchParams({ from, to })}`)
}
