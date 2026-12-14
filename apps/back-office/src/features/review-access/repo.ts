import type {
  ReviewAccessRequest,
  ReviewAccessView,
  ReviewCapped,
  ReviewOrderRow,
  ReviewSet,
  ReviewSignInRow,
  ReviewSlot,
} from "@effy/shared-types"

import { api } from "@/lib/api"

/** Settings › Review access (129; amendment B: two review sets), the fleet-review stack on the staff gateway. */
export function getReviewAccess(): Promise<ReviewAccessView> {
  return api.get<ReviewAccessView>("/fleet/v1/review-access")
}

export function setReviewAccess(set: ReviewSet, body: ReviewAccessRequest): Promise<ReviewAccessView> {
  return api.put<ReviewAccessView>(`/fleet/v1/review-access/sets/${set}`, body)
}

export function markAccount(slot: ReviewSlot): Promise<ReviewAccessView> {
  return api.post<ReviewAccessView>(`/fleet/v1/review-access/accounts/${slot}/mark`, {})
}

export function unmarkAccount(slot: ReviewSlot): Promise<ReviewAccessView> {
  return api.post<ReviewAccessView>(`/fleet/v1/review-access/accounts/${slot}/unmark`, {})
}

/** ⚠ The only answer that ever carries a driver code (both of the set's drivers use it): shown once, never kept. */
export function newDriverCode(set: ReviewSet): Promise<{ code: string; setAt: string }> {
  return api.post<{ code: string; setAt: string }>(`/fleet/v1/review-access/sets/${set}/code`, {})
}

/** ⚠ 129 A: carries a set's review phone setup code once, never kept. */
export function newPhoneSetupCode(set: ReviewSet): Promise<{ code: string; setAt: string }> {
  return api.post<{ code: string; setAt: string }>(`/fleet/v1/review-access/sets/${set}/phone-code`, {})
}

export function resetAccount(slot: ReviewSlot): Promise<ReviewAccessView> {
  return api.post<ReviewAccessView>(`/fleet/v1/review-access/accounts/${slot}/reset`, {})
}

export function getSignIns(): Promise<ReviewCapped<ReviewSignInRow>> {
  return api.get<ReviewCapped<ReviewSignInRow>>("/fleet/v1/review-access/sign-ins")
}

export function getReviewOrders(): Promise<ReviewCapped<ReviewOrderRow>> {
  return api.get<ReviewCapped<ReviewOrderRow>>("/fleet/v1/review-access/orders")
}
