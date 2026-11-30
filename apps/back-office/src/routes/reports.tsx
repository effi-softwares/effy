import { createRoute } from "@tanstack/react-router"

import { ExportsScreen } from "@/features/reports/exports/ExportsScreen"
import { HandoverReportScreen } from "@/features/reports/handovers/HandoverReportScreen"

import { appRoute } from "./app"

export const handoverReportRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "reports/handovers",
  component: HandoverReportScreen,
})

/** Pilot fixes 27-28: driver hours and the money exports. */
export const exportsReportRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "reports/exports",
  component: ExportsScreen,
})
