import { keepPreviousData, queryOptions, useMutation, useQueryClient } from "@tanstack/react-query"

import type { OrderListParams } from "./model"
import {
  changeDeliveryDay,
  changeDeliveryDetails,
  getDeliveryDayOptions,
  getOrder,
  getOrdersToday,
  getOrderViewCounts,
  listOrders,
} from "./repo"

export const ordersKeys = {
  all: ["orders"] as const,
  list: (params: OrderListParams) => ["orders", "list", params] as const,
  detail: (orderId: string) => ["orders", "detail", orderId] as const,
  // Under "orders" too: any order change (another order filling a day included) makes the picker stale.
  dayOptions: (orderId: string, from: string, to: string) => ["orders", "day-options", orderId, from, to] as const,
}

export const deliveryDayOptionsQuery = (orderId: string, from: string, to: string) =>
  queryOptions({
    queryKey: ordersKeys.dayOptions(orderId, from, to),
    queryFn: () => getDeliveryDayOptions(orderId, from, to),
    staleTime: 0,
  })

function useOrderMutation<V, R>(orderId: string, fn: (v: V) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ordersKeys.detail(orderId) })
      await qc.invalidateQueries({ queryKey: ordersKeys.all })
    },
  })
}
export const useChangeDeliveryDay = (orderId: string) =>
  useOrderMutation(orderId, (body: Parameters<typeof changeDeliveryDay>[1]) => changeDeliveryDay(orderId, body))
export const useChangeDeliveryDetails = (orderId: string) =>
  useOrderMutation(orderId, (body: Parameters<typeof changeDeliveryDetails>[1]) => changeDeliveryDetails(orderId, body))

export const orderViewCountsQuery = (params: OrderListParams) =>
  queryOptions({
    queryKey: [...ordersKeys.all, "views", params] as const,
    queryFn: () => getOrderViewCounts(params),
    placeholderData: keepPreviousData,
  })

export const ordersTodayQuery = () =>
  queryOptions({ queryKey: [...ordersKeys.all, "today"] as const, queryFn: getOrdersToday })

export const ordersListQuery = (params: OrderListParams) =>
  queryOptions({
    queryKey: ordersKeys.list(params),
    queryFn: () => listOrders(params),
  })

export const orderDetailQuery = (orderId: string) =>
  queryOptions({
    queryKey: ordersKeys.detail(orderId),
    queryFn: () => getOrder(orderId),
  })
