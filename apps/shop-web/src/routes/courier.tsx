import { createRoute } from "@tanstack/react-router"

import { CourierScreen } from "@/features/courier/CourierScreen"

import { appRoute } from "./app"

export const courierRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "courier",
  component: CourierScreen,
})
