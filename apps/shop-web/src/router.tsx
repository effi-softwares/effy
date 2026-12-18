import type { QueryClient } from "@tanstack/react-query"
import { createRouter } from "@tanstack/react-router"

import { appIndexRoute, appRoute, managerRoute } from "./routes/app"
import { authLayoutRoute, signInRoute } from "./routes/auth"
import { batchRoute } from "./routes/batch"
import { batchBuyListRoute } from "./routes/batch.buy-list"
import { batchPackSheetsRoute } from "./routes/batch.pack-sheets"
import { catalogRoute } from "./routes/catalog"
import { catalogNewRoute } from "./routes/catalog.new"
import { catalogAvailabilityRoute } from "./routes/catalog.availability"
import { catalogProductRoute } from "./routes/catalog.$productId"
import { courierRoute } from "./routes/courier"
import { insightsChartRoute, insightsProductsRoute, insightsRoute, insightsSalesRoute, insightsServiceRoute, insightsStockRoute } from "./routes/insights"
import { notificationsRoute } from "./routes/notifications"
import { notificationSettingsRoute } from "./routes/settings.notifications"
import { printingSettingsRoute } from "./routes/settings.printing"
import { ordersRoute } from "./routes/orders"
import { ordersDetailRoute } from "./routes/orders.$fulfillmentId"
import { returnsRoute } from "./routes/returns"
import { rootRoute } from "./routes/__root"

const routeTree = rootRoute.addChildren([
  appRoute.addChildren([
    appIndexRoute,
    managerRoute,
    catalogRoute,
    catalogNewRoute,
    catalogAvailabilityRoute,
    catalogProductRoute,
    ordersRoute,
    ordersDetailRoute,
    batchRoute,
    batchBuyListRoute,
    batchPackSheetsRoute,
    courierRoute,
    returnsRoute,
    notificationsRoute,
    notificationSettingsRoute,
    printingSettingsRoute,
    insightsRoute,
    insightsSalesRoute,
    insightsProductsRoute,
    insightsServiceRoute,
    insightsStockRoute,
    insightsChartRoute,
  ]),
  authLayoutRoute.addChildren([signInRoute]),
])

export function createAppRouter(queryClient: QueryClient) {
  return createRouter({
    routeTree,
    context: { queryClient },
    defaultPreload: "intent",
    scrollRestoration: true,
  })
}

type AppRouter = ReturnType<typeof createAppRouter>

declare module "@tanstack/react-router" {
  interface Register {
    router: AppRouter
  }
}
