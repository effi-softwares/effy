import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query"

import type { HeldRefundActionRequest } from "@effy/shared-types"

import { getDispute, settleHeldRefund } from "./repo"

/** Under "disputes": the live kind `disputes` re-reads them (features/live/routes.ts). */
export const disputesKeys = {
  all: ["disputes"] as const,
  list: ["disputes", "list"] as const,
  detail: (id: string) => ["disputes", "detail", id] as const,
}

export const disputeDetailQuery = (id: string) =>
  queryOptions({ queryKey: disputesKeys.detail(id), queryFn: () => getDispute(id) })

export function useSettleHeldRefund(disputeId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v: { refundId: string } & HeldRefundActionRequest) =>
      settleHeldRefund(disputeId, v.refundId, { action: v.action, expectedAmount: v.expectedAmount }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: disputesKeys.all })
      void qc.invalidateQueries({ queryKey: ["orders"] })
    },
  })
}
