import { createRoute } from "@tanstack/react-router"

import { withActivityLog } from "@effy/web-kit/activity-log"

import { courierList, CourierScreen } from "@/features/orders/CourierScreen"
import { OrderDetailScreen } from "@/features/orders/OrderDetailScreen"
import { DisputeDetailScreen } from "@/features/disputes/DisputeDetailScreen"
import { disputesList, DisputesScreen } from "@/features/disputes/DisputesScreen"
import { ordersList } from "@/features/orders/list"
import { OrdersListScreen } from "@/features/orders/OrdersListScreen"
import { DispatchDayScreen } from "@/features/dispatch/DispatchDayScreen"
import { RoundDetailScreen } from "@/features/dispatch/RoundDetailScreen"

import { appRoute } from "./app"

export const ordersIndexRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "orders",
  validateSearch: (raw: Record<string, unknown>) => ordersList.validateSearch(raw),
  component: OrdersListScreen,
})

export const ordersHandoverRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "orders/handover",
  validateSearch: (raw: Record<string, unknown>) => courierList.validateSearch(raw),
  component: CourierScreen,
})

// 130: card disputes.
export const ordersDisputesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "orders/disputes",
  validateSearch: (raw: Record<string, unknown>) => disputesList.validateSearch(raw),
  component: DisputesScreen,
})

export const disputeDetailRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "orders/disputes/$disputeId",
  validateSearch: (raw: Record<string, unknown>) => withActivityLog(raw),
  component: DisputeDetailRouteComponent,
})

function DisputeDetailRouteComponent() {
  const { disputeId } = disputeDetailRoute.useParams()
  return <DisputeDetailScreen disputeId={disputeId} />
}

export const ordersAssignmentsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "orders/assignments",
  component: DispatchDayScreen,
})

export const ordersAssignmentRoundRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "orders/assignments/rounds/$roundId",
  component: AssignmentRoundRouteComponent,
})

function AssignmentRoundRouteComponent() {
  const { roundId } = ordersAssignmentRoundRoute.useParams()
  return <RoundDetailScreen roundId={roundId} />
}

export const orderDetailRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "orders/$orderId",
  component: OrderDetailRouteComponent,
  // Opened from a scan: the bag (or package) to highlight.
  validateSearch: (search: Record<string, unknown>): { parcel?: string; package?: string } => ({
    ...(typeof search.parcel === "string" ? { parcel: search.parcel } : {}),
    ...(typeof search.package === "string" ? { package: search.package } : {}),
    // The order's activity drawer (104).
    ...withActivityLog(search),
  }),
})

function OrderDetailRouteComponent() {
  const { orderId } = orderDetailRoute.useParams()
  const { parcel, package: pkg } = orderDetailRoute.useSearch()
  return (
    <OrderDetailScreen orderId={orderId} highlight={parcel || pkg ? { parcelId: parcel, packageId: pkg } : undefined} />
  )
}
