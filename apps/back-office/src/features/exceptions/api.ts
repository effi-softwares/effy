import { useMutation, useQueryClient } from "@tanstack/react-query"

import type { ExceptionRowDTO, ListPage } from "@effy/shared-types"

import { api } from "@/lib/api"

export function fetchExceptionPage(qs: URLSearchParams, signal: AbortSignal): Promise<ListPage<ExceptionRowDTO>> {
  return api.get<ListPage<ExceptionRowDTO>>(`/fleet/v1/exceptions?${qs}`, { signal })
}

/** "Cancel and refund": the order page's one cancellation (orders service) - a full refund, fee included. */
export function useCancelOrder() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (orderId: string) => api.post(`/orders/v1/orders/${orderId}/cancel`, {}),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["exceptions"] })
      void qc.invalidateQueries({ queryKey: ["orders"] })
    },
  })
}
