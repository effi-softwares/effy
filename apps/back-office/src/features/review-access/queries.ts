import { queryOptions } from "@tanstack/react-query"

import { getReviewAccess, getReviewOrders, getSignIns } from "./repo"

/** Re-read on the live kind `reviewers` (features/live/routes.ts): access, a mark, a code, demo work or the upkeep changed. */
export const REVIEW_ACCESS_ROOT = ["settings", "review-access"] as const

export const reviewAccessQuery = queryOptions({ queryKey: REVIEW_ACCESS_ROOT, queryFn: getReviewAccess })
export const reviewSignInsQuery = queryOptions({ queryKey: [...REVIEW_ACCESS_ROOT, "sign-ins"], queryFn: getSignIns })
export const reviewOrdersQuery = queryOptions({ queryKey: [...REVIEW_ACCESS_ROOT, "orders"], queryFn: getReviewOrders })
