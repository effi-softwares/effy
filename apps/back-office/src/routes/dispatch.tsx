import { createRoute } from "@tanstack/react-router"

import { withActivityLog } from "@effy/web-kit/activity-log"

import { DispatchScreen } from "@/features/dispatch/DispatchScreen"
import { RouteDetailScreen } from "@/features/dispatch/RouteDetailScreen"
import { ExceptionsScreen } from "@/features/exceptions/ExceptionsScreen"
import { exceptionsList } from "@/features/exceptions/model"

import { appRoute } from "./app"

const DAY = /^\d{4}-\d{2}-\d{2}$/

/** 135: Dispatch - the day in the address (`?date=`), today when absent. */
export const dispatchRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "dispatch",
  validateSearch: (raw: Record<string, unknown>): { date?: string } => ({
    date: typeof raw.date === "string" && DAY.test(raw.date) ? raw.date : undefined,
  }),
  component: DispatchScreen,
})

export const dispatchRouteDetailRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "dispatch/routes/$routeId",
  validateSearch: (raw: Record<string, unknown>) => withActivityLog(raw),
  component: RouteDetailRouteComponent,
})

function RouteDetailRouteComponent() {
  const { routeId } = dispatchRouteDetailRoute.useParams()
  return <RouteDetailScreen routeId={routeId} />
}

/** 135: Exceptions - a console list (103); its state is the address. */
export const exceptionsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "exceptions",
  validateSearch: (raw: Record<string, unknown>) => ({ ...exceptionsList.validateSearch(raw) }),
  component: ExceptionsScreen,
})
