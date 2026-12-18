import { useQuery } from "@tanstack/react-query"

import { melbourneDate } from "@effy/shared-types"

import { deliverabilityListQuery } from "@/features/deliverability/queries"
import { settingsQuery } from "@/features/delivery/queries"
import { dutyQuery } from "@/features/drivers/queries"
import { feedbackListQuery } from "@/features/feedback/queries"
import { orderViewCountsQuery, ordersTodayQuery } from "@/features/orders/queries"
import { reviewQueueQuery } from "@/features/product-review/queries"

import { ageWords, briefOf, comingUp, cutoffToday, localHours, plural, stillToGo, type AttentionRow } from "./model"

/**
 * Every read the Overview makes, joined into the attention rows, the sentence and what is coming up. 133: the day is
 * one cut-off and today's Effy packages - no windows, runs or rounds (the driver engine is its own spec).
 */
export function useOverview(now: number) {
  const settings = useQuery(settingsQuery())
  const today = useQuery(ordersTodayQuery())
  const duty = useQuery(dutyQuery())
  const views = useQuery(orderViewCountsQuery({}))
  const review = useQuery(reviewQueueQuery({}))
  const feedback = useQuery(feedbackListQuery({ status: "new" }))
  const deliverability = useQuery(deliverabilityListQuery({}))

  const nowH = localHours(now)
  const day = today.data
  const effy = day?.packages.effy
  const courier = day?.packages.courier
  const problems = effy && courier ? Number(effy.problem) + Number(courier.problem) : undefined

  const rows: AttentionRow[] = [
    {
      id: "problem",
      tier: "stop",
      n: problems,
      failed: today.isError,
      title: "Packages with a problem",
      desc: effy && courier
        ? `${plural(Number(effy.problem), "Effy package")} · ${plural(Number(courier.problem), "courier package")}`
        : "Stopped somewhere on the way and waiting for someone",
      age: null,
      old: false,
      items: [],
    },
    {
      id: "refund",
      tier: "soon",
      n: views.data ? Number(views.data.refundDecision) : undefined,
      failed: views.isError,
      title: "Refund decisions",
      desc: "Customers asked for a refund, or a shop recorded items as not supplied",
      age: null,
      old: false,
      items: [],
    },
    {
      id: "review",
      tier: "later",
      n: review.data ? Number(review.data.total) : undefined,
      failed: review.isError,
      title: "Products waiting for review",
      desc: "New products and changes, oldest first",
      age: review.data?.items.length
        ? `Oldest ${ageWords(Math.max(...review.data.items.map((i) => Number(i.waitingHours))) * 60)}`
        : null,
      old: false,
      items: [],
    },
    {
      id: "feedback",
      tier: "later",
      n: feedback.data ? Number(feedback.data.total) : undefined,
      failed: feedback.isError,
      title: "New feedback",
      desc: "Submitted by customers and not yet looked at",
      age: null,
      old: false,
      items: [],
    },
    {
      id: "email",
      tier: "later",
      n: deliverability.data ? Number(deliverability.data.total) : undefined,
      failed: deliverability.isError,
      title: "Email addresses having trouble",
      desc: "Bouncing or undeliverable: they get no sign-in codes until someone repairs them",
      age: null,
      old: false,
      items: [],
    },
  ]

  const cutoffH = settings.data ? cutoffToday(settings.data, melbourneDate(new Date(now))) : undefined
  const ready = [settings, today, duty].every((r) => !r.isPending)
  const failedNames = [
    views.isError ? "refunds" : null,
    today.isError ? "today's packages" : null,
    duty.isError ? "who is on duty" : null,
    settings.isError ? "the delivery day" : null,
  ].filter((x): x is string => x !== null)

  const brief = ready
    ? briefOf({ onDuty: duty.data?.onDuty.length, today: effy, cutoffH, nowH, failed: failedNames })
    : null
  const booked = effy ? stillToGo(effy) + Number(effy.delivered) : 0
  const coming = cutoffH !== undefined ? comingUp({ cutoffH, booked, nowH }) : null

  return { rows, brief, coming, nowH, toGo: effy ? stillToGo(effy) : undefined }
}
