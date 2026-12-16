import type { DisputeDetail, DisputeListDTO, HeldRefundActionRequest } from "@effy/shared-types"

import { api } from "@/lib/api"

/** 130: one page of Orders › Disputes for the address's view (103). */
export function fetchDisputePage(qs: URLSearchParams, signal: AbortSignal): Promise<DisputeListDTO> {
  return api.get<DisputeListDTO>(`/orders/v1/disputes?${qs}`, { signal })
}

export function getDispute(id: string): Promise<DisputeDetail> {
  return api.get<DisputeDetail>(`/orders/v1/disputes/${id}`)
}

/** After a lost dispute: send or call off a refund a shop made while it was open. */
export function settleHeldRefund(disputeId: string, refundId: string, body: HeldRefundActionRequest): Promise<{ status: string }> {
  return api.post(`/orders/v1/disputes/${disputeId}/held-refunds/${refundId}`, body)
}
