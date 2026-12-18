import { useQuery } from "@tanstack/react-query"

import { deliverabilityListQuery } from "@/features/deliverability/queries"
import { feedbackListQuery } from "@/features/feedback/queries"
import { reviewQueueQuery } from "@/features/product-review/queries"

import type { NavCountKey } from "./nav"

export function useNavCounts(enabled: boolean): Partial<Record<NavCountKey, number>> {
  const review = useQuery({ ...reviewQueueQuery({}), enabled })
  const feedback = useQuery({ ...feedbackListQuery({ status: "new" }), enabled })
  const deliverability = useQuery({ ...deliverabilityListQuery({}), enabled })

  return {
    review: review.data?.total,
    feedback: feedback.data?.total,
    // The page's default view: addresses having trouble or undeliverable.
    deliverability: deliverability.data?.total,
  }
}
