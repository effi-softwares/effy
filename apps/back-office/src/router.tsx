import type { QueryClient } from "@tanstack/react-query"
import { createRouter } from "@tanstack/react-router"

import { StatusPage } from "./components/patterns/StatusPage"
import { rootRoute } from "./routes/__root"
import { appIndexRoute, appRoute } from "./routes/app"
import { authLayoutRoute, signInRoute } from "./routes/auth"
import { taxonomyRoute } from "./routes/taxonomy"
import { customerDetailRoute, customersIndexRoute } from "./routes/customers"
import { deliverabilityDetailRoute, deliverabilityIndexRoute } from "./routes/deliverability"
import { driverDetailRoute, driversIndexRoute } from "./routes/drivers"
import { feedbackDetailRoute, feedbackIndexRoute } from "./routes/feedback"
import {
  orderDetailRoute,
  ordersIndexRoute,
  ordersDisputesRoute,
  disputeDetailRoute,
} from "./routes/orders"
import {
  productReviewIndexRoute,
  productReviewItemRoute,
  productReviewMissingDetailsRoute,
} from "./routes/product-review"
import {
  createPromotionRoute,
  createBannerRoute,
  createSkinRoute,
  editPromotionRoute,
  promotionDetailRoute,
  promotionGroupRoute,
  promotionGroupsRoute,
  promotionSkinRoute,
  promotionSkinsRoute,
  promotionsIndexRoute,
} from "./routes/promotions"
import { createHomeHeroSlideRoute, homeHeroIndexRoute, homeHeroSlideRoute } from "./routes/home-hero"
import {
  productDetailRoute,
  productFinishRoute,
  productImportRoute,
  productImportsRoute,
  productNewRoute,
  productsIndexRoute,
} from "./routes/products"
import {
  automaticDetailRoute,
  automaticIndexRoute,
  editAutomaticRoute,
  editMessageRoute,
  messageDetailRoute,
  messagesIndexRoute,
  newAutomaticRoute,
  newMessageRoute,
} from "./routes/messages"
import { exportsReportRoute, handoverReportRoute } from "./routes/reports"
import {
  deliveryCoverageRoute,
  deliveryDaysRoute,
  deliveryRoutingRoute,
  deliveryPricingRoute,
  oldAdminRoute,
  oldDeliveryRoute,
  oldOrderRulesRoute,
  notificationSettingsRoute,
  housekeepingRoute,
  reviewAccessRoute,
  orderRulesRoute,
  pointsSettingsRoute,
  settingsIndexRoute,
  taxSettingsRoute,
  teamRoute,
  teamMemberRoute,
} from "./routes/settings"
import { shopDetailRoute, shopsIndexRoute } from "./routes/warehouses"
import { phoneRecordRoute, phonesIndexRoute } from "./routes/phones"
import { vehicleDetailRoute, vehiclesIndexRoute } from "./routes/vehicles"
import { dispatchRoute, dispatchRouteDetailRoute, exceptionsRoute } from "./routes/dispatch"

const routeTree = rootRoute.addChildren([
  appRoute.addChildren([
    appIndexRoute,
    shopsIndexRoute,
    shopDetailRoute,
    ordersIndexRoute,
    ordersDisputesRoute,
    disputeDetailRoute,
    orderDetailRoute,
    customersIndexRoute,
    customerDetailRoute,
    driversIndexRoute,
    driverDetailRoute,
    vehiclesIndexRoute,
    vehicleDetailRoute,
    dispatchRoute,
    dispatchRouteDetailRoute,
    exceptionsRoute,
    phonesIndexRoute,
    phoneRecordRoute,
    exportsReportRoute,
    handoverReportRoute,
    settingsIndexRoute,
    deliveryCoverageRoute,
    deliveryPricingRoute,
    deliveryDaysRoute,
    deliveryRoutingRoute,
    orderRulesRoute,
    pointsSettingsRoute,
    notificationSettingsRoute,
    housekeepingRoute,
    reviewAccessRoute,
    taxSettingsRoute,
    teamRoute,
    teamMemberRoute,
    oldDeliveryRoute,
    oldOrderRulesRoute,
    oldAdminRoute,
    deliverabilityIndexRoute,
    deliverabilityDetailRoute,
    productsIndexRoute,
    productNewRoute,
    productImportsRoute,
    productImportRoute,
    productDetailRoute,
    productFinishRoute,
    productReviewIndexRoute,
    productReviewMissingDetailsRoute,
    productReviewItemRoute,
    feedbackIndexRoute,
    feedbackDetailRoute,
    taxonomyRoute,
    promotionsIndexRoute,
    createPromotionRoute,
    createBannerRoute,
    promotionDetailRoute,
    editPromotionRoute,
    promotionGroupsRoute,
    promotionGroupRoute,
    promotionSkinsRoute,
    createSkinRoute,
    promotionSkinRoute,
    homeHeroIndexRoute,
    createHomeHeroSlideRoute,
    homeHeroSlideRoute,
    messagesIndexRoute,
    newMessageRoute,
    messageDetailRoute,
    editMessageRoute,
    automaticIndexRoute,
    newAutomaticRoute,
    automaticDetailRoute,
    editAutomaticRoute,
  ]),
  authLayoutRoute.addChildren([signInRoute]),
])

export function createAppRouter(queryClient: QueryClient) {
  return createRouter({
    routeTree,
    context: { queryClient },
    defaultPreload: "intent",
    scrollRestoration: true,
    defaultNotFoundComponent: () => <StatusPage kind="notfound" />,
  })
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof createAppRouter>
  }
}
